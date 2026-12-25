// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { transformOtelTrace } from '../../api/v3/parser';
import { validateTracesData } from '../../api/v3/schemas';
import type { IOtelTrace } from '../../types/otel';
import { specToWireOTLP } from './spec-to-wire-otlp';
import type { ITraceSpec } from './trace-contract-spec';

export { spanIDForWire, spanKindWire, specToWireOTLP } from './spec-to-wire-otlp';

/** Throws when the data fails validation or holds no spans, so that a test needs no null check. */
export function wireOTLPToTrace(wire: unknown): IOtelTrace {
  const trace = transformOtelTrace(validateTracesData(wire));
  if (!trace) throw new Error('wireOTLPToTrace: the OTLP data contains no spans');
  return trace;
}

export function specToTrace(spec: ITraceSpec): IOtelTrace {
  return wireOTLPToTrace(specToWireOTLP(spec));
}
