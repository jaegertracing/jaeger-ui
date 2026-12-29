// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import Coordinator from './Coordinator';
import LayoutManager from './LayoutManager';
import { ECoordinatorPhase, TUpdate } from './types';
import { TEdge, TLayoutEdge, TLayoutGraph, TLayoutVertex, TSizeVertex } from '../types';

let capturedCallback: (update: TUpdate<unknown, unknown>) => void;
const mockCoordinatorGetLayout = vi.fn();
const mockCoordinatorStopAndRelease = vi.fn();

vi.mock('./Coordinator', () => ({
  default: vi.fn().mockImplementation(function MockCoordinator(
    this: {
      getLayout: typeof mockCoordinatorGetLayout;
      stopAndRelease: typeof mockCoordinatorStopAndRelease;
    },
    callback: (update: TUpdate<unknown, unknown>) => void
  ) {
    capturedCallback = callback;
    this.getLayout = mockCoordinatorGetLayout;
    this.stopAndRelease = mockCoordinatorStopAndRelease;
  }),
}));

const sampleVertices: TSizeVertex[] = [{ vertex: { key: 'a' }, width: 100, height: 50 }];
const sampleEdges: TEdge[] = [{ from: 'a', to: 'a' }];
const sampleGraph: TLayoutGraph = { scale: 1, width: 200, height: 100 };
const layoutVertices: TLayoutVertex[] = [{ vertex: { key: 'a' }, left: 10, top: 20, width: 100, height: 50 }];
const layoutEdges: TLayoutEdge[] = [
  {
    edge: { from: 'a', to: 'a' },
    pathPoints: [
      [10, 20],
      [30, 40],
    ],
  },
];

