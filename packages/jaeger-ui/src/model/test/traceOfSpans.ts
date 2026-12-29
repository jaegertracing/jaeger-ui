// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import type { IOtelTrace } from '../../types/otel';
import { specToTrace } from './materializer-otlp';
import type { ISpanSpec } from './trace-contract-spec';

type TSpanSpec = {
  id: string;
  parent?: string;
  // Absent for a span whose resource names no service.
  service?: string;
  instance?: string;
  // The ID when it is absent.
  name?: string;
  // A SERVER span when it is absent.
  kind?: ISpanSpec['kind'];
  // Milliseconds from the start of the trace. Without `start`, the span is received without a start time.
  start?: number;
  end: number;
  attributes?: Record<string, string>;
  hasError?: boolean;
};

const TRACE_START_MICROS = 1767225600000000;

function toMicroseconds(millisFromTraceStart: number): number {
  return TRACE_START_MICROS + millisFromTraceStart * 1000;
}

// traceOfSpans creates a trace from specs that take one line for each span. It keeps the order of the IDs
// in the span IDs, because the order of spans with equal start times is the order of their span IDs.
export function traceOfSpans(spans: TSpanSpec[], traceID = '4f5f97da5b4bd9a0ebeddfc55c8f3afe'): IOtelTrace {
  return specToTrace({
    traceID,
    serviceName: '',
    spans: spans.map(({ id, parent, service, instance, name, kind, start, end, attributes, hasError }) => ({
      spanID: id.padStart(16, '0'),
      parentSpanID: parent?.padStart(16, '0'),
      serviceName: service,
      isServiceNameOmitted: service === undefined,
      resourceAttributes:
        instance === undefined ? undefined : [{ key: 'service.instance.id', value: instance }],
      name: name ?? id,
      kind: kind ?? 'server',
      startTime: start === undefined ? undefined : toMicroseconds(start),
      duration: toMicroseconds(end) - (start === undefined ? 0 : toMicroseconds(start)),
      attributes: Object.entries(attributes ?? {}).map(([key, value]) => ({ key, value })),
      status: hasError ? { code: 'error' } : undefined,
    })),
  });
}
