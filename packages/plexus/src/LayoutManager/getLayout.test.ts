// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { instance } from '@viz-js/viz';
import getLayout from './getLayout';
import { EWorkerPhase } from './types';
import { TEdge, TLayoutVertex, TSizeVertex } from '../types';

vi.mock('@viz-js/viz', () => ({
  instance: vi.fn(),
}));

const mockRenderString = vi.fn();
const mockInstance = vi.mocked(instance);

const sizedVertices: TSizeVertex[] = [
  { vertex: { key: '0' }, width: 2, height: 1 },
  { vertex: { key: '1' }, width: 1, height: 0.5 },
];

const sampleEdges: TEdge[] = [{ from: '0', to: '1' }];

const validPlain = `graph 1 4 3
node 0 1 2 2 1 "" solid box black lightgrey
node 1 3 1 1 0.5 "" solid box black lightgrey
edge 0 1 4 1 1.5 1.5 1.3 2.5 1.2 3 1.25 solid black
stop
`;

describe('getLayout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInstance.mockResolvedValue({
      renderString: mockRenderString,
    } as unknown as Awaited<ReturnType<typeof instance>>);
  });

  it('runs dot by default in DotOnly phase and parses both vertices and edges', async () => {
    mockRenderString.mockReturnValue(validPlain);

    const result = await getLayout(EWorkerPhase.DotOnly, sampleEdges, sizedVertices, null);

    expect(mockRenderString).toHaveBeenCalledTimes(1);
    const [dot, options] = mockRenderString.mock.calls[0];
    expect(dot).toContain('digraph G {');
    expect(dot).toContain('"0"->{ "1" };');
    expect(options).toEqual({ totalMemory: undefined, engine: 'dot', format: 'plain' });

    expect(result).toEqual({
      graph: { scale: 1, width: 4, height: 3 },
      vertices: [
        { vertex: { key: '0' }, left: 1, top: 2, width: 2, height: 1 },
        { vertex: { key: '1' }, left: 3, top: 1, width: 1, height: 0.5 },
      ],
      edges: [
        {
          edge: { from: '0', to: '1' },
          pathPoints: [
            [1, 1.5],
            [1.5, 1.3],
            [2.5, 1.2],
            [3, 1.25],
          ],
        },
      ],
    });
    expect(result).not.toHaveProperty('layoutError');
    expect(result).not.toHaveProperty('layoutErrorMessage');
  });

  it('uses dot and skips edge parsing in Positions phase', async () => {
    mockRenderString.mockReturnValue(validPlain);

    const result = await getLayout(EWorkerPhase.Positions, sampleEdges, sizedVertices, {});

    expect(mockRenderString).toHaveBeenCalledWith(expect.any(String), {
      totalMemory: undefined,
      engine: 'dot',
      format: 'plain',
    });
    expect(result.edges).toBeNull();
    expect(result.vertices).toHaveLength(2);
    expect(result).not.toHaveProperty('layoutError');
  });

  it('uses neato by default in Edges phase and parses edges', async () => {
    mockRenderString.mockReturnValue(validPlain);
    const positionedVertices: TLayoutVertex[] = [
      { vertex: { key: '0' }, left: 1, top: 2, width: 2, height: 1 },
      { vertex: { key: '1' }, left: 3, top: 1, width: 1, height: 0.5 },
    ];

    const result = await getLayout(EWorkerPhase.Edges, sampleEdges, positionedVertices, null);

    expect(mockRenderString).toHaveBeenCalledWith(expect.any(String), {
      totalMemory: undefined,
      engine: 'neato',
      format: 'plain',
    });
    expect(result.edges).toHaveLength(1);
    expect(result).not.toHaveProperty('layoutError');
    expect(result).not.toHaveProperty('layoutErrorMessage');
  });

  it('respects explicit engine and totalMemory from layoutOptions', async () => {
    mockRenderString.mockReturnValue(validPlain);

    await getLayout(EWorkerPhase.Edges, sampleEdges, sizedVertices, {
      engine: 'sfdp',
      totalMemory: 33554432,
    });

    expect(mockRenderString).toHaveBeenCalledWith(expect.stringContaining('layout=sfdp'), {
      totalMemory: 33554432,
      engine: 'sfdp',
      format: 'plain',
    });
  });

  it('accepts size and position drift within the 1.5% threshold', async () => {
    // 1% shift on width, height, left, and top is under SHIFT_THRESHOLD (0.015).
    const slightDriftPlain = `graph 1 4 3
node 0 1.01 2.02 2.02 1.01 "" solid box black lightgrey
node 1 3 1 1 0.5 "" solid box black lightgrey
stop
`;
    mockRenderString.mockReturnValue(slightDriftPlain);
    const positionedVertices: TLayoutVertex[] = [
      { vertex: { key: '0' }, left: 1, top: 2, width: 2, height: 1 },
      { vertex: { key: '1' }, left: 3, top: 1, width: 1, height: 0.5 },
    ];

    const result = await getLayout(EWorkerPhase.Edges, [], positionedVertices, null);
    expect(result).not.toHaveProperty('layoutError');
    expect(result).not.toHaveProperty('layoutErrorMessage');
  });

  it('rejects relative size error at the exact 0.015 boundary and accepts just below it', async () => {
    const boundaryPlain = `graph 1 400 200
node 0 100 100 200 100 "" solid box black lightgrey
stop
`;
    mockRenderString.mockReturnValue(boundaryPlain);

    // |203 - 200| / 200 === 0.015 exactly; isCloseEnough requires strict < 0.015.
    const atCutoff = await getLayout(
      EWorkerPhase.DotOnly,
      [],
      [{ vertex: { key: '0' }, width: 203, height: 100 }],
      null
    );
    expect(atCutoff.layoutError).toBe(true);
    expect(atCutoff.layoutErrorMessage).toBe('Vertex 0 failed size threshhold check (0.015)');

    // |202.9 - 200| / 200 === 0.0145 < 0.015.
    const justBelow = await getLayout(
      EWorkerPhase.DotOnly,
      [],
      [{ vertex: { key: '0' }, width: 202.9, height: 100 }],
      null
    );
    expect(justBelow).not.toHaveProperty('layoutError');
    expect(justBelow).not.toHaveProperty('layoutErrorMessage');
  });

  it('returns layoutError when output contains an extra vertex', async () => {
    const extraVertexPlain = `graph 1 4 3
node 0 1 2 2 1 "" solid box black lightgrey
node 1 3 1 1 0.5 "" solid box black lightgrey
node 2 2 2 1 1 "" solid box black lightgrey
stop
`;
    mockRenderString.mockReturnValue(extraVertexPlain);

    const result = await getLayout(EWorkerPhase.DotOnly, sampleEdges, sizedVertices, null);
    expect(result.layoutError).toBe(true);
    expect(result.layoutErrorMessage).toBe('Extra vertex found: 2');
  });

  it.each([
    ['width', 'node 0 1 2 2.5 1 "" solid box black lightgrey'],
    ['height', 'node 0 1 2 2 1.5 "" solid box black lightgrey'],
  ])('returns layoutError when output vertex %s exceeds the size threshold', async (_dim, nodeLine) => {
    const badSizePlain = `graph 1 4 3
${nodeLine}
node 1 3 1 1 0.5 "" solid box black lightgrey
stop
`;
    mockRenderString.mockReturnValue(badSizePlain);

    const result = await getLayout(EWorkerPhase.DotOnly, sampleEdges, sizedVertices, null);
    expect(result.layoutError).toBe(true);
    expect(result.layoutErrorMessage).toBe('Vertex 0 failed size threshhold check (0.015)');
  });

  it.each([
    ['left', 'node 0 1.5 2 2 1 "" solid box black lightgrey'],
    ['top', 'node 0 1 2.5 2 1 "" solid box black lightgrey'],
  ])('returns a non-fatal warning when vertex %s exceeds the position threshold', async (_axis, nodeLine) => {
    const driftedPositionPlain = `graph 1 4 3
${nodeLine}
node 1 3 1 1 0.5 "" solid box black lightgrey
stop
`;
    mockRenderString.mockReturnValue(driftedPositionPlain);
    const positionedVertices: TLayoutVertex[] = [
      { vertex: { key: '0' }, left: 1, top: 2, width: 2, height: 1 },
      { vertex: { key: '1' }, left: 3, top: 1, width: 1, height: 0.5 },
    ];

    const result = await getLayout(EWorkerPhase.Edges, sampleEdges, positionedVertices, null);
    expect(result.layoutError).toBeUndefined();
    expect(result.layoutErrorMessage).toBe('Vertex 0 failed position threshhold check (0.015)');
  });

  it('returns layoutError when a single input vertex is missing from output', async () => {
    const missingOnePlain = `graph 1 4 3
node 0 1 2 2 1 "" solid box black lightgrey
stop
`;
    mockRenderString.mockReturnValue(missingOnePlain);

    const result = await getLayout(EWorkerPhase.DotOnly, sampleEdges, sizedVertices, null);
    expect(result.layoutError).toBe(true);
    expect(result.layoutErrorMessage).toBe('Missing vertex: 1');
  });

  it('pluralizes the error message when multiple input vertices are missing from output', async () => {
    const emptyPlain = `graph 1 0 0
stop
`;
    mockRenderString.mockReturnValue(emptyPlain);

    const result = await getLayout(EWorkerPhase.DotOnly, sampleEdges, sizedVertices, null);
    expect(result.layoutError).toBe(true);
    expect(result.layoutErrorMessage).toBe('Missing vertices: 0, 1');
  });

  it('prioritizes a hard layoutError over an earlier position warning', async () => {
    // Vertex 0 drifts in position (Warn), while vertex 1 is missing (Error).
    const warnThenMissingPlain = `graph 1 4 3
node 0 1.5 2 2 1 "" solid box black lightgrey
stop
`;
    mockRenderString.mockReturnValue(warnThenMissingPlain);
    const positionedVertices: TLayoutVertex[] = [
      { vertex: { key: '0' }, left: 1, top: 2, width: 2, height: 1 },
      { vertex: { key: '1' }, left: 3, top: 1, width: 1, height: 0.5 },
    ];

    const result = await getLayout(EWorkerPhase.Edges, sampleEdges, positionedVertices, null);
    expect(result.layoutError).toBe(true);
    expect(result.layoutErrorMessage).toBe('Missing vertex: 1');
  });
});
