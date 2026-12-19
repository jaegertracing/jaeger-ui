// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import * as convCoord from './dot/conv-coord';
import convInputs from './convInputs';
import Coordinator from './Coordinator';
import { ECoordinatorPhase, EWorkerErrorType, EWorkerPhase, TUpdate } from './types';
import { TEdge, TLayoutGraph, TSizeVertex } from '../types';

vi.mock('./dot/conv-coord', () => ({
  edgeToPixels: vi.fn((_graph: TLayoutGraph, edge: object) => ({ ...edge, pixels: true })),
  graphToPixels: vi.fn((graph: TLayoutGraph) => ({ ...graph, pixels: true })),
  vertexToDot: vi.fn((vertex: object) => ({ ...vertex, dot: true })),
  vertexToPixels: vi.fn(() => (vertex: object) => ({ ...vertex, pixels: true })),
}));

vi.mock('./convInputs', () => ({ default: vi.fn() }));

class MockWorker {
  static instances: MockWorker[] = [];

  id = -1;
  onmessage: ((event: unknown) => void) | null = null;
  onmessageerror: ((event: unknown) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  postMessage = vi.fn();
  terminate = vi.fn();

  constructor() {
    MockWorker.instances.push(this);
  }
}

const mockedConvInputs = vi.mocked(convInputs);

const graph = { edges: [], height: 100, nodes: [], width: 100 } as unknown as TLayoutGraph;

function makeInputs() {
  const inEdges = [{ from: 'a', to: 'b' }] as unknown as TEdge<{}>[];
  const inVertices = [{ height: 10, vertex: { key: 'a' }, width: 10 }] as unknown as TSizeVertex<{}>[];
  const cleaned = {
    edges: [{ from: 'a', to: 'b' }],
    vertices: [{ height: 10, vertex: { key: 'a' }, width: 10 }],
  };
  const unmapEdges = vi.fn((edges: object[]) => edges.map(edge => ({ ...edge, unmapped: true })));
  const unmapVertices = vi.fn((vertices: object[]) =>
    vertices.map(vertex => ({ ...vertex, unmapped: true }))
  );
  mockedConvInputs.mockReturnValue({
    cleaned,
    edges: cleaned.edges,
    unmapEdges,
    unmapVertices,
    vertices: cleaned.vertices,
  } as never);
  return { cleaned, inEdges, inVertices, unmapEdges, unmapVertices };
}

function positionsMessage(worker: MockWorker, layoutId: number) {
  return {
    data: {
      edges: null,
      graph,
      meta: { layoutId, phase: EWorkerPhase.Positions, workerId: worker.id },
      type: EWorkerPhase.Positions,
      vertices: [{ vertex: { key: 'a' } }],
    },
    target: worker,
  };
}

function edgesMessage(worker: MockWorker, layoutId: number) {
  return {
    data: {
      edges: [{ from: 'a', to: 'b' }],
      graph,
      meta: { layoutId, phase: EWorkerPhase.Edges, workerId: worker.id },
      type: EWorkerPhase.Edges,
      vertices: [{ vertex: { key: 'a' } }],
    },
    target: worker,
  };
}

function dotOnlyMessage(worker: MockWorker, layoutId: number) {
  return {
    data: {
      edges: [{ from: 'a', to: 'b' }],
      graph,
      meta: { layoutId, phase: EWorkerPhase.DotOnly, workerId: worker.id },
      type: EWorkerPhase.DotOnly,
      vertices: [{ vertex: { key: 'a' } }],
    },
    target: worker,
  };
}

describe('Coordinator', () => {
  let callback: Mock<(update: TUpdate<unknown, unknown>) => void>;
  let coordinator: Coordinator;

  beforeEach(() => {
    vi.clearAllMocks();
    MockWorker.instances = [];
    // @ts-expect-error the coordinator only uses the Worker constructor and the members mocked above
    globalThis.Worker = MockWorker;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    callback = vi.fn<(update: TUpdate<unknown, unknown>) => void>();
    coordinator = new Coordinator(update => callback(update));
  });

  it('starts with no layout and no workers', () => {
    expect(coordinator.currentLayout).toBeNull();
    expect(coordinator.idleWorkers).toHaveLength(0);
    expect(coordinator.busyWorkers).toHaveLength(0);
  });

  it('posts positions work to a new worker and records the layout', () => {
    const { cleaned, inEdges, inVertices } = makeInputs();

    coordinator.getLayout(7, inEdges, inVertices, { rankdir: 'LR' });

    expect(convCoord.vertexToDot).toHaveBeenCalledTimes(cleaned.vertices.length);
    expect(MockWorker.instances).toHaveLength(1);
    const worker = MockWorker.instances[0];
    expect(worker.postMessage).toHaveBeenCalledWith({
      edges: cleaned.edges,
      meta: { layoutId: 7, phase: EWorkerPhase.Positions, workerId: 0 },
      options: { rankdir: 'LR' },
      vertices: cleaned.vertices.map(() => expect.objectContaining({ dot: true })),
    });
    expect(coordinator.busyWorkers).toEqual([worker]);
    expect(coordinator.currentLayout).toEqual(
      expect.objectContaining({
        id: 7,
        options: { rankdir: 'LR' },
        status: { phase: ECoordinatorPhase.Positions, workerId: 0 },
      })
    );
  });

  it('posts dot-only work when useDotEdges is set', () => {
    const { inEdges, inVertices } = makeInputs();

    coordinator.getLayout(1, inEdges, inVertices, { useDotEdges: true });

    expect(MockWorker.instances[0].postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ meta: { layoutId: 1, phase: EWorkerPhase.DotOnly, workerId: 0 } })
    );
  });

