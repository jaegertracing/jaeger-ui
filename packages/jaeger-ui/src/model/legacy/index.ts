// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import transformTraceData from './transform-trace-data';
import { SpanData, TraceData } from './types';
import { IOtelTrace } from '../../types/otel';

/**
 * Converts a trace in legacy Jaeger JSON to an OTel trace, or returns null when the trace has no trace ID.
 * The function modifies `legacyTrace`, so a caller that keeps the uploaded document clones it first.
 */
export function legacyTraceToOtel(legacyTrace: unknown): IOtelTrace | null {
  const trace = transformTraceData(legacyTrace as TraceData & { spans: SpanData[] });
  return trace ? trace.asOtelTrace() : null;
}
