// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { EDGE_LABELS_LAYER, hopStatisticsLabel } from './edgeLabels';

describe('hopStatisticsLabel', () => {
  it.each([
    [1, 0, undefined],
    [2, 0, '×2'],
    [3, 1, '×3 · 1 err'],
    [3, 3, '×3 · 3 err'],
    [1, 1, '1 err'],
  ])('for %d hops of which %d failed is %j', (hopCount, failedHopCount, expected) => {
    expect(hopStatisticsLabel(hopCount, failedHopCount)).toBe(expected);
  });
});

describe('EDGE_LABELS_LAYER', () => {
  it.each([
    [false, 'TraceGraph--edgeLabel'],
    [true, 'TraceGraph--edgeLabel is-error'],
  ])('gives the label of an edge whose hasError is %s the class "%s"', (hasError, className) => {
    const { setOnEdge } = EDGE_LABELS_LAYER as unknown as { setOnEdge: (layoutEdge: unknown) => unknown };

    expect(setOnEdge({ edge: { from: '0', to: '1', hasError }, pathPoints: [] })).toEqual({ className });
  });
});
