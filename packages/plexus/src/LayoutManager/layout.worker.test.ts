// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import getLayout from './getLayout';
import { EWorkerErrorType, EWorkerPhase, TLayoutWorkerMeta, TWorkerInputMessage } from './types';

vi.mock('./getLayout', () => ({
  default: vi.fn(),
}));

const mockGetLayout = vi.mocked(getLayout);

describe('layout.worker', () => {
  let postMessageSpy: ReturnType<typeof vi.spyOn>;
  const origOnMessage = self.onmessage;
  const origOnError = self.onerror;
  const origOnMessageError = (self as unknown as { onmessageerror: unknown }).onmessageerror;

  beforeAll(async () => {
    await import('./layout.worker');
  });

  beforeEach(() => {
    vi.clearAllMocks();
    postMessageSpy = vi.spyOn(self, 'postMessage').mockImplementation(() => {});
  });

  afterEach(() => {
    postMessageSpy.mockRestore();
  });

  afterAll(() => {
    self.onmessage = origOnMessage;
    self.onerror = origOnError;
    (self as unknown as { onmessageerror: unknown }).onmessageerror = origOnMessageError;
  });

  it('posts layout results with the phase as message type and clears currentMeta afterward', async () => {
    const meta: TLayoutWorkerMeta = { layoutId: 1, workerId: 2, phase: EWorkerPhase.Positions };
    const graph = { scale: 1, width: 10, height: 5 };
    const vertices = [{ vertex: { key: '0' }, left: 1, top: 2, width: 3, height: 4 }];
    mockGetLayout.mockResolvedValue({ graph, vertices, edges: null });

    const input: TWorkerInputMessage = {
      edges: [{ from: '0', to: '0' }],
      vertices: [{ vertex: { key: '0' }, width: 3, height: 4 }],
      options: { rankdir: 'TB' },
      meta,
    };

    const onmessage = self.onmessage as (ev: MessageEvent) => Promise<void>;
    await onmessage(new MessageEvent('message', { data: input }));

    expect(mockGetLayout).toHaveBeenCalledWith(EWorkerPhase.Positions, input.edges, input.vertices, {
      rankdir: 'TB',
    });
    expect(postMessageSpy).toHaveBeenCalledWith({
      meta,
      type: EWorkerPhase.Positions,
      graph,
      vertices,
      edges: null,
    });

    // After handleMessage completes, currentMeta should be reset to null.
    postMessageSpy.mockClear();
    const onmessageerror = (self as unknown as { onmessageerror: (ev: MessageEvent) => void }).onmessageerror;
    onmessageerror(new MessageEvent('messageerror', { data: 'after-reset' }));
    expect(postMessageSpy).toHaveBeenCalledWith({
      type: EWorkerErrorType.Error,
      meta: null,
      errorMessage: { message: 'after-reset' },
    });
  });

  it('posts LayoutError type and omits layoutError flag when getLayout reports a layout error', async () => {
    const meta: TLayoutWorkerMeta = { layoutId: 3, workerId: 0, phase: EWorkerPhase.DotOnly };
    const graph = { scale: 1, width: 4, height: 2 };
    mockGetLayout.mockResolvedValue({
      graph,
      vertices: [],
      edges: [],
      layoutError: true,
      layoutErrorMessage: 'Missing vertex: 0',
    });

    const input: TWorkerInputMessage = {
      edges: [],
      vertices: [{ vertex: { key: '0' }, width: 1, height: 1 }],
      options: null,
      meta,
    };

    const onmessage = self.onmessage as (ev: MessageEvent) => Promise<void>;
    await onmessage(new MessageEvent('message', { data: input }));

    expect(postMessageSpy).toHaveBeenCalledWith({
      meta,
      type: EWorkerErrorType.LayoutError,
      graph,
      vertices: [],
      edges: [],
      layoutErrorMessage: 'Missing vertex: 0',
    });
    expect(postMessageSpy.mock.calls[0][0]).not.toHaveProperty('layoutError');
  });

  it('reports ErrorEvent details with active meta when onerror fires mid-layout', async () => {
    const meta: TLayoutWorkerMeta = { layoutId: 7, workerId: 1, phase: EWorkerPhase.Edges };
    let resolveLayout!: (value: Awaited<ReturnType<typeof getLayout>>) => void;
    mockGetLayout.mockReturnValue(
      new Promise(resolve => {
        resolveLayout = resolve;
      })
    );

    const input: TWorkerInputMessage = {
      edges: [],
      vertices: [],
      options: null,
      meta,
    };

    const onmessage = self.onmessage as (ev: MessageEvent) => Promise<void>;
    const pending = onmessage(new MessageEvent('message', { data: input }));

    const cause = new Error('boom');
    const errorEvent = new ErrorEvent('error', {
      message: 'Uncaught Error: boom',
      filename: 'layout.worker.ts',
      lineno: 42,
      colno: 7,
      error: cause,
    });
    const onerror = self.onerror as unknown as (ev: ErrorEvent) => void;
    onerror(errorEvent);

    expect(postMessageSpy).toHaveBeenCalledWith({
      type: EWorkerErrorType.Error,
      meta,
      errorMessage: {
        colno: 7,
        error: cause,
        errorType: 'error',
        filename: 'layout.worker.ts',
        lineno: 42,
        message: 'Uncaught Error: boom',
      },
    });

    resolveLayout({ graph: { scale: 1, width: 0, height: 0 }, vertices: [], edges: [] });
    await pending;
  });

  it('reports MessageEvent data when onmessageerror fires', () => {
    const onmessageerror = (self as unknown as { onmessageerror: (ev: MessageEvent) => void }).onmessageerror;
    onmessageerror(new MessageEvent('messageerror', { data: 'cannot deserialize' }));

    expect(postMessageSpy).toHaveBeenCalledWith({
      type: EWorkerErrorType.Error,
      meta: null,
      errorMessage: { message: 'cannot deserialize' },
    });
  });
});