describe('LayoutManager', () => {
  let consoleWarnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleWarnSpy.mockRestore();
  });

  it('delegates to Coordinator with incrementing layout IDs and resolves positions then layout', async () => {
    const options = { useDotEdges: true };
    const manager = new LayoutManager(options);
    expect(Coordinator).toHaveBeenCalledTimes(1);

    const { positions, layout } = manager.getLayout(sampleEdges, sampleVertices);
    expect(mockCoordinatorGetLayout).toHaveBeenCalledWith(1, sampleEdges, sampleVertices, options);

    capturedCallback({
      type: ECoordinatorPhase.Positions,
      layoutId: 1,
      graph: sampleGraph,
      vertices: layoutVertices,
    });

    await expect(positions).resolves.toEqual({
      graph: sampleGraph,
      vertices: layoutVertices,
      isCancelled: false,
    });

    capturedCallback({
      type: ECoordinatorPhase.Done,
      layoutId: 1,
      graph: sampleGraph,
      vertices: layoutVertices,
      edges: layoutEdges,
    });

    await expect(layout).resolves.toEqual({
      graph: sampleGraph,
      vertices: layoutVertices,
      edges: layoutEdges,
      isCancelled: false,
    });
    expect(manager.pendingResult).toBeNull();
  });

  it('cancels both pending promises when a new layout starts before positions resolve', async () => {
    const manager = new LayoutManager();
    const first = manager.getLayout(sampleEdges, sampleVertices);
    const second = manager.getLayout(sampleEdges, sampleVertices);

    expect(mockCoordinatorGetLayout).toHaveBeenNthCalledWith(1, 1, sampleEdges, sampleVertices, undefined);
    expect(mockCoordinatorGetLayout).toHaveBeenNthCalledWith(2, 2, sampleEdges, sampleVertices, undefined);

    await expect(first.positions).resolves.toEqual({ isCancelled: true });
    await expect(first.layout).resolves.toEqual({ isCancelled: true });

    // Second layout still resolves normally.
    capturedCallback({
      type: ECoordinatorPhase.Done,
      layoutId: 2,
      graph: sampleGraph,
      vertices: layoutVertices,
      edges: layoutEdges,
    });
    await expect(second.layout).resolves.toEqual({
      graph: sampleGraph,
      vertices: layoutVertices,
      edges: layoutEdges,
      isCancelled: false,
    });
  });

  it('cancels only the layout promise when positions already resolved before a new layout starts', async () => {
    const manager = new LayoutManager();
    const first = manager.getLayout(sampleEdges, sampleVertices);

    capturedCallback({
      type: ECoordinatorPhase.Positions,
      layoutId: 1,
      graph: sampleGraph,
      vertices: layoutVertices,
    });

    manager.getLayout(sampleEdges, sampleVertices);

    await expect(first.positions).resolves.toEqual({
      graph: sampleGraph,
      vertices: layoutVertices,
      isCancelled: false,
    });
    await expect(first.layout).resolves.toEqual({ isCancelled: true });
  });

  it('cancels pending work and releases the coordinator on stopAndRelease', async () => {
    const manager = new LayoutManager();
    const pending = manager.getLayout(sampleEdges, sampleVertices);

    manager.stopAndRelease();

    expect(mockCoordinatorStopAndRelease).toHaveBeenCalledTimes(1);
    await expect(pending.positions).resolves.toEqual({ isCancelled: true });
    await expect(pending.layout).resolves.toEqual({ isCancelled: true });

    // Calling again when nothing is pending is a safe no-op for cancellation.
    manager.stopAndRelease();
    expect(mockCoordinatorStopAndRelease).toHaveBeenCalledTimes(2);
  });

  it('ignores updates with no pending layout or a mismatched layoutId', async () => {
    const manager = new LayoutManager();

    // No pending layout yet.
    capturedCallback({
      type: ECoordinatorPhase.Positions,
      layoutId: 1,
      graph: sampleGraph,
      vertices: layoutVertices,
    });

    const { positions } = manager.getLayout(sampleEdges, sampleVertices);

    // Mismatched layoutId.
    capturedCallback({
      type: ECoordinatorPhase.Positions,
      layoutId: 999,
      graph: sampleGraph,
      vertices: layoutVertices,
    });

    // Pending result should still be unresolved until layoutId 1 arrives.
    expect(manager.pendingResult?.isPositionsResolved).toBe(false);
    capturedCallback({
      type: ECoordinatorPhase.Positions,
      layoutId: 1,
      graph: sampleGraph,
      vertices: layoutVertices,
    });
    await expect(positions).resolves.toEqual({
      graph: sampleGraph,
      vertices: layoutVertices,
      isCancelled: false,
    });
  });

  it('warns and ignores duplicate Positions updates for the same layout', () => {
    const manager = new LayoutManager();
    manager.getLayout(sampleEdges, sampleVertices);

    const update: TUpdate = {
      type: ECoordinatorPhase.Positions,
      layoutId: 1,
      graph: sampleGraph,
      vertices: layoutVertices,
    };
    capturedCallback(update);
    capturedCallback(update);

    expect(consoleWarnSpy).toHaveBeenCalledWith('Duplicate positiosn update', update);
  });

  it('throws on invalid update payloads or unrecognized update types', () => {
    const manager = new LayoutManager();
    manager.getLayout(sampleEdges, sampleVertices);

    expect(() =>
      capturedCallback({
        type: ECoordinatorPhase.Positions,
        layoutId: 1,
        graph: sampleGraph,
        vertices: null as unknown as TLayoutVertex[],
      })
    ).toThrow('Invalid state');

    expect(() =>
      capturedCallback({
        type: ECoordinatorPhase.Done,
        layoutId: 1,
        graph: sampleGraph,
        vertices: layoutVertices,
        edges: null as unknown as TLayoutEdge[],
      })
    ).toThrow('Invalid state');

    expect(() =>
      capturedCallback({
        type: 'UnknownPhase' as ECoordinatorPhase.Done,
        layoutId: 1,
        graph: sampleGraph,
        vertices: layoutVertices,
        edges: layoutEdges,
      })
    ).toThrow('Unrecognized update type');
  });
});
