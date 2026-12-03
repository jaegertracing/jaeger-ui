// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { getSpanFields } from './spanFields';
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