  it('kills workers left busy by a previous layout', () => {
    const { inEdges, inVertices } = makeInputs();
    coordinator.getLayout(1, inEdges, inVertices, undefined);
    const first = MockWorker.instances[0];

    coordinator.getLayout(2, inEdges, inVertices, undefined);

    expect(first.terminate).toHaveBeenCalled();
    expect(MockWorker.instances).toHaveLength(2);
    expect(coordinator.busyWorkers).toHaveLength(1);
    expect(coordinator.busyWorkers[0]).not.toBe(first);
  });

  it('reports positions, then asks the same worker for edges', () => {
    const { cleaned, inEdges, inVertices, unmapVertices } = makeInputs();
    coordinator.getLayout(3, inEdges, inVertices, undefined);
    const worker = MockWorker.instances[0];

    worker.onmessage?.(positionsMessage(worker, 3));

    expect(unmapVertices).toHaveBeenCalled();
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith({
      graph: expect.objectContaining({ pixels: true }),
      layoutId: 3,
      type: ECoordinatorPhase.Positions,
      vertices: [expect.objectContaining({ unmapped: true })],
    });
    expect(worker.postMessage).toHaveBeenLastCalledWith({
      edges: cleaned.edges,
      meta: { layoutId: 3, phase: EWorkerPhase.Edges, workerId: 0 },
      options: null,
      vertices: [{ vertex: { key: 'a' } }],
    });
    expect(coordinator.currentLayout?.status.phase).toBe(EWorkerPhase.Edges);
  });

  it('reports done when the edge phase returns', () => {
    const { inEdges, inVertices, unmapEdges } = makeInputs();
    coordinator.getLayout(4, inEdges, inVertices, undefined);
    const worker = MockWorker.instances[0];
    worker.onmessage?.(positionsMessage(worker, 4));
    callback.mockClear();

    worker.onmessage?.(edgesMessage(worker, 4));

    expect(unmapEdges).toHaveBeenCalled();
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith({
      edges: [expect.objectContaining({ pixels: true, unmapped: true })],
      graph: expect.objectContaining({ pixels: true }),
      layoutId: 4,
      type: ECoordinatorPhase.Done,
      vertices: [expect.objectContaining({ unmapped: true })],
    });
    expect(worker.postMessage).toHaveBeenCalledTimes(2);
  });

