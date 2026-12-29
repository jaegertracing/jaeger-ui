// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

// The files of this directory import one another with the `.ts` extension and import nothing
// but types from the application, because scripts/ runs them with plain `node`, which resolves
// no extensionless path and cannot load the modules of the application.

import type { ISpanSpec, ITraceSpec } from '../trace-contract-spec';
import { layOutSpans } from './layout.ts';

/**
 * A fixed start time keeps the output of a builder the same on every run. It is the start time
 * of the trace in genaiTestTrace.json, in microseconds since the Unix epoch.
 */
export const DEFAULT_TRACE_START_TIME = 1770000000000000;

/**
 * What a caller states about one span: a span spec without the two fields that the builder
 * sets, which are the span ID and the start time. A span without a `duration` lasts as long as
 * its children need (layout.ts), where a span spec would give it one microsecond.
 */
export interface ISpanInput extends Omit<ISpanSpec, 'spanID' | 'startTime'> {
  /**
   * Microseconds after the start of the parent span, or of the trace for the root span. A span
   * without an offset is placed by the layout.
   */
  startOffset?: number;
}

export interface ITraceBuilder {
  /**
   * Adds a span and returns its span ID, which a later call passes as `parentSpanID`. Span IDs
   * are 16 hex digits that count up from 1 in the order of the calls, so the same calls give
   * the same IDs and `spanIDForWire` leaves them as they are.
   */
  addSpan(span: ISpanInput): string;
  /**
   * Lays the spans out in time (layout.ts) and returns the trace spec, in which every span has
   * a start time and a duration and a parent precedes its children.
   */
  build(): ITraceSpec;
}

/**
 * `traceID` and `serviceName` are those of `ITraceSpec`, so `serviceName` is the service of a
 * span that names none. `traceStartTime` is in microseconds since the Unix epoch and defaults
 * to `DEFAULT_TRACE_START_TIME`.
 */
export function createTraceBuilder(
  trace: Pick<ITraceSpec, 'traceID' | 'serviceName'>,
  traceStartTime: number = DEFAULT_TRACE_START_TIME
): ITraceBuilder {
  const spans: (ISpanInput & Pick<ISpanSpec, 'spanID'>)[] = [];
  return {
    addSpan(span) {
      const spanID = (spans.length + 1).toString(16).padStart(16, '0');
      spans.push({ ...span, spanID });
      return spanID;
    },
    build() {
      return { ...trace, spans: layOutSpans(spans, traceStartTime) };
    },
  };
}
