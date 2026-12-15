// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';

import convInputs from './convInputs';
import { TEdge, TSizeVertex } from '../types';

const vertices = [
  { height: 10, vertex: { key: 'a', payload: 1 }, width: 20 },
  { height: 30, vertex: { key: 'b', payload: 2 }, width: 40 },
] as unknown as TSizeVertex<{}>[];

const edges = [
  { from: 'a', isBidirectional: false, to: 'b' },
  { from: 'b', isBidirectional: true, to: 'a' },
] as unknown as TEdge<{}>[];

describe('convInputs', () => {
  it('replaces vertex keys with positional ids and keeps the size', () => {
    const { vertices: converted } = convInputs([], vertices);

    expect(converted).toEqual([
      { height: 10, vertex: { key: '0' }, width: 20 },
      { height: 30, vertex: { key: '1' }, width: 40 },
    ]);
  });

  it('rewrites edges to the vertex ids and keeps the direction flag', () => {
    const { edges: converted } = convInputs(edges, vertices);

    expect(converted).toEqual([
      { from: '0', isBidirectional: false, to: '1' },
      { from: '1', isBidirectional: true, to: '0' },
    ]);
  });

  it('maps the layout output back to the original vertices', () => {
    const { unmapVertices } = convInputs(edges, vertices);

    const result = unmapVertices([{ height: 10, left: 1, top: 2, vertex: { key: '1' }, width: 20 }] as never);

    expect(result).toEqual([{ height: 10, left: 1, top: 2, vertex: { key: 'b', payload: 2 }, width: 20 }]);
  });

  it('maps the layout output back to the original edges', () => {
    const { unmapEdges } = convInputs(edges, vertices);

    const result = unmapEdges([{ edge: { from: '1', to: '0' }, pathPoints: [] }] as never);

    expect(result).toEqual([{ edge: { from: 'b', isBidirectional: true, to: 'a' }, pathPoints: [] }]);
  });

  it('throws when the layout returns an unknown vertex', () => {
    const { unmapVertices } = convInputs(edges, vertices);

    expect(() => unmapVertices([{ vertex: { key: 'nope' } }] as never)).toThrow(
      'Unable to find Vertex for nope'
    );
  });

  it('throws when the layout returns an unknown edge', () => {
    const { unmapEdges } = convInputs(edges, vertices);

    expect(() => unmapEdges([{ edge: { from: '0', to: '0' } }] as never)).toThrow(
      'Unable to find edge for 0\u000b0'
    );
  });

  it('rejects duplicate vertex keys', () => {
    const dup = [vertices[0], vertices[0]];

    expect(() => convInputs([], dup)).toThrow('Non-unique vertex key: a');
  });

  it('rejects an edge whose source key is unknown', () => {
    expect(() => convInputs([{ from: 'x', to: 'b' }] as unknown as TEdge<{}>[], vertices)).toThrow(
      'Unrecognized key on edge, from: x'
    );
  });

  it('rejects an edge whose target key is unknown', () => {
    expect(() => convInputs([{ from: 'a', to: 'x' }] as unknown as TEdge<{}>[], vertices)).toThrow(
      'Unrecognized key on edge, to: x'
    );
  });
});
