// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { traceToTraceSummary } from './trace-summary';
import { makeAttributes } from './attributes';
import { specToTrace } from './test/materializer-otlp';
import { StatusCode, SpanKind } from '../types/otel';
import type { IOtelTrace, IOtelSpan } from '../types/otel';
import type { Microseconds, Nanoseconds } from '../types/units';
import { makeOtelResource, makeOtelSpan } from '../utils/test/makeOtelSpan';

const us = (n: number) => n as Microseconds;

function makeMinimalTrace(overrides: Partial<IOtelTrace> = {}): IOtelTrace {
  return {
    traceID: 'abc123',
    spans: [],
    duration: us(500),
    startTime: us(1000),
    endTime: us(1500),
    traceName: 'svc / op',
    tracePageTitle: 'svc: op',
    traceEmoji: '',
    services: [],
    spanMap: new Map(),
    rootSpans: [],
    orphanSpanCount: 0,
    isGenAITrace: false,
    hasErrors: () => false,
    ...overrides,
  };
}

function makeSpan(serviceName: string, spanID: string, statusCode: StatusCode = StatusCode.OK): IOtelSpan {
  const resource = makeOtelResource(serviceName);
  return makeOtelSpan({
    traceID: 'abc123',
    spanID,
    name: 'op',
    kind: SpanKind.INTERNAL,
    startTime: us(1000),
    endTime: us(1500),
    duration: us(500),
    startTimeUnixNano: 1_000_000n as Nanoseconds,
    endTimeUnixNano: 1_500_000n as Nanoseconds,
    attributes: makeAttributes(),
    events: [],
    links: [],
    status: { code: statusCode },
    resource,
    instrumentationScope: { name: 'unknown' },
    depth: 0,
    hasChildren: false,
    childSpans: [],
    relativeStartTime: us(0),
    inboundLinks: [],
    warnings: null,
  });
}

describe('traceToTraceSummary', () => {
  it('produces correct summary for an empty trace', () => {
    const trace = makeMinimalTrace();
    const summary = traceToTraceSummary(trace);

    expect(summary.traceID).toBe('abc123');
    expect(summary.traceName).toBe('svc / op');
    expect(summary.rootServiceName).toBe('');
    expect(summary.rootOperationName).toBe('');
    expect(summary.startTime).toBe(1000);
    expect(summary.duration).toBe(500);
    expect(summary.spanCount).toBe(0);
    expect(summary.errorSpanCount).toBe(0);
    expect(summary.orphanSpanCount).toBe(0);
    expect(summary.services).toEqual([]);
  });

  it('extracts root service and operation from the first root span', () => {
    const rootSpan = makeSpan('frontend', 'root1');
    rootSpan.name = 'GET /home';
    const trace = makeMinimalTrace({ rootSpans: [rootSpan] });
    const summary = traceToTraceSummary(trace);

    expect(summary.rootServiceName).toBe('frontend');
    expect(summary.rootOperationName).toBe('GET /home');
  });

  it('counts total and per-service error spans', () => {
    const s1 = makeSpan('svc-a', 's1', StatusCode.ERROR);
    const s2 = makeSpan('svc-a', 's2');
    const s3 = makeSpan('svc-b', 's3', StatusCode.ERROR);
    const trace = makeMinimalTrace({
      spans: [s1, s2, s3],
      services: [
        { name: 'svc-a', numberOfSpans: 2 },
        { name: 'svc-b', numberOfSpans: 1 },
      ],
    });
    const summary = traceToTraceSummary(trace);

    expect(summary.spanCount).toBe(3);
    expect(summary.errorSpanCount).toBe(2);

    const svcA = summary.services.find(s => s.name === 'svc-a')!;
    expect(svcA.spanCount).toBe(2);
    expect(svcA.errorSpanCount).toBe(1);

    const svcB = summary.services.find(s => s.name === 'svc-b')!;
    expect(svcB.spanCount).toBe(1);
    expect(svcB.errorSpanCount).toBe(1);
  });

  it('reports zero errors when no spans have error status', () => {
    const s1 = makeSpan('svc-a', 's1');
    const s2 = makeSpan('svc-a', 's2', StatusCode.UNSET);
    const trace = makeMinimalTrace({
      spans: [s1, s2],
      services: [{ name: 'svc-a', numberOfSpans: 2 }],
    });
    const summary = traceToTraceSummary(trace);

    expect(summary.errorSpanCount).toBe(0);
    expect(summary.services[0].errorSpanCount).toBe(0);
  });

  it('propagates orphanSpanCount from the OTEL trace', () => {
    const trace = makeMinimalTrace({ orphanSpanCount: 3 });
    const summary = traceToTraceSummary(trace);
    expect(summary.orphanSpanCount).toBe(3);
  });

  it('summarizes a multi-service OTLP trace', () => {
    const otelTrace = specToTrace({
      traceID: '0123456789abcdef0123456789abcdef',
      serviceName: 'frontend',
      spans: [
        {
          spanID: '0000000000000001',
          name: 'GET /orders',
          kind: 'server',
          startTime: 1000,
          duration: 500,
        },
        {
          spanID: '0000000000000002',
          parentSpanID: '0000000000000001',
          serviceName: 'backend',
          name: 'fetch-orders',
          kind: 'client',
          startTime: 1100,
          duration: 300,
        },
        {
          spanID: '0000000000000003',
          parentSpanID: '0000000000000001',
          serviceName: 'backend',
          name: 'query-db',
          startTime: 1150,
          duration: 150,
        },
      ],
    });

    const summary = traceToTraceSummary(otelTrace);

    expect(summary.traceID).toBe('0123456789abcdef0123456789abcdef');
    expect(summary.rootServiceName).toBe('frontend');
    expect(summary.rootOperationName).toBe('GET /orders');
    expect(summary.startTime).toBe(1000);
    expect(summary.duration).toBe(500);
    expect(summary.spanCount).toBe(3);
    expect(summary.services).toEqual([
      { name: 'frontend', spanCount: 1, errorSpanCount: 0 },
      { name: 'backend', spanCount: 2, errorSpanCount: 0 },
    ]);
  });
});
