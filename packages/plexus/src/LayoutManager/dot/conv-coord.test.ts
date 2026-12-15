// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { edgeToPixels, graphToPixels, vertexToDot, vertexToPixels } from './conv-coord';
import { TLayoutEdge, TLayoutGraph, TLayoutVertex, TSizeVertex } from '../../types';

// Graphviz measures in inches with the origin at the bottom left. Plexus draws in pixels with the origin at
// the top left, so these functions scale by the DPI and flip the y axis.
const graph: TLayoutGraph = { scale: 0.5, width: 3, height: 2 };

describe('vertexToDot', () => {
  it('converts the size from pixels to inches using the default 72 DPI', () => {
    const vertex: TSizeVertex<{ label: string }> = {
      vertex: { key: 'a', label: 'A' },
      width: 144,
      height: 72,
    };
    expect(vertexToDot(vertex)).toEqual({ vertex: { key: 'a', label: 'A' }, width: 2, height: 1 });
  });

  it('uses the dpi option when it is given', () => {
    const vertex: TSizeVertex = { vertex: { key: 'a' }, width: 144, height: 72 };
    expect(vertexToDot(vertex, { dpi: 144 })).toEqual({ vertex: { key: 'a' }, width: 1, height: 0.5 });
  });
});

describe('graphToPixels', () => {
  it('scales the width and height by the default 72 DPI and keeps the scale', () => {
    expect(graphToPixels(graph)).toEqual({ scale: 0.5, width: 216, height: 144 });
  });

  it('uses the dpi option when it is given', () => {
    expect(graphToPixels(graph, { dpi: 100 })).toEqual({ scale: 0.5, width: 300, height: 200 });
  });
});

describe('vertexToPixels', () => {
  const vertex: TLayoutVertex = { vertex: { key: 'a' }, width: 1.5, height: 0.5, left: 2, top: 0.75 };

  it('turns a centered, bottom-up position into a top-left, top-down position', () => {
    // left = (2 - 1.5 / 2) * 72, top = (2 - 0.75 - 0.5 / 2) * 72
    expect(vertexToPixels(graph, vertex)).toEqual({
      vertex: { key: 'a' },
      width: 108,
      height: 36,
      left: 90,
      top: 72,
    });
  });

  it('uses the dpi option when it is given', () => {
    expect(vertexToPixels(graph, vertex, { dpi: 100 })).toEqual({
      vertex: { key: 'a' },
      width: 150,
      height: 50,
      left: 125,
      top: 100,
    });
  });

  // Each value has a fractional part on the other side of .5 in the two cases, so that neither floor nor ceil
  // can pass for round.
  it.each([
    {
      // width 23.976, height 48.024, left 61.596, top 83.412
      input: { width: 0.333, height: 0.667, left: 1.022, top: 0.508 },
      expected: { width: 24, height: 48, left: 62, top: 83 },
    },
    {
      // width 14.4, height 21.6, left 50.4, top 100.8
      input: { width: 0.2, height: 0.3, left: 0.8, top: 0.45 },
      expected: { width: 14, height: 22, left: 50, top: 101 },
    },
  ])('rounds every value to the nearest whole pixel: $expected', ({ input, expected }) => {
    const fractional: TLayoutVertex = { vertex: { key: 'a' }, ...input };
    expect(vertexToPixels(graph, fractional)).toEqual({ vertex: { key: 'a' }, ...expected });
  });

  it.each([
    ['undefined', undefined],
    ['null', null],
  ])('leaves a %s position alone', (_description, missing) => {
    const sizeOnly = { vertex: { key: 'a' }, width: 1, height: 0.5, left: missing, top: missing };
    const result = vertexToPixels(graph, sizeOnly as unknown as TLayoutVertex);
    expect(result).toEqual({ vertex: { key: 'a' }, width: 72, height: 36, left: missing, top: missing });
  });
});

describe('edgeToPixels', () => {
  const edge: TLayoutEdge = {
    edge: { from: 'a', to: 'b' },
    pathPoints: [
      [0.5, 1.75],
      [1.25, 1],
      [1.5, 0.25],
    ],
  };

  it('scales every path point and flips its y coordinate using the graph height', () => {
    expect(edgeToPixels(graph, edge)).toEqual({
      edge: { from: 'a', to: 'b' },
      pathPoints: [
        [36, 18],
        [90, 72],
        [108, 126],
      ],
    });
  });

  it('uses the dpi option when it is given', () => {
    expect(edgeToPixels(graph, edge, { dpi: 100 }).pathPoints).toEqual([
      [50, 25],
      [125, 100],
      [150, 175],
    ]);
  });

  it('rounds the points to the nearest whole pixel', () => {
    const rough: TLayoutEdge = {
      edge: { from: 'a', to: 'b' },
      pathPoints: [
        [1.001, 1.667], // 72.072, 23.976
        [0.333, 0.75], // 23.976, 90
        [0.5, 1.4], // 36, 43.2
      ],
    };
    expect(edgeToPixels(graph, rough).pathPoints).toEqual([
      [72, 24],
      [24, 90],
      [36, 43],
    ]);
  });

  it('keeps the edge as it is, including a bidirectional flag', () => {
    const bidirectional: TLayoutEdge = { ...edge, edge: { from: 'a', to: 'b', isBidirectional: true } };
    expect(edgeToPixels(graph, bidirectional).edge).toEqual({ from: 'a', to: 'b', isBidirectional: true });
  });
});