  it('reports positions and done from a single dot-only result', () => {
    const { inEdges, inVertices } = makeInputs();
    coordinator.getLayout(5, inEdges, inVertices, { useDotEdges: true });
    const worker = MockWorker.instances[0];

    worker.onmessage?.(dotOnlyMessage(worker, 5));

    expect(callback).toHaveBeenCalledTimes(2);
    expect(callback.mock.calls[0][0].type).toBe(ECoordinatorPhase.Positions);
    expect(callback.mock.calls[1][0].type).toBe(ECoordinatorPhase.Done);
    expect(worker.postMessage).toHaveBeenCalledTimes(1);
  });

  it('reuses an idle worker for the next layout', () => {
    const { inEdges, inVertices } = makeInputs();
    coordinator.getLayout(1, inEdges, inVertices, undefined);
    const worker = MockWorker.instances[0];
    worker.onmessage?.(positionsMessage(worker, 1));
    worker.onmessage?.(edgesMessage(worker, 1));

    expect(coordinator.idleWorkers).toEqual([worker]);
    expect(coordinator.busyWorkers).toHaveLength(0);

    coordinator.getLayout(2, inEdges, inVertices, undefined);

    expect(MockWorker.instances).toHaveLength(1);
    expect(worker.postMessage).toHaveBeenCalledTimes(3);
    expect(worker.terminate).not.toHaveBeenCalled();
    expect(coordinator.currentLayout?.id).toBe(2);
  });

  it('ignores a result from a superseded layout', () => {
    const { inEdges, inVertices } = makeInputs();
    coordinator.getLayout(1, inEdges, inVertices, undefined);
    const stale = MockWorker.instances[0];
    coordinator.getLayout(2, inEdges, inVertices, undefined);

    stale.onmessage?.(positionsMessage(stale, 1));

    expect(callback).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });

  it('ignores results when there is no current layout', () => {
    const { inEdges, inVertices } = makeInputs();
    coordinator.getLayout(1, inEdges, inVertices, undefined);
    const worker = MockWorker.instances[0];
    coordinator.currentLayout = null;

    worker.onmessage?.(positionsMessage(worker, 1));

    expect(callback).not.toHaveBeenCalled();
  });

  it('logs and drops a result that does not match the worker in flight', () => {
    const { inEdges, inVertices } = makeInputs();
    coordinator.getLayout(1, inEdges, inVertices, undefined);
    const worker = MockWorker.instances[0];

    worker.onmessage?.({
      data: {
        edges: null,
        graph,
        meta: { layoutId: 1, phase: EWorkerPhase.Positions, workerId: 99 },
        type: EWorkerPhase.Positions,
        vertices: [{ vertex: { key: 'a' } }],
      },
      target: worker,
    });

    expect(callback).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith('Have work results, but in an invalid state');
  });

  it('logs and drops a result without vertices or graph', () => {
    const { inEdges, inVertices } = makeInputs();
    coordinator.getLayout(1, inEdges, inVertices, undefined);
    const worker = MockWorker.instances[0];

    worker.onmessage?.({
      data: {
        edges: null,
        graph: null,
        meta: { layoutId: 1, phase: EWorkerPhase.Positions, workerId: 0 },
        type: EWorkerPhase.Positions,
        vertices: null,
      },
      target: worker,
    });

    expect(callback).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith('Have work results, but recieved invalid result data');
  });

  it('logs a worker error without reporting a layout', () => {
    const { inEdges, inVertices } = makeInputs();
    coordinator.getLayout(1, inEdges, inVertices, undefined);
    const worker = MockWorker.instances[0];

    worker.onmessage?.({
      data: {
        errorMessage: 'boom',
        meta: { layoutId: 1, phase: EWorkerPhase.Positions, workerId: 0 },
        type: EWorkerErrorType.Error,
      },
      target: worker,
    });

    expect(callback).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith('Error from viz.worker', expect.anything());
    expect(coordinator.idleWorkers).toEqual([worker]);
  });

