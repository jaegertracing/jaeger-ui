// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { legacyTraceToOtel } from './index';

describe('legacyTraceToOtel()', () => {
  const traceID = 'f77950feed55c1ce91dd8e87896623a6';
  const rootSpanID = 'd4dcb46e95b781f5';
  const makeLegacyTrace = () => ({
    traceID,
    processes: { p1: { serviceName: 'serviceName', tags: [] } },
    spans: [
      {
        traceID,
        spanID: rootSpanID,
        operationName: 'rootOperation',
        references: [],
        startTime: 1586160015434000,
        duration: 34000,
        tags: [],
        logs: [],
        processID: 'p1',
      },
      {
        traceID,
        spanID: '41f71485ed2593e4',
        operationName: 'childOperation',
        references: [{ refType: 'CHILD_OF', spanID: rootSpanID, traceID }],
        startTime: 1586160015434100,
        duration: 1000,
        tags: [],
        logs: [],
        processID: 'p1',
      },
    ],
  });

  it('converts a legacy trace to an OTel trace', () => {
    const otel = legacyTraceToOtel(makeLegacyTrace());

    expect(otel).not.toBeNull();
    expect(otel!.traceID).toBe(traceID);
    expect(otel!.spans).toHaveLength(2);
    expect(otel!.spans.map(span => span.spanID)).toEqual([rootSpanID, '41f71485ed2593e4']);
  });

  it('returns null for a trace that has no trace ID', () => {
    const { traceID: _traceID, ...withoutTraceID } = makeLegacyTrace();

    expect(legacyTraceToOtel(withoutTraceID)).toBeNull();
  });

  it('modifies the trace that it converts', () => {
    const legacyTrace = makeLegacyTrace();
    const untouched = structuredClone(legacyTrace);

    legacyTraceToOtel(legacyTrace);

    expect(legacyTrace).not.toEqual(untouched);
  });
});
