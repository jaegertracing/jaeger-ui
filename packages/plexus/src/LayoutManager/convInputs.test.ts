// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import convInputs from './convInputs';
import { TEdge, TLayoutEdge, TLayoutVertex, TSizeVertex } from '../types';

type TCustomVertex = { key: string; label: string };
type TCustomEdge = { weight: number };

describe('convInputs', () => {
  it('maps vertex keys and edge endpoints to sequential string IDs and preserves dimensions', () => {
    const srcVertices: TSizeVertex<TCustomVertex>[] = [
      { vertex: { key: 'api gateway', label: 'API' }, width: 120, height: 40 },
      { vertex: { key: 'auth-svc', label: 'Auth' }, width: 100, height: 30 },
      { vertex: { key: 'db', label: 'DB' }, width: 80, height: 25 },
    ];
    const srcEdges: TEdge<TCustomEdge>[] = [
      { from: 'api gateway', to: 'auth-svc', weight: 2 },
      { from: 'auth-svc', to: 'db', isBidirectional: true, weight: 5 },
    ];

    const result = convInputs(srcEdges, srcVertices);

    expect(result.vertices).toEqual([
      { vertex: { key: '0' }, width: 120, height: 40 },
      { vertex: { key: '1' }, width: 100, height: 30 },
      { vertex: { key: '2' }, width: 80, height: 25 },
    ]);
    expect(result.edges).toEqual([
      { from: '0', to: '1', isBidirectional: undefined },
      { from: '1', to: '2', isBidirectional: true },
    ]);
    // Original inputs remain untouched.
    expect(srcVertices[0].vertex.key).toBe('api gateway');
    expect(srcEdges[0].from).toBe('api gateway');
  });

  it('handles empty vertex and edge lists', () => {
    const result = convInputs([], []);
    expect(result.vertices).toEqual([]);
    expect(result.edges).toEqual([]);
    expect(result.unmapVertices([])).toEqual([]);
    expect(result.unmapEdges([])).toEqual([]);
  });

  it('unmaps layout vertices back to their original vertex objects while keeping coordinates', () => {
    const srcVertices: TSizeVertex<TCustomVertex>[] = [
      { vertex: { key: 'alpha', label: 'Alpha' }, width: 10, height: 20 },
      { vertex: { key: 'beta', label: 'Beta' }, width: 30, height: 40 },
    ];
    const { unmapVertices } = convInputs([], srcVertices);

    const layoutVertices: TLayoutVertex<{}>[] = [
      { vertex: { key: '1' }, left: 5, top: 6, width: 30, height: 40 },
      { vertex: { key: '0' }, left: 1, top: 2, width: 10, height: 20 },
    ];

    const unmapped = unmapVertices(layoutVertices);
    expect(unmapped).toEqual([
      { vertex: { key: 'beta', label: 'Beta' }, left: 5, top: 6, width: 30, height: 40 },
      { vertex: { key: 'alpha', label: 'Alpha' }, left: 1, top: 2, width: 10, height: 20 },
    ]);
    expect(unmapped[0].vertex).toBe(srcVertices[1].vertex);
    expect(unmapped[1].vertex).toBe(srcVertices[0].vertex);
  });

  it('unmaps layout edges back to their original edge objects and distinguishes opposite directions', () => {
    const srcVertices: TSizeVertex[] = [
      { vertex: { key: 'a' }, width: 10, height: 10 },
      { vertex: { key: 'b' }, width: 10, height: 10 },
    ];
    const srcEdges: TEdge<TCustomEdge>[] = [
      { from: 'a', to: 'b', weight: 1 },
      { from: 'b', to: 'a', weight: 2 },
    ];
    const { unmapEdges } = convInputs(srcEdges, srcVertices);

    const layoutEdges: TLayoutEdge<{}>[] = [
      {
        edge: { from: '1', to: '0' },
        pathPoints: [
          [1, 2],
          [3, 4],
        ],
      },
      {
        edge: { from: '0', to: '1' },
        pathPoints: [
          [5, 6],
          [7, 8],
        ],
      },
    ];

    const unmapped = unmapEdges(layoutEdges);
    expect(unmapped).toEqual([
      {
        edge: { from: 'b', to: 'a', weight: 2 },
        pathPoints: [
          [1, 2],
          [3, 4],
        ],
      },
      {
        edge: { from: 'a', to: 'b', weight: 1 },
        pathPoints: [
          [5, 6],
          [7, 8],
        ],
      },
    ]);
    expect(unmapped[0].edge).toBe(srcEdges[1]);
    expect(unmapped[1].edge).toBe(srcEdges[0]);
  });

  it('separates multi-digit mapped edge endpoints unambiguously', () => {
    // Vertices 0..12 ensure edge 1->12 and edge 11->2 both concatenate to "112" without the \v separator.
    const srcVertices: TSizeVertex[] = Array.from({ length: 13 }, (_, i) => ({
      vertex: { key: `v${i}` },
      width: 10,
      height: 10,
    }));
    const srcEdges: TEdge<TCustomEdge>[] = [
      { from: 'v1', to: 'v12', weight: 10 },
      { from: 'v11', to: 'v2', weight: 20 },
    ];
    const { unmapEdges } = convInputs(srcEdges, srcVertices);

    const unmapped = unmapEdges([
      { edge: { from: '1', to: '12' }, pathPoints: [[0, 0]] },
      { edge: { from: '11', to: '2' }, pathPoints: [[1, 1]] },
    ]);
    expect(unmapped[0].edge).toBe(srcEdges[0]);
    expect(unmapped[1].edge).toBe(srcEdges[1]);
  });

  it('throws on duplicate vertex keys', () => {
    const duplicateVertices: TSizeVertex[] = [
      { vertex: { key: 'dup' }, width: 10, height: 10 },
      { vertex: { key: 'dup' }, width: 20, height: 20 },
    ];
    expect(() => convInputs([], duplicateVertices)).toThrow('Non-unique vertex key: dup');
  });

  it('throws when an edge references an unrecognized from key', () => {
    const vertices: TSizeVertex[] = [{ vertex: { key: 'b' }, width: 10, height: 10 }];
    expect(() => convInputs([{ from: 'missing-from', to: 'b' }], vertices)).toThrow(
      'Unrecognized key on edge, from: missing-from'
    );
  });

  it('throws when an edge references an unrecognized to key', () => {
    const vertices: TSizeVertex[] = [{ vertex: { key: 'a' }, width: 10, height: 10 }];
    expect(() => convInputs([{ from: 'a', to: 'missing-to' }], vertices)).toThrow(
      'Unrecognized key on edge, to: missing-to'
    );
  });

  it('throws when unmapping an unknown vertex ID', () => {
    const { unmapVertices } = convInputs([], [{ vertex: { key: 'a' }, width: 10, height: 10 }]);
    expect(() => unmapVertices([{ vertex: { key: '99' }, left: 0, top: 0, width: 10, height: 10 }])).toThrow(
      'Unable to find Vertex for 99'
    );
  });

  it('throws when unmapping an unknown edge ID', () => {
    const vertices: TSizeVertex[] = [
      { vertex: { key: 'a' }, width: 10, height: 10 },
      { vertex: { key: 'b' }, width: 10, height: 10 },
    ];
    const { unmapEdges } = convInputs([{ from: 'a', to: 'b' }], vertices);
    expect(() => unmapEdges([{ edge: { from: '1', to: '0' }, pathPoints: [[0, 0]] }])).toThrow(
      'Unable to find edge for 1\v0'
    );
  });
});
