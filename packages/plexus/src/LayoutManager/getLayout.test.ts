// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it, vi } from 'vitest';

import convPlain from './dot/convPlain';
import getLayout from './getLayout';
import toDot from './dot/toDot';
import { EWorkerPhase } from './types';
import { TEdge, TLayoutVertex, TSizeVertex } from '../types';

const renderString = vi.fn();

vi.mock('@viz-js/viz', () => ({
  instance: vi.fn(() => Promise.resolve({ renderString })),
}));

vi.mock('./dot/toDot', () => ({ default: vi.fn(() => 'digraph {}') }));
vi.mock('./dot/convPlain', () => ({ default: vi.fn() }));

const mockedToDot = vi.mocked(toDot);
const mockedConvPlain = vi.mocked(convPlain);

const graph = { height: 100, width: 100 };

const inVertices = [
  { height: 10, left: 5, top: 6, vertex: { key: '0' }, width: 20 },
  { height: 30, left: 10, top: 10, vertex: { key: '1' }, width: 40 },
] as unknown as TSizeVertex[];

const inEdges = [{ from: '0', to: '1' }] as unknown as TEdge[];

const plainVertices = [
  { height: 10, left: 5, top: 6, vertex: { key: '0' }, width: 20 },
  { height: 30, left: 10, top: 10, vertex: { key: '1' }, width: 40 },
] as unknown as TLayoutVertex[];

function mockPlainOutput(vertices: TLayoutVertex[] = plainVertices) {
  mockedConvPlain.mockReturnValue({
    edges: [{ edge: { from: '0', to: '1' }, pathPoints: [] }],
    graph,
    vertices,
  } as never);
}

describe('getLayout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    renderString.mockReturnValue('plain output');
    mockPlainOutput();
  });

  it('renders dot with the dot engine for the positions phase', async () => {
    const result = await getLayout(EWorkerPhase.Positions, inEdges, inVertices, { rankdir: 'LR' });

    expect(mockedToDot).toHaveBeenCalledWith(inEdges, inVertices, { rankdir: 'LR' });
    expect(renderString).toHaveBeenCalledWith('digraph {}', {
      engine: 'dot',
      format: 'plain',
      totalMemory: undefined,
    });
    expect(mockedConvPlain).toHaveBeenCalledWith('plain output', false);
    expect(result).toEqual({
      edges: [{ edge: { from: '0', to: '1' }, pathPoints: [] }],
      graph,
      vertices: plainVertices,
    });
  });

  it('renders with the neato engine and edges for the edges phase', async () => {
    await getLayout(EWorkerPhase.Edges, inEdges, inVertices, null);

    expect(renderString).toHaveBeenCalledWith('digraph {}', {
      engine: 'neato',
      format: 'plain',
      totalMemory: undefined,
    });
    expect(mockedConvPlain).toHaveBeenCalledWith('plain output', true);
  });

  it('prefers the configured engine and memory limit', async () => {
    await getLayout(EWorkerPhase.Positions, inEdges, inVertices, { engine: 'sfdp', totalMemory: 1024 });

    expect(renderString).toHaveBeenCalledWith('digraph {}', {
      engine: 'sfdp',
      format: 'plain',
      totalMemory: 1024,
    });
  });

  it('reports a layout error for a vertex that is not in the input', async () => {
    mockPlainOutput([...plainVertices, { height: 10, left: 5, top: 6, vertex: { key: '9' }, width: 10 }]);

    const result = await getLayout(EWorkerPhase.Positions, inEdges, inVertices, null);

    expect(result).toEqual({
      edges: [{ edge: { from: '0', to: '1' }, pathPoints: [] }],
      graph,
      layoutError: true,
      layoutErrorMessage: 'Extra vertex found: 9',
      vertices: expect.any(Array),
    });
  });

  it('reports a layout error when a size moves past the threshold', async () => {
    mockPlainOutput([{ ...plainVertices[0], width: 100 }, plainVertices[1]]);

    const result = await getLayout(EWorkerPhase.Positions, inEdges, inVertices, null);

    expect(result).toEqual(
      expect.objectContaining({
        layoutError: true,
        layoutErrorMessage: 'Vertex 0 failed size threshhold check (0.015)',
      })
    );
  });

  it('reports a layout error for a missing vertex', async () => {
    mockPlainOutput([plainVertices[0]]);

    const result = await getLayout(EWorkerPhase.Positions, inEdges, inVertices, null);

    expect(result).toEqual(
      expect.objectContaining({ layoutError: true, layoutErrorMessage: 'Missing vertex: 1' })
    );
  });

  it('names several missing vertices', async () => {
    mockPlainOutput([]);

    const result = await getLayout(EWorkerPhase.Positions, inEdges, inVertices, null);

    expect(result).toEqual(expect.objectContaining({ layoutErrorMessage: 'Missing vertices: 0, 1' }));
  });

  it('reports a warning when a position moves past the threshold', async () => {
    mockPlainOutput([{ ...plainVertices[0], left: 100, top: 100 }, plainVertices[1]] as TLayoutVertex[]);

    const result = await getLayout(EWorkerPhase.Positions, inEdges, inVertices, null);

    expect(result).toEqual({
      edges: [{ edge: { from: '0', to: '1' }, pathPoints: [] }],
      graph,
      layoutErrorMessage: 'Vertex 0 failed position threshhold check (0.015)',
      vertices: expect.any(Array),
    });
  });
});
