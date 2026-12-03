// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { getScopeFields, getSpanFields } from './spanFields';
import { makeAttributes } from '../../../../model/attributes';
import { specToTrace } from '../../../../model/test/materializer-otlp';
import type { IOtelSpan } from '../../../../types/otel';

const traceSpec = {
  traceID: 'abcdef0123456789abcdef0123456789',
  serviceName: 'frontend',
  spans: [
    { spanID: 'root', name: 'GET /orders', startTime: 0, duration: 100 },
    {
      spanID: 'child',
      parentSpanID: 'root',
      name: 'SELECT',
      kind: 'client' as const,
      status: { code: 'error' as const, message: 'connection refused' },
      startTime: 10,
      duration: 50,
    },
    {
      spanID: 'ok-child',
      parentSpanID: 'root',
      name: 'render',
      status: { code: 'ok' as const },
      startTime: 60,
      duration: 10,
    },
  ],
};

describe('getSpanFields', () => {
  let root: IOtelSpan;
  let child: IOtelSpan;
  let okChild: IOtelSpan;

  beforeEach(() => {
    [root, child, okChild] = specToTrace(traceSpec).spans;
  });

  it('returns only the kind for a root span with an unset status', () => {
    expect(getSpanFields(root).entries()).toEqual([{ key: 'kind', value: root.kind.toLowerCase() }]);
  });

  it('returns the kind, the status and the parent in the order of the section', () => {
    expect(getSpanFields(child).entries()).toEqual([
      { key: 'kind', value: 'client' },
      { key: 'status.code', value: 'error' },
      { key: 'status.message', value: 'connection refused' },
      { key: 'parent_span_id', value: child.parentSpanID },
    ]);
  });

  it('returns an OK status without a message', () => {
    expect(getSpanFields(okChild).entries()).toEqual([
      { key: 'kind', value: okChild.kind.toLowerCase() },
      { key: 'status.code', value: 'ok' },
      { key: 'parent_span_id', value: okChild.parentSpanID },
    ]);
  });

  it('returns the trace state, and the flags in hexadecimal', () => {
    const span = { ...root, traceState: 'vendor=value', flags: 257 } as IOtelSpan;
    expect(getSpanFields(span).entries()).toEqual([
      { key: 'kind', value: root.kind.toLowerCase() },
      { key: 'trace_state', value: 'vendor=value' },
      { key: 'flags', value: '0x101' },
    ]);
  });
});

describe('getScopeFields', () => {
  const scopeTraceSpec = {
    ...traceSpec,
    spans: [
      { spanID: 'no-scope', name: 'no-scope', startTime: 0, duration: 10 },
      {
        spanID: 'scoped',
        name: 'scoped',
        startTime: 0,
        duration: 10,
        scope: { name: 'library', version: '1.2.3' },
      },
    ],
  };

  it('returns no rows for a span without a scope', () => {
    const [spanWithoutScope] = specToTrace(scopeTraceSpec).spans;
    expect(getScopeFields(spanWithoutScope).size).toBe(0);
  });

  it('returns the name and the version, then the attributes of the scope', () => {
    const scopedSpan = specToTrace(scopeTraceSpec).spans[1];
    const span = {
      ...scopedSpan,
      instrumentationScope: {
        ...scopedSpan.instrumentationScope,
        attributes: makeAttributes([{ key: 'short_name', value: 'lib' }]),
      },
    } as IOtelSpan;
    expect(getScopeFields(span).entries()).toEqual([
      { key: 'name', value: 'library' },
      { key: 'version', value: '1.2.3' },
      { key: 'short_name', value: 'lib' },
    ]);
  });
});
