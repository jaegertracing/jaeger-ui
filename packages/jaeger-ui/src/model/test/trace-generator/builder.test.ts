// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import { specToTrace } from '../materializer-otlp';
import { DEFAULT_TRACE_START_TIME, createTraceBuilder } from './builder.ts';

const TRACE = { traceID: '000000000000000000000000000000c1', serviceName: 'frontend' };

describe('createTraceBuilder', () => {
  it('returns a trace spec whose spans have counted IDs, start times and durations', () => {
    const builder = createTraceBuilder(TRACE);
    const root = builder.addSpan({ name: 'GET /', kind: 'server', duration: 100 });
    const child = builder.addSpan({
      name: 'query',
      serviceName: 'service-a',
      parentSpanID: root,
      startOffset: 10,
      duration: 50,
      attributes: [{ key: 'db.system.name', value: 'sql' }],
    });

    expect(builder.build()).toEqual({
      ...TRACE,
      spans: [
        {
          spanID: '0000000000000001',
          name: 'GET /',
          kind: 'server',
          startTime: DEFAULT_TRACE_START_TIME,
          duration: 100,
        },
        {
          spanID: '0000000000000002',
          name: 'query',
          serviceName: 'service-a',
          parentSpanID: '0000000000000001',
          startTime: DEFAULT_TRACE_START_TIME + 10,
          duration: 50,
          attributes: [{ key: 'db.system.name', value: 'sql' }],
        },
      ],
    });
    expect(child).toBe('0000000000000002');
  });

  it('starts the trace at the given time', () => {
    const builder = createTraceBuilder(TRACE, 5000);
    builder.addSpan({ name: 'GET /', duration: 100 });
    expect(builder.build().spans[0].startTime).toBe(5000);
  });

  it('builds a spec that the trace parser accepts', () => {
    const builder = createTraceBuilder(TRACE);
    const root = builder.addSpan({ name: 'GET /', kind: 'server' });
    builder.addSpan({ name: 'query', serviceName: 'service-a', parentSpanID: root, duration: 50 });

    const trace = specToTrace(builder.build());
    expect(trace.spans.map(span => [span.name, span.resource.serviceName, span.depth])).toEqual([
      ['GET /', 'frontend', 0],
      ['query', 'service-a', 1],
    ]);
  });
});
