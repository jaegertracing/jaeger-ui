// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import Coordinator from './Coordinator';
import {
  ECoordinatorPhase,
  EWorkerErrorType,
  EWorkerPhase,
  TWorkerErrorMessage,
  TWorkerInputMessage,
  TWorkerOutputMessage,
} from './types';
import { TEdge, TLayoutGraph, TLayoutVertex, TSizeVertex } from '../types';

class MockWorker {
  static instances: MockWorker[] = [];

  id?: number;
  url: string | URL;
  options?: WorkerOptions;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  postMessage = vi.fn<(message: TWorkerInputMessage) => void>();
  terminate = vi.fn();

  constructor(url: string | URL, options?: WorkerOptions) {
    this.url = url;
    this.options = options;
    MockWorker.instances.push(this);
  }

  emitMessage(data: TWorkerOutputMessage | TWorkerErrorMessage | { type: string; meta?: unknown }) {
    this.onmessage?.({ target: this, data } as unknown as MessageEvent);
  }

  emitError() {
    this.onerror?.({ target: this } as unknown as ErrorEvent);
  }

  emitMessageError() {
    this.onmessageerror?.({ target: this } as unknown as MessageEvent);
  }
}

const sampleVertices: TSizeVertex<{ key: string; label: string }>[] = [
  { vertex: { key: 'svc-a', label: 'A' }, width: 72, height: 36 },
  { vertex: { key: 'svc-b', label: 'B' }, width: 72, height: 36 },
];

const sampleEdges: TEdge<{ weight: number }>[] = [{ from: 'svc-a', to: 'svc-b', weight: 3 }];

const dotGraph = { scale: 1, width: 4, height: 2 };
const dotVertices = [
  { vertex: { key: '0' }, left: 1, top: 1, width: 1, height: 0.5 },
  { vertex: { key: '1' }, left: 3, top: 1, width: 1, height: 0.5 },
];
const dotEdges = [
  {
    edge: { from: '0', to: '1' },
    pathPoints: [
      [1.5, 1],
      [2.5, 1],
    ] as [number, number][],
  },
];

