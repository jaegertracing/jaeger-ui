// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { getUiFindVertexKeys } from './traceDiffGraphUtils';
import { specToTrace } from '../../../model/test/materializer-otlp';
import type { IOtelSpan } from '../../../types/otel';

describe('getUiFindVertexKeys', () => {
  const [getSpan, postSpan] = specToTrace({
    traceID: '4f5f97da5b4bd9a0ebeddfc55c8f3afe',
    serviceName: 'frontend',
    spans: [
      { spanID: '00000000000000a1', name: 'GET /cart' },
      { spanID: '00000000000000a2', parentSpanID: '00000000000000a1', name: 'POST /order' },
    ],
  }).spans;
  // The vertices keep their spans in a field of the caller's choice.
  const vertices = [
    { key: 'get', ownSpans: [getSpan] },
    { key: 'post', ownSpans: [postSpan] },
    { key: 'both', ownSpans: [getSpan, postSpan] },
    { key: 'none', ownSpans: [] as IOtelSpan[] },
  ];
  const ownSpansOf = (vertex: (typeof vertices)[number]) => vertex.ownSpans;

  it('returns the keys of the vertices of which a span matches the search', () => {
    expect(getUiFindVertexKeys('POST', vertices, ownSpansOf)).toEqual(new Set(['post', 'both']));
  });

  it('returns no key for an empty search', () => {
    expect(getUiFindVertexKeys('', vertices, ownSpansOf)).toEqual(new Set());
  });
});
