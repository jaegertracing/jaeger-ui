// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import getLayout from './getLayout';
import { EWorkerPhase } from './types';
import { TSizeVertex } from '../types';

// The sizes and the positions are in inches, the unit of Graphviz.
const sizedVertex = (key: string): TSizeVertex => ({ vertex: { key }, height: 0.5, width: 1 });

describe('getLayout', () => {
  describe.each([
    {
      description: 'one vertex',
      vertices: [sizedVertex('a')],
      expectedGraph: { height: 0.5, scale: 1, width: 1 },
      expectedVertices: [{ vertex: { key: 'a' }, height: 0.5, left: 0.5, top: 0.25, width: 1 }],
    },
    {
      description: 'two vertices in one rank, apart by the node separation',
      vertices: [sizedVertex('a'), sizedVertex('b')],
      expectedGraph: { height: 2.5, scale: 1, width: 1 },
      expectedVertices: [
        { vertex: { key: 'a' }, height: 0.5, left: 0.5, top: 0.25, width: 1 },
        { vertex: { key: 'b' }, height: 0.5, left: 0.5, top: 2.25, width: 1 },
      ],
    },
  ])('for $description without edges', ({ vertices, expectedGraph, expectedVertices }) => {
    it('places the vertices with dot and then finds no edges with neato', async () => {
      const positions = await getLayout(EWorkerPhase.Positions, [], vertices, null);
      expect(positions).toEqual({ edges: null, graph: expectedGraph, vertices: expectedVertices });

      const layout = await getLayout(EWorkerPhase.Edges, [], positions.vertices, null);
      expect(layout).toEqual({ edges: [], graph: expectedGraph, vertices: expectedVertices });
    });

    it('places the vertices and finds no edges with dot alone', async () => {
      const layout = await getLayout(EWorkerPhase.DotOnly, [], vertices, { useDotEdges: true });
      expect(layout).toEqual({ edges: [], graph: expectedGraph, vertices: expectedVertices });
    });
  });
});