describe('Coordinator', () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    MockWorker.instances = [];
    vi.stubGlobal('Worker', MockWorker);
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    consoleErrorSpy.mockRestore();
  });

  it('runs Positions then Edges phases, reuses the idle worker, and emits pixel-converted unmapped updates', () => {
    const callback = vi.fn();
    const coordinator = new Coordinator(callback);

    coordinator.getLayout(1, sampleEdges, sampleVertices);

    expect(MockWorker.instances).toHaveLength(1);
    const worker = MockWorker.instances[0];
    expect(String(worker.url)).toContain('layout.worker');
    expect(worker.options).toEqual({ type: 'module' });
    expect(worker.id).toBe(0);
    expect(worker.postMessage).toHaveBeenCalledTimes(1);

    const firstMsg = worker.postMessage.mock.calls[0][0];
    expect(firstMsg.meta).toEqual({ phase: EWorkerPhase.Positions, layoutId: 1, workerId: 0 });
    expect(firstMsg.edges).toEqual([{ from: '0', to: '1', isBidirectional: undefined }]);
    expect(firstMsg.vertices).toEqual([
      { vertex: { key: '0' }, width: 1, height: 0.5 },
      { vertex: { key: '1' }, width: 1, height: 0.5 },
    ]);

    // Phase 1 completes: Positions update emitted, then Edges phase posted to the same worker.
    worker.emitMessage({
      type: EWorkerPhase.Positions,
      meta: { phase: EWorkerPhase.Positions, layoutId: 1, workerId: 0 },
      graph: dotGraph,
      vertices: dotVertices,
      edges: null,
    });

    expect(MockWorker.instances).toHaveLength(1);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenLastCalledWith({
      type: ECoordinatorPhase.Positions,
      layoutId: 1,
      graph: { scale: 1, width: 288, height: 144 },
      vertices: [
        { vertex: sampleVertices[0].vertex, left: 36, top: 54, width: 72, height: 36 },
        { vertex: sampleVertices[1].vertex, left: 180, top: 54, width: 72, height: 36 },
      ],
    });

    expect(worker.postMessage).toHaveBeenCalledTimes(2);
    expect(worker.postMessage.mock.calls[1][0]).toEqual({
      options: null,
      edges: [{ from: '0', to: '1', isBidirectional: undefined }],
      vertices: dotVertices,
      meta: { phase: EWorkerPhase.Edges, layoutId: 1, workerId: 0 },
    });

    // Phase 2 completes: Done update emitted with pixel-converted edges and worker becomes idle.
    worker.emitMessage({
      type: EWorkerPhase.Edges,
      meta: { phase: EWorkerPhase.Edges, layoutId: 1, workerId: 0 },
      graph: dotGraph,
      vertices: dotVertices,
      edges: dotEdges,
    });

    expect(callback).toHaveBeenCalledTimes(2);
    expect(callback).toHaveBeenLastCalledWith({
      type: ECoordinatorPhase.Done,
      layoutId: 1,
      graph: { scale: 1, width: 288, height: 144 },
      vertices: [
        { vertex: sampleVertices[0].vertex, left: 36, top: 54, width: 72, height: 36 },
        { vertex: sampleVertices[1].vertex, left: 180, top: 54, width: 72, height: 36 },
      ],
      edges: [
        {
          edge: sampleEdges[0],
          pathPoints: [
            [108, 72],
            [180, 72],
          ],
        },
      ],
    });
    expect(coordinator.busyWorkers).toEqual([]);
    expect(coordinator.idleWorkers).toEqual([worker]);
  });

  it('runs a single DotOnly phase when options.useDotEdges is true and emits both Positions and Done', () => {
    const callback = vi.fn();
    const coordinator = new Coordinator(callback);

    coordinator.getLayout(2, sampleEdges, sampleVertices, { useDotEdges: true });

    const worker = MockWorker.instances[0];
    expect(worker.postMessage).toHaveBeenCalledTimes(1);
    expect(worker.postMessage.mock.calls[0][0].meta.phase).toBe(EWorkerPhase.DotOnly);

    worker.emitMessage({
      type: EWorkerPhase.DotOnly,
      meta: { phase: EWorkerPhase.DotOnly, layoutId: 2, workerId: 0 },
      graph: dotGraph,
      vertices: dotVertices,
      edges: dotEdges,
    });

    expect(callback).toHaveBeenCalledTimes(2);
    expect(callback.mock.calls[0][0].type).toBe(ECoordinatorPhase.Positions);
    expect(callback.mock.calls[1][0].type).toBe(ECoordinatorPhase.Done);
    // No follow-up Edges work is posted for DotOnly.
    expect(worker.postMessage).toHaveBeenCalledTimes(1);
  });

  it('forwards layout options to the worker and applies custom dpi when converting coordinates', () => {
    const callback = vi.fn();
    const coordinator = new Coordinator(callback);
    const options = { dpi: 96, useDotEdges: true };

    coordinator.getLayout(2, sampleEdges, sampleVertices, options);

    const worker = MockWorker.instances[0];
    expect(worker.postMessage).toHaveBeenCalledTimes(1);
    expect(worker.postMessage.mock.calls[0][0]).toEqual({
      options,
      edges: [{ from: '0', to: '1', isBidirectional: undefined }],
      vertices: [
        { vertex: { key: '0' }, width: 0.75, height: 0.375 },
        { vertex: { key: '1' }, width: 0.75, height: 0.375 },
      ],
      meta: { phase: EWorkerPhase.DotOnly, layoutId: 2, workerId: 0 },
    });

    worker.emitMessage({
      type: EWorkerPhase.DotOnly,
      meta: { phase: EWorkerPhase.DotOnly, layoutId: 2, workerId: 0 },
      graph: dotGraph,
      vertices: dotVertices,
      edges: dotEdges,
    });

    expect(callback).toHaveBeenLastCalledWith({
      type: ECoordinatorPhase.Done,
      layoutId: 2,
      graph: { scale: 1, width: 384, height: 192 },
      vertices: [
        { vertex: sampleVertices[0].vertex, left: 48, top: 72, width: 96, height: 48 },
        { vertex: sampleVertices[1].vertex, left: 240, top: 72, width: 96, height: 48 },
      ],
      edges: [
        {
          edge: sampleEdges[0],
          pathPoints: [
            [144, 96],
            [240, 96],
          ],
        },
      ],
    });
  });

  it('terminates busy workers when a new layout starts and terminates all workers on stopAndRelease', () => {
    const coordinator = new Coordinator(vi.fn());

    coordinator.getLayout(1, sampleEdges, sampleVertices);
    const firstWorker = MockWorker.instances[0];

    // Starting layout 2 kills busy worker 0 and spawns worker 1.
    coordinator.getLayout(2, sampleEdges, sampleVertices, { useDotEdges: true });
    expect(firstWorker.terminate).toHaveBeenCalledTimes(1);
    expect(MockWorker.instances).toHaveLength(2);
    const secondWorker = MockWorker.instances[1];
    expect(secondWorker.id).toBe(1);

    // Finish layout 2 so secondWorker becomes idle.
    secondWorker.emitMessage({
      type: EWorkerPhase.DotOnly,
      meta: { phase: EWorkerPhase.DotOnly, layoutId: 2, workerId: 1 },
      graph: dotGraph,
      vertices: dotVertices,
      edges: dotEdges,
    });
    expect(coordinator.idleWorkers).toEqual([secondWorker]);

    // Reuse secondWorker as a busy worker for layout 3 and add a separate idle worker so stopAndRelease terminates both lists.
    coordinator.getLayout(3, sampleEdges, sampleVertices);
    expect(coordinator.busyWorkers).toEqual([secondWorker]);

    const extraIdle = coordinator._initWorker();
    coordinator.idleWorkers.push(extraIdle);

    coordinator.stopAndRelease();

    expect(secondWorker.terminate).toHaveBeenCalledTimes(1);
    expect(extraIdle.terminate).toHaveBeenCalledTimes(1);
    expect(coordinator.idleWorkers).toEqual([]);
    expect(coordinator.busyWorkers).toEqual([]);
    expect(coordinator.currentLayout).toBeNull();
  });

  it('throws if _postWork is called without an active layout', () => {
    const coordinator = new Coordinator(vi.fn());
    expect(() => coordinator._postWork(EWorkerPhase.Positions, [], [])).toThrow(
      '_startWork called without a current layout'
    );
  });

  it('kills an unrecognized worker passed to _makeWorkerIdle', () => {
    const coordinator = new Coordinator(vi.fn());
    const strayWorker = coordinator._initWorker();

    coordinator._makeWorkerIdle(strayWorker);

    expect(strayWorker.terminate).toHaveBeenCalledTimes(1);
    expect(coordinator.idleWorkers).toEqual([]);
  });

  it('handles worker onerror for both tracked and unknown workers', () => {
    const coordinator = new Coordinator(vi.fn());
    coordinator.getLayout(1, sampleEdges, sampleVertices);
    const trackedWorker = MockWorker.instances[0];

    trackedWorker.emitError();

    expect(trackedWorker.terminate).toHaveBeenCalledTimes(1);
    expect(coordinator.busyWorkers).toEqual([]);
    expect(consoleErrorSpy).toHaveBeenCalledWith('Viz worker onerror');

    consoleErrorSpy.mockClear();
    const unknownWorker = coordinator._initWorker();
    (unknownWorker as unknown as MockWorker).emitError();

    expect(unknownWorker.terminate).not.toHaveBeenCalled();
    expect(consoleErrorSpy).toHaveBeenCalledWith('Viz worker onerror from unknown viz worker');
  });

  it('logs message errors from _handleVizWorkerMessageError', () => {
    const coordinator = new Coordinator(vi.fn());
    coordinator.getLayout(1, sampleEdges, sampleVertices);
    const worker = MockWorker.instances[0];

    worker.emitMessageError();

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        currentLayout: coordinator.currentLayout,
        errorType: '_handleVizWorkerMessageError',
      })
    );
  });

  it('handles error, stale, layout-error, and unknown worker messages without invoking callback', () => {
    const callback = vi.fn();
    const coordinator = new Coordinator(callback);
    coordinator.getLayout(1, sampleEdges, sampleVertices);
    const worker = MockWorker.instances[0];

    // Active worker error
    worker.emitMessage({
      type: EWorkerErrorType.Error,
      meta: { phase: EWorkerPhase.Positions, layoutId: 1, workerId: 0 },
      errorMessage: 'boom',
    });
    expect(consoleErrorSpy).toHaveBeenCalledWith('Error from viz.worker', expect.anything());

    // Stale worker error
    consoleErrorSpy.mockClear();
    worker.emitMessage({
      type: EWorkerErrorType.Error,
      meta: { phase: EWorkerPhase.Positions, layoutId: 99, workerId: 0 },
      errorMessage: 'old boom',
    });
    expect(consoleErrorSpy).toHaveBeenCalledWith('(stale) Error from viz.worker', expect.anything());

    // Stale non-error result is ignored silently
    consoleErrorSpy.mockClear();
    worker.emitMessage({
      type: EWorkerPhase.Positions,
      meta: { phase: EWorkerPhase.Positions, layoutId: 99, workerId: 0 },
      graph: dotGraph,
      vertices: dotVertices,
      edges: null,
    });
    expect(consoleErrorSpy).not.toHaveBeenCalled();

    // LayoutError
    worker.emitMessage({
      type: EWorkerErrorType.LayoutError,
      meta: { phase: EWorkerPhase.Positions, layoutId: 1, workerId: 0 },
      graph: dotGraph,
      vertices: dotVertices,
      edges: null,
      layoutErrorMessage: 'bad size',
    });
    expect(consoleErrorSpy).toHaveBeenCalledWith('layout-error', expect.anything());

    // Unknown message type
    consoleErrorSpy.mockClear();
    worker.emitMessage({
      type: 'UnexpectedType',
      meta: { phase: EWorkerPhase.Positions, layoutId: 1, workerId: 0 },
    });
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      'Unknown worker message type: UnexpectedType',
      expect.anything()
    );

    expect(callback).not.toHaveBeenCalled();
  });

  it('guards _processResult against missing layout, mismatched state, and malformed result data', () => {
    const callback = vi.fn();
    const coordinator = new Coordinator(callback);

    // No active layout
    coordinator._processResult(EWorkerPhase.Positions, {
      type: EWorkerPhase.Positions,
      meta: { phase: EWorkerPhase.Positions, layoutId: 1, workerId: 0 },
      graph: dotGraph,
      vertices: dotVertices,
      edges: null,
    });
    expect(callback).not.toHaveBeenCalled();

    coordinator.getLayout(1, sampleEdges, sampleVertices);

    // Mismatched workerId
    coordinator._processResult(EWorkerPhase.Positions, {
      type: EWorkerPhase.Positions,
      meta: { phase: EWorkerPhase.Positions, layoutId: 1, workerId: 999 },
      graph: dotGraph,
      vertices: dotVertices,
      edges: null,
    });
    expect(consoleErrorSpy).toHaveBeenCalledWith('Have work results, but in an invalid state');

    // Mismatched phase (status is Positions, result claims Edges)
    consoleErrorSpy.mockClear();
    coordinator._processResult(EWorkerPhase.Edges, {
      type: EWorkerPhase.Edges,
      meta: { phase: EWorkerPhase.Edges, layoutId: 1, workerId: 0 },
      graph: dotGraph,
      vertices: dotVertices,
      edges: dotEdges,
    });
    expect(consoleErrorSpy).toHaveBeenCalledWith('Have work results, but in an invalid state');

    // Missing vertices
    consoleErrorSpy.mockClear();
    coordinator._processResult(EWorkerPhase.Positions, {
      type: EWorkerPhase.Positions,
      meta: { phase: EWorkerPhase.Positions, layoutId: 1, workerId: 0 },
      graph: dotGraph,
      vertices: null as unknown as TLayoutVertex[],
      edges: null,
    });
    expect(consoleErrorSpy).toHaveBeenCalledWith('Have work results, but recieved invalid result data');

    // Missing graph
    consoleErrorSpy.mockClear();
    coordinator._processResult(EWorkerPhase.Positions, {
      type: EWorkerPhase.Positions,
      meta: { phase: EWorkerPhase.Positions, layoutId: 1, workerId: 0 },
      graph: null as unknown as TLayoutGraph,
      vertices: dotVertices,
      edges: null,
    });
    expect(consoleErrorSpy).toHaveBeenCalledWith('Have work results, but recieved invalid result data');

    // Missing edges when required for DotOnly phase (layout 2 spawned workerId 1)
    consoleErrorSpy.mockClear();
    coordinator.getLayout(2, sampleEdges, sampleVertices, { useDotEdges: true });
    coordinator._processResult(EWorkerPhase.DotOnly, {
      type: EWorkerPhase.DotOnly,
      meta: { phase: EWorkerPhase.DotOnly, layoutId: 2, workerId: 1 },
      graph: dotGraph,
      vertices: dotVertices,
      edges: null,
    });
    expect(consoleErrorSpy).toHaveBeenCalledWith('Have work results, but recieved invalid result data');
    expect(callback).not.toHaveBeenCalled();
  });
});
