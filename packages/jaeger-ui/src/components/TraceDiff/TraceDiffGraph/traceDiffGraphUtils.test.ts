// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { getUiFindVertexKeys } from './traceDiffGraphUtils';
import { specToTrace } from '../../../model/test/materializer-otlp';
import type { IOtelSpan } from '../../../types/otel';

describe('getUiFindVertexKeys', () => {
  const [cartSpan, orderSpan] = specToTrace({
    traceID: '4f5f97da5b4bd9a0ebeddfc55c8f3afe',
    serviceName: 'frontend',
    spans: [
      { spanID: '00000000000000a1', name: 'GET /cart' },
      { spanID: '00000000000000a2', parentSpanID: '00000000000000a1', name: 'POST /order' },
    ],
  }).spans;
  const vertices = [
    { key: 'get', ownSpans: [cartSpan] },
    { key: 'post', ownSpans: [orderSpan] },
    { key: 'both', ownSpans: [cartSpan, orderSpan] },
    { key: 'none', ownSpans: [] as IOtelSpan[] },
  ];
  const ownSpansOf = (vertex: (typeof vertices)[number]) => vertex.ownSpans;

  it('returns the keys of the vertices with at least one span that matches the search', () => {
    expect(getUiFindVertexKeys('POST', vertices, ownSpansOf)).toEqual(new Set(['post', 'both']));
  });

  it('returns no key for an empty search, and reads no span', () => {
    const spansOf = vi.fn(ownSpansOf);

    expect(getUiFindVertexKeys('', vertices, spansOf)).toEqual(new Set());
    expect(spansOf).not.toHaveBeenCalled();
  });
});