  it('marks an error from a superseded layout as stale', () => {
    const { inEdges, inVertices } = makeInputs();
    coordinator.getLayout(1, inEdges, inVertices, undefined);
    const stale = MockWorker.instances[0];
    // A message already in flight from the old worker still reaches the handler after
    // the new layout replaced it, which is the race the stale check guards against.
    const inFlightHandler = stale.onmessage;
    coordinator.getLayout(2, inEdges, inVertices, undefined);

    inFlightHandler?.({
      data: {
        errorMessage: 'boom',
        meta: { layoutId: 1, phase: EWorkerPhase.Positions, workerId: 0 },
        type: EWorkerErrorType.Error,
      },
      target: stale,
    });

    expect(callback).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith('(stale) Error from viz.worker', expect.anything());
  });

  it('logs a layout error without reporting a layout', () => {
    const { inEdges, inVertices } = makeInputs();
    coordinator.getLayout(1, inEdges, inVertices, undefined);
    const worker = MockWorker.instances[0];

    worker.onmessage?.({
      data: {
        layoutErrorMessage: 'nope',
        meta: { layoutId: 1, phase: EWorkerPhase.Positions, workerId: 0 },
        type: EWorkerErrorType.LayoutError,
      },
      target: worker,
    });

    expect(callback).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith('layout-error', expect.anything());
  });

  it('logs an unknown worker message type', () => {
    const { inEdges, inVertices } = makeInputs();
    coordinator.getLayout(1, inEdges, inVertices, undefined);
    const worker = MockWorker.instances[0];

    worker.onmessage?.({
      data: {
        edges: null,
        graph,
        meta: { layoutId: 1, phase: EWorkerPhase.Positions, workerId: 0 },
        type: 'Nope',
        vertices: [{ vertex: { key: 'a' } }],
      },
      target: worker,
    });

    expect(callback).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith('Unknown worker message type: Nope', expect.anything());
  });

  it('kills a worker that raises onerror', () => {
    const { inEdges, inVertices } = makeInputs();
    coordinator.getLayout(1, inEdges, inVertices, undefined);
    const worker = MockWorker.instances[0];

    worker.onerror?.({ target: worker });

    expect(worker.terminate).toHaveBeenCalled();
    expect(coordinator.busyWorkers).toHaveLength(0);
    expect(coordinator.idleWorkers).toHaveLength(0);
    expect(console.error).toHaveBeenCalledWith('Viz worker onerror');
  });

  it('logs an error for an onerror event from an unknown worker', () => {
    const { inEdges, inVertices } = makeInputs();
    coordinator.getLayout(1, inEdges, inVertices, undefined);
    const worker = MockWorker.instances[0];
    const stranger = new MockWorker();

    worker.onerror?.({ target: stranger });

    expect(worker.terminate).not.toHaveBeenCalled();
    expect(coordinator.busyWorkers).toEqual([worker]);
    expect(console.error).toHaveBeenCalledWith('Viz worker onerror from unknown viz worker');
  });

  it('logs a message error', () => {
    const { inEdges, inVertices } = makeInputs();
    coordinator.getLayout(1, inEdges, inVertices, undefined);
    const worker = MockWorker.instances[0];

    worker.onmessageerror?.({ data: 'bad' });

    expect(console.error).toHaveBeenCalledWith(
      expect.objectContaining({ errorType: '_handleVizWorkerMessageError' })
    );
  });

  it('terminates every worker and clears the layout on stopAndRelease', () => {
    const { inEdges, inVertices } = makeInputs();
    coordinator.getLayout(1, inEdges, inVertices, undefined);
    const worker = MockWorker.instances[0];
    worker.onmessage?.(positionsMessage(worker, 1));
    worker.onmessage?.(edgesMessage(worker, 1));
    expect(coordinator.idleWorkers).toEqual([worker]);

    coordinator.stopAndRelease();

    expect(worker.terminate).toHaveBeenCalled();
    expect(coordinator.idleWorkers).toHaveLength(0);
    expect(coordinator.busyWorkers).toHaveLength(0);
    expect(coordinator.currentLayout).toBeNull();
  });

  it('throws when work is posted without a layout', () => {
    expect(() => coordinator._postWork(EWorkerPhase.Positions, [], [])).toThrow(
      '_startWork called without a current layout'
    );
  });
});
