// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import type {
  TEdge,
  TLayoutEdge,
  TLayoutVertex,
  TPendingLayoutResult,
  TSizeVertex,
} from '@jaegertracing/plexus/lib/types';

const VERTEX_GAP_PX = 20;

// StubLayoutManager stands in for the LayoutManager of Plexus in a test that renders the real Digraph,
// because the real one starts a Worker and jsdom has none. It places the vertices in one column, in the
// order in which it receives them, and draws each edge as a straight line between the centers of its ends.
export default class StubLayoutManager {
  getLayout<T, U>(edges: TEdge<U>[], sizeVertices: TSizeVertex<T>[]): TPendingLayoutResult<T, U> {
    let top = 0;
    const vertices: TLayoutVertex<T>[] = sizeVertices.map(sizeVertex => {
      const layoutVertex = { ...sizeVertex, left: 0, top };
      top += sizeVertex.height + VERTEX_GAP_PX;
      return layoutVertex;
    });
    const centerOf = (key: string): [number, number] => {
      const vertex = vertices.find(candidate => candidate.vertex.key === key)!;
      return [vertex.left + vertex.width / 2, vertex.top + vertex.height / 2];
    };
    const layoutEdges: TLayoutEdge<U>[] = edges.map(edge => ({
      edge,
      pathPoints: [centerOf(edge.from), centerOf(edge.to)],
    }));
    const width = Math.max(0, ...vertices.map(vertex => vertex.width));
    const graph = { height: Math.max(0, top - VERTEX_GAP_PX), scale: 1, width };
    return {
      layout: Promise.resolve({ isCancelled: false, edges: layoutEdges, graph, vertices }),
      positions: Promise.resolve({ isCancelled: false, graph, vertices }),
    };
  }

  stopAndRelease() {}
}
