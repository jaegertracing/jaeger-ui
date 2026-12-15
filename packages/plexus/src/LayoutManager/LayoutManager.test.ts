// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ECoordinatorPhase } from './types';
import { TEdge, TLayoutGraph, TLayoutVertex, TSizeVertex } from '../types';

const hoisted = vi.hoisted(() => {
  const instances: MockCoordinator[] = [];
  class MockCoordinator {
    callback: (update: unknown) => void;
    getLayout = vi.fn();
    stopAndRelease = vi.fn();

    constructor(callback: (update: unknown) => void) {
      this.callback = callback;
      instances.push(this);
    }
  }
  return { MockCoordinator, instances };
});

vi.mock('./Coordinator', () => ({ default: hoisted.MockCoordinator }));

import LayoutManager from './LayoutManager';

const graph = { height: 100, width: 100 } as unknown as TLayoutGraph;
const vertices = [{ height: 10, vertex: { key: 'a' }, width: 10 }] as unknown as TSizeVertex<{}>[];
const edges = [{ from: 'a', to: 'b' }] as unknown as TEdge<{}>[];
const layoutVertices = [{ height: 10, vertex: { key: 'a' }, width: 10 }] as unknown as TLayoutVertex<{}>[];

function coordinator() {
  return hoisted.instances[hoisted.instances.length - 1];
}

describe('LayoutManager', () => {
  beforeEach(() => {
    hoisted.instances.length = 0;
    vi.clearAllMocks();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('starts with no pending layout', () => {
    const manager = new LayoutManager({ rankdir: 'LR' });

    expect(manager.layoutId).toBe(0);
    expect(manager.pendingResult).toBeNull();
    expect(manager.options).toEqual({ rankdir: 'LR' });
  });

  it('asks the coordinator for a layout with a fresh id', () => {
    const manager = new LayoutManager(undefined);

    const { layout, positions } = manager.getLayout(edges, vertices);

    expect(coordinator().getLayout).toHaveBeenCalledWith(1, edges, vertices, undefined);
    expect(manager.pendingResult).toEqual(expect.objectContaining({ id: 1, isPositionsResolved: false }));
    expect(positions).toBeInstanceOf(Promise);
    expect(layout).toBeInstanceOf(Promise);
  });

  it('resolves the positions promise on a positions update', async () => {
    const manager = new LayoutManager(undefined);
    const { positions } = manager.getLayout(edges, vertices);

    coordinator().callback({
      graph,
      layoutId: 1,
      type: ECoordinatorPhase.Positions,
      vertices: layoutVertices,
    });

    await expect(positions).resolves.toEqual({ graph, isCancelled: false, vertices: layoutVertices });
    expect(manager.pendingResult).toEqual(expect.objectContaining({ id: 1, isPositionsResolved: true }));
  });

  it('resolves the layout promise on a done update and clears the pending result', async () => {
    const manager = new LayoutManager(undefined);
    const { layout } = manager.getLayout(edges, vertices);

    coordinator().callback({
      edges: [{ edge: { from: 'a', to: 'b' }, pathPoints: [] }],
      graph,
      layoutId: 1,
      type: ECoordinatorPhase.Done,
      vertices: layoutVertices,
    });

    await expect(layout).resolves.toEqual({
      edges: [{ edge: { from: 'a', to: 'b' }, pathPoints: [] }],
      graph,
      isCancelled: false,
      vertices: layoutVertices,
    });
    expect(manager.pendingResult).toBeNull();
  });

  it('ignores an update for another layout', async () => {
    const manager = new LayoutManager(undefined);
    const { positions } = manager.getLayout(edges, vertices);

    coordinator().callback({
      graph,
      layoutId: 99,
      type: ECoordinatorPhase.Positions,
      vertices: layoutVertices,
    });

    expect(manager.pendingResult).toEqual(expect.objectContaining({ id: 1, isPositionsResolved: false }));
    let settled = false;
    positions.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
  });

  it('ignores an update when nothing is pending', () => {
    new LayoutManager(undefined);

    expect(() =>
      coordinator().callback({
        graph,
        layoutId: 1,
        type: ECoordinatorPhase.Positions,
        vertices: layoutVertices,
      })
    ).not.toThrow();
  });

  it('warns and keeps the first positions result on a duplicate', async () => {
    const manager = new LayoutManager(undefined);
    const { positions } = manager.getLayout(edges, vertices);
    const update = { graph, layoutId: 1, type: ECoordinatorPhase.Positions, vertices: layoutVertices };

    coordinator().callback(update);
    coordinator().callback(update);

    await expect(positions).resolves.toEqual({ graph, isCancelled: false, vertices: layoutVertices });
    expect(console.warn).toHaveBeenCalledWith('Duplicate positiosn update', update);
  });

  it('throws on an unrecognised update type', () => {
    const manager = new LayoutManager(undefined);
    manager.getLayout(edges, vertices);

    expect(() =>
      coordinator().callback({
        graph,
        layoutId: 1,
        type: 'Nope' as ECoordinatorPhase,
        vertices: layoutVertices,
      })
    ).toThrow('Unrecognized update type');
  });

  it('cancels the pending layout when a new one starts', async () => {
    const manager = new LayoutManager(undefined);
    const first = manager.getLayout(edges, vertices);

    manager.getLayout(edges, vertices);

    await expect(first.positions).resolves.toEqual({ isCancelled: true });
    await expect(first.layout).resolves.toEqual({ isCancelled: true });
    expect(manager.pendingResult).toEqual(expect.objectContaining({ id: 2, isPositionsResolved: false }));
    expect(coordinator().getLayout).toHaveBeenLastCalledWith(2, edges, vertices, undefined);
  });

  it('cancels the pending layout and releases the coordinator on stopAndRelease', async () => {
    const manager = new LayoutManager(undefined);
    const pending = manager.getLayout(edges, vertices);

    manager.stopAndRelease();

    await expect(pending.layout).resolves.toEqual({ isCancelled: true });
    expect(coordinator().stopAndRelease).toHaveBeenCalled();
    expect(manager.pendingResult).toBeNull();
  });

  it('cancels without waiting for a positions result', async () => {
    const manager = new LayoutManager(undefined);
    const { positions } = manager.getLayout(edges, vertices);
    coordinator().callback({
      graph,
      layoutId: 1,
      type: ECoordinatorPhase.Positions,
      vertices: layoutVertices,
    });

    manager.getLayout(edges, vertices);

    await expect(positions).resolves.toEqual({ graph, isCancelled: false, vertices: layoutVertices });
  });
});
