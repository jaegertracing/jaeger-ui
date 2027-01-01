// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';

import { HttpAgent } from '@ag-ui/client';
import {
  JaegerAssistantDock,
  JaegerThreadMessageBody,
  threadMessageComponents,
} from './JaegerAssistantPanel';
import { JaegerAssistantProvider, useJaegerAssistantOptional } from './JaegerAssistantContext';

const mockAppend = vi.fn();

const agUiMock = vi.hoisted(() => ({
  configured: false,
  url: 'http://localhost/ag-ui',
}));

const partsMock = vi.hoisted(() => ({
  parts: [{ type: 'text' }],
}));

const capturedAgUiOnError = vi.hoisted(() => ({ fn: /** @type {null | ((e: unknown) => void)} */ (null) }));

const capturedAgent = vi.hoisted(() => ({ instance: null }));

const runtimeMock = vi.hoisted(() => {
  const state = {
    isRunning: false,
    listener: /** @type {null | (() => void)} */ (null),
  };
  const thread = {
    getState: () => ({ isRunning: state.isRunning }),
    subscribe: listener => {
      state.listener = listener;
      return () => {
        if (state.listener === listener) state.listener = null;
      };
    },
  };
  return { state, thread, runtime: { mockRuntime: true, thread } };
});

const otelMock = vi.hoisted(() => {
  const state = {
    spans: [],
    activeContext: {},
    contextWith: vi.fn((ctx, fn) => {
      const previous = state.activeContext;
      state.activeContext = ctx;
      try {
        return fn();
      } finally {
        state.activeContext = previous;
      }
    }),
    setSpan: vi.fn((ctx, span) => ({ ctx, span })),
    startSpan: null,
  };
  state.startSpan = vi.fn(() => {
    const span = {
      end: vi.fn(),
      recordException: vi.fn(),
      setStatus: vi.fn(),
      setAttribute: vi.fn(),
    };
    state.spans.push(span);
    return span;
  });
  return state;
});

vi.mock('@opentelemetry/api', () => ({
  context: {
    active: () => otelMock.activeContext,
    with: otelMock.contextWith,
  },
  trace: {
    getTracer: () => ({ startSpan: otelMock.startSpan }),
    setSpan: otelMock.setSpan,
  },
  SpanStatusCode: { ERROR: 2 },
}));

vi.mock('./jaeger-AG-UI', () => ({
  getJaegerAGUIUrl: () => agUiMock.url,
}));

vi.mock('../../hooks/useJaegerAssistant', () => ({
  useJaegerAssistantConfigured: () => agUiMock.configured,
  useJaegerAssistantEnabled: () => agUiMock.configured,
}));

vi.mock('@assistant-ui/react-ag-ui', () => ({
  useAgUiRuntime: opts => {
    capturedAgUiOnError.fn = opts?.onError ?? null;
    capturedAgent.instance = opts?.agent ?? null;
    return runtimeMock.runtime;
  },
}));

vi.mock('@assistant-ui/react', () => {
  const React = require('react');
  return {
    AssistantRuntimeProvider: ({ children }) => <div data-testid="AssistantRuntimeProvider">{children}</div>,
    useAui: () => ({
      thread: () => ({ append: mockAppend }),
    }),
    useThreadViewportAutoScroll: () => ({ current: null }),
    ComposerPrimitive: {
      Root: ({ children }) => <div data-testid="composer-root">{children}</div>,
      Input: () => <textarea data-testid="composer-input" readOnly />,
      Send: ({ children }) => <button type="button">{children}</button>,
    },
    MessagePartPrimitive: {
      Text: ({ className, component: Comp = 'div' }) =>
        React.createElement(Comp, { 'data-testid': 'message-part-text', className }),
    },
    MessagePrimitive: {
      Root: ({ children, className }) => (
        <div data-testid="message-primitive-root" className={className}>
          {children}
        </div>
      ),
      Parts: ({ children }) => {
        if (typeof children === 'function') {
          return (
            <>
              {partsMock.parts.map((part, i) => (
                <React.Fragment key={i}>{children({ part })}</React.Fragment>
              ))}
            </>
          );
        }
        return children;
      },
    },
    ThreadPrimitive: {
      Root: ({ children }) => <div data-testid="thread-root">{children}</div>,
      Viewport: React.forwardRef(({ children }, ref) => (
        <div ref={ref} data-testid="thread-viewport">
          {children}
        </div>
      )),
      Empty: ({ children }) => <div data-testid="thread-empty">{children}</div>,
      Messages: () => null,
    },
  };
});

function OpenPanelButton() {
  const a = useJaegerAssistantOptional();
  return (
    <button type="button" onClick={() => a?.setPanelOpen(true)}>
      open panel
    </button>
  );
}

function AskBootstrapButton({ text }) {
  const a = useJaegerAssistantOptional();
  return (
    <button type="button" onClick={() => a?.requestAskJaeger(text)}>
      ask-bootstrap-{text}
    </button>
  );
}

describe('JaegerAssistantDock', () => {
  beforeEach(() => {
    agUiMock.configured = false;
    mockAppend.mockReset();
    partsMock.parts = [{ type: 'text' }, { type: 'reasoning', text: '' }];
  });

  it('returns null when assistant is not configured', () => {
    agUiMock.configured = false;
    render(
      <MemoryRouter>
        <JaegerAssistantProvider>
          <JaegerAssistantDock />
        </JaegerAssistantProvider>
      </MemoryRouter>
    );
    expect(screen.queryByRole('complementary', { name: 'Ask Jaeger assistant' })).not.toBeInTheDocument();
  });

  it('returns null when there is no JaegerAssistantProvider', () => {
    agUiMock.configured = true;
    render(
      <MemoryRouter>
        <JaegerAssistantDock />
      </MemoryRouter>
    );
    expect(screen.queryByRole('complementary', { name: 'Ask Jaeger assistant' })).not.toBeInTheDocument();
  });

  it('renders aside when configured with provider; hidden until panel open', () => {
    agUiMock.configured = true;
    const { container } = render(
      <MemoryRouter>
        <JaegerAssistantProvider>
          <JaegerAssistantDock />
          <OpenPanelButton />
        </JaegerAssistantProvider>
      </MemoryRouter>
    );
    const aside = container.querySelector('aside[aria-label="Ask Jaeger assistant"]');
    expect(aside).not.toBeNull();
    expect(aside).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByRole('heading', { name: 'Ask Jaeger', hidden: true })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'open panel' }));
    expect(aside).toHaveAttribute('aria-hidden', 'false');
  });

  it('close button sets panel closed', () => {
    agUiMock.configured = true;
    const { container } = render(
      <MemoryRouter>
        <JaegerAssistantProvider>
          <JaegerAssistantDock />
          <OpenPanelButton />
        </JaegerAssistantProvider>
      </MemoryRouter>
    );
    const aside = container.querySelector('aside[aria-label="Ask Jaeger assistant"]');
    expect(aside).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'open panel' }));
    expect(aside).toHaveAttribute('aria-hidden', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Close assistant panel' }));
    expect(aside).toHaveAttribute('aria-hidden', 'true');
  });

  it('bootstrap effect clears bootstrap and appends to thread (lines 26–28)', async () => {
    agUiMock.configured = true;
    render(
      <MemoryRouter>
        <JaegerAssistantProvider>
          <JaegerAssistantDock />
          <AskBootstrapButton text="hi" />
        </JaegerAssistantProvider>
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole('button', { name: 'ask-bootstrap-hi' }));
    await waitFor(() => expect(mockAppend).toHaveBeenCalledWith('hi'));
  });

  describe('drag-to-resize', () => {
    function renderDock() {
      agUiMock.configured = true;
      const { container } = render(
        <MemoryRouter>
          <JaegerAssistantProvider>
            <JaegerAssistantDock />
          </JaegerAssistantProvider>
        </MemoryRouter>
      );
      const aside = container.querySelector('aside[aria-label="Ask Jaeger assistant"]');
      const handle = container.querySelector('.JaegerAssistantPanel-resizeHandle');
      return { aside, handle };
    }

    it('renders a resize handle at the default width', () => {
      const { aside, handle } = renderDock();
      expect(handle).not.toBeNull();
      expect(aside.style.width).toBe('416px');
    });

    it('widens the panel when dragging the handle left', () => {
      const { aside, handle } = renderDock();
      fireEvent.mouseDown(handle, { clientX: 500 });
      fireEvent.mouseMove(document, { clientX: 400 });
      expect(aside.style.width).toBe('516px');
      fireEvent.mouseUp(document);
    });

    it('narrows the panel when dragging the handle right', () => {
      const { aside, handle } = renderDock();
      fireEvent.mouseDown(handle, { clientX: 500 });
      fireEvent.mouseMove(document, { clientX: 550 });
      expect(aside.style.width).toBe('366px');
      fireEvent.mouseUp(document);
    });

    it('clamps width to PANEL_MAX_WIDTH', () => {
      const { aside, handle } = renderDock();
      fireEvent.mouseDown(handle, { clientX: 500 });
      fireEvent.mouseMove(document, { clientX: -1000 });
      expect(aside.style.width).toBe('800px');
      fireEvent.mouseUp(document);
    });

    it('clamps width to PANEL_MIN_WIDTH', () => {
      const { aside, handle } = renderDock();
      fireEvent.mouseDown(handle, { clientX: 500 });
      fireEvent.mouseMove(document, { clientX: 1000 });
      expect(aside.style.width).toBe('320px');
      fireEvent.mouseUp(document);
    });

    it('stops resizing after mouseup', () => {
      const { aside, handle } = renderDock();
      fireEvent.mouseDown(handle, { clientX: 500 });
      fireEvent.mouseMove(document, { clientX: 400 });
      expect(aside.style.width).toBe('516px');
      fireEvent.mouseUp(document);
      fireEvent.mouseMove(document, { clientX: 100 });
      expect(aside.style.width).toBe('516px');
    });

    it('ignores non-left mouse buttons', () => {
      const { aside, handle } = renderDock();
      fireEvent.mouseDown(handle, { clientX: 500, button: 2 });
      fireEvent.mouseMove(document, { clientX: 400 });
      expect(aside.style.width).toBe('416px');
      expect(document.body.style.cursor).toBe('');
    });

    it('tears down a missed drag when a new drag starts', () => {
      const { aside, handle } = renderDock();
      // First drag never receives mouseup (released outside the window).
      fireEvent.mouseDown(handle, { clientX: 500 });
      fireEvent.mouseMove(document, { clientX: 400 });
      expect(aside.style.width).toBe('516px');
      // Second drag starts; the first drag's listeners must not stack.
      fireEvent.mouseDown(handle, { clientX: 500 });
      fireEvent.mouseMove(document, { clientX: 450 });
      expect(aside.style.width).toBe('566px');
      fireEvent.mouseUp(document);
      expect(document.body.style.cursor).toBe('');
      fireEvent.mouseMove(document, { clientX: 100 });
      expect(aside.style.width).toBe('566px');
    });

    it('stops the drag when the window loses focus', () => {
      const { aside, handle } = renderDock();
      fireEvent.mouseDown(handle, { clientX: 500 });
      fireEvent.mouseMove(document, { clientX: 400 });
      expect(aside.style.width).toBe('516px');
      fireEvent.blur(window);
      expect(document.body.style.cursor).toBe('');
      expect(document.body.style.userSelect).toBe('');
      fireEvent.mouseMove(document, { clientX: 100 });
      expect(aside.style.width).toBe('516px');
    });

    it('restores body styles when unmounted mid-drag', () => {
      agUiMock.configured = true;
      const { container, unmount } = render(
        <MemoryRouter>
          <JaegerAssistantProvider>
            <JaegerAssistantDock />
          </JaegerAssistantProvider>
        </MemoryRouter>
      );
      const handle = container.querySelector('.JaegerAssistantPanel-resizeHandle');
      fireEvent.mouseDown(handle, { clientX: 500 });
      expect(document.body.style.cursor).toBe('ew-resize');
      unmount();
      expect(document.body.style.cursor).toBe('');
      expect(document.body.style.userSelect).toBe('');
    });

    it('continues tracking the latest width across multiple moves in one drag', () => {
      const { aside, handle } = renderDock();
      fireEvent.mouseDown(handle, { clientX: 500 });
      fireEvent.mouseMove(document, { clientX: 400 });
      expect(aside.style.width).toBe('516px');
      fireEvent.mouseMove(document, { clientX: 350 });
      expect(aside.style.width).toBe('566px');
      fireEvent.mouseUp(document);
    });

    it('exposes separator role and value ARIA attributes', () => {
      const { handle } = renderDock();
      expect(handle).toHaveAttribute('role', 'separator');
      expect(handle).toHaveAttribute('aria-orientation', 'vertical');
      expect(handle).toHaveAttribute('aria-valuemin', '320');
      expect(handle).toHaveAttribute('aria-valuemax', '800');
      expect(handle).toHaveAttribute('aria-valuenow', '416');
      expect(handle).toHaveAttribute('tabindex', '0');
    });

    it('grows the panel with ArrowLeft and updates aria-valuenow', () => {
      const { aside, handle } = renderDock();
      fireEvent.keyDown(handle, { key: 'ArrowLeft' });
      expect(aside.style.width).toBe('432px');
      expect(handle).toHaveAttribute('aria-valuenow', '432');
    });

    it('shrinks the panel with ArrowRight', () => {
      const { aside, handle } = renderDock();
      fireEvent.keyDown(handle, { key: 'ArrowRight' });
      expect(aside.style.width).toBe('400px');
    });

    it('jumps to PANEL_MIN_WIDTH on Home and PANEL_MAX_WIDTH on End', () => {
      const { aside, handle } = renderDock();
      fireEvent.keyDown(handle, { key: 'Home' });
      expect(aside.style.width).toBe('320px');
      fireEvent.keyDown(handle, { key: 'End' });
      expect(aside.style.width).toBe('800px');
    });

    it('clamps keyboard resizing at the bounds', () => {
      const { aside, handle } = renderDock();
      fireEvent.keyDown(handle, { key: 'End' });
      expect(aside.style.width).toBe('800px');
      fireEvent.keyDown(handle, { key: 'ArrowLeft' });
      expect(aside.style.width).toBe('800px');
      fireEvent.keyDown(handle, { key: 'Home' });
      expect(aside.style.width).toBe('320px');
      fireEvent.keyDown(handle, { key: 'ArrowRight' });
      expect(aside.style.width).toBe('320px');
    });

    it('ignores unrelated keys', () => {
      const { aside, handle } = renderDock();
      fireEvent.keyDown(handle, { key: 'Tab' });
      expect(aside.style.width).toBe('416px');
    });
  });
});

function completedRunResponse(init, terminalEvent) {
  const { threadId, runId } = JSON.parse(init.body);
  const events = [
    { type: 'RUN_STARTED', threadId, runId },
    terminalEvent ? { threadId, runId, ...terminalEvent } : { type: 'RUN_FINISHED', threadId, runId },
  ];
  return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''), {
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

describe('JaegerAssistantRuntimeProvider', () => {
  beforeEach(() => {
    agUiMock.configured = false;
    capturedAgUiOnError.fn = null;
    runtimeMock.state.isRunning = false;
    runtimeMock.state.listener = null;
    runtimeMock.runtime.thread = runtimeMock.thread;
    capturedAgent.instance = null;
    otelMock.spans.length = 0;
    vi.clearAllMocks();
  });

  it('does not wrap with AssistantRuntimeProvider when assistant is not configured', () => {
    agUiMock.configured = false;
    render(
      <JaegerAssistantProvider>
        <JaegerAssistantDock />
      </JaegerAssistantProvider>
    );
    expect(screen.queryByTestId('AssistantRuntimeProvider')).not.toBeInTheDocument();
    expect(capturedAgent.instance).toBeNull();
  });

  it('wraps with AssistantRuntimeProvider when assistant is configured', () => {
    agUiMock.configured = true;
    render(
      <JaegerAssistantProvider>
        <JaegerAssistantDock />
      </JaegerAssistantProvider>
    );
    expect(screen.getByTestId('AssistantRuntimeProvider')).toBeInTheDocument();
    expect(
      screen.getByTestId('AssistantRuntimeProvider').querySelector('aside.JaegerAssistantPanel')
    ).not.toBeNull();
  });

  it('passes a fetch wrapper to HttpAgent that survives method-style invocation', async () => {
    // Regression: @ag-ui/client's HttpAgent stores the supplied `fetch` as
    // `this.fetch` and later invokes it as `this.fetch(...)`. Passing the bare
    // global `fetch` would then be called with `this === HttpAgent`, which throws
    // "Illegal invocation" in browsers. The runtime provider must supply a wrapper that
    // detaches the receiver.
    agUiMock.configured = true;
    render(
      <JaegerAssistantProvider>
        <JaegerAssistantDock />
      </JaegerAssistantProvider>
    );
    const agent = capturedAgent.instance;
    expect(agent).toBeInstanceOf(HttpAgent);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(undefined);
    await agent.fetch('/x', { method: 'POST' });
    expect(fetchSpy).toHaveBeenCalledWith('/x', { method: 'POST' });
    expect(fetchSpy.mock.contexts[0]).not.toBe(agent);
    fetchSpy.mockRestore();
  });

  it('makes the turn span active when the real AG-UI client fetches after initialization', async () => {
    agUiMock.configured = true;
    render(
      <JaegerAssistantProvider>
        <JaegerAssistantDock />
      </JaegerAssistantProvider>
    );

    const initialization = Promise.withResolvers();
    const parent = otelMock.activeContext;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => {
      expect(otelMock.activeContext.span).toBe(otelMock.spans[0]);
      return Promise.resolve(completedRunResponse(init));
    });
    try {
      expect(otelMock.startSpan).not.toHaveBeenCalled();
      const run = capturedAgent.instance.runAgent(
        { runId: 'run-1' },
        { onRunInitialized: () => initialization.promise }
      );
      expect(otelMock.startSpan).toHaveBeenCalledExactlyOnceWith('assistant.turn');
      expect(otelMock.activeContext).toBe(parent);
      expect(fetchSpy).not.toHaveBeenCalled();

      initialization.resolve();
      await expect(run).resolves.toEqual({ newMessages: [], result: undefined });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(otelMock.activeContext).toBe(parent);
      expect(otelMock.spans[0].end).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('records a fixed failure category, ends the span, and preserves the original rejection', async () => {
    agUiMock.configured = true;
    render(
      <JaegerAssistantProvider>
        <JaegerAssistantDock />
      </JaegerAssistantProvider>
    );

    const agent = capturedAgent.instance;
    const err = new Error('Interrupt test-id expired at 2026-12-27T10:00:00Z');
    const prepare = vi.spyOn(agent, 'prepareRunAgentInput').mockImplementation(() => {
      throw err;
    });
    try {
      await expect(agent.runAgent({ runId: 'run-1' })).rejects.toBe(err);
      expect(otelMock.spans[0].recordException).toHaveBeenCalledExactlyOnceWith({
        name: 'AssistantRunError',
      });
      expect(otelMock.spans[0].setStatus).toHaveBeenCalledExactlyOnceWith({ code: 2 });
      expect(otelMock.spans[0].end).toHaveBeenCalledTimes(1);
    } finally {
      prepare.mockRestore();
    }
  });

  it('marks a streamed RUN_ERROR as failed even though the client resolves normally', async () => {
    agUiMock.configured = true;
    render(
      <JaegerAssistantProvider>
        <JaegerAssistantDock />
      </JaegerAssistantProvider>
    );

    const errorEvent = { type: 'RUN_ERROR', message: 'private server detail', code: 'backend_failure' };
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation((_url, init) => Promise.resolve(completedRunResponse(init, errorEvent)));
    const onRunErrorEvent = vi.fn();
    try {
      await expect(capturedAgent.instance.runAgent({ runId: 'run-1' }, { onRunErrorEvent })).resolves.toEqual(
        {
          newMessages: [],
          result: undefined,
        }
      );
      expect(onRunErrorEvent).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ event: expect.objectContaining(errorEvent) })
      );
      const [span] = otelMock.spans;
      expect(span.recordException).toHaveBeenCalledExactlyOnceWith({ name: 'AssistantRunError' });
      expect(span.setStatus).toHaveBeenCalledExactlyOnceWith({ code: 2 });
      expect(span.setAttribute).not.toHaveBeenCalled();
      expect(span.end).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('marks a streamed cancelled outcome without recording an error', async () => {
    agUiMock.configured = true;
    render(
      <JaegerAssistantProvider>
        <JaegerAssistantDock />
      </JaegerAssistantProvider>
    );

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation((_url, init) =>
        Promise.resolve(completedRunResponse(init, { type: 'RUN_FINISHED', outcome: { type: 'cancelled' } }))
      );
    const onRunFinishedEvent = vi.fn();
    try {
      await capturedAgent.instance.runAgent({ runId: 'run-1' }, { onRunFinishedEvent });
      expect(onRunFinishedEvent).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ outcome: 'cancelled' })
      );
      const [span] = otelMock.spans;
      expect(span.setAttribute).toHaveBeenCalledExactlyOnceWith('assistant.turn.cancelled', true);
      expect(span.setStatus).not.toHaveBeenCalled();
      expect(span.recordException).not.toHaveBeenCalled();
      expect(span.end).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('marks a locally aborted request as cancelled', async () => {
    agUiMock.configured = true;
    render(
      <JaegerAssistantProvider>
        <JaegerAssistantDock />
      </JaegerAssistantProvider>
    );

    const started = Promise.withResolvers();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_url, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
          started.resolve();
        })
    );
    try {
      const agent = capturedAgent.instance;
      const run = agent.runAgent({ runId: 'run-1' });
      await started.promise;
      agent.abortRun();
      await run;
      const [span] = otelMock.spans;
      expect(span.setAttribute).toHaveBeenCalledExactlyOnceWith('assistant.turn.cancelled', true);
      expect(span.setStatus).not.toHaveBeenCalled();
      expect(span.end).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('marks a run as cancelled when stopped after streaming starts', async () => {
    agUiMock.configured = true;
    render(
      <JaegerAssistantProvider>
        <JaegerAssistantDock />
      </JaegerAssistantProvider>
    );

    const runStarted = Promise.withResolvers();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, { body, signal }) => {
      const { threadId, runId } = JSON.parse(body);
      const stream = new ReadableStream({
        start(controller) {
          const event = { type: 'RUN_STARTED', threadId, runId };
          controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
          signal.addEventListener('abort', () => controller.error(signal.reason), { once: true });
        },
      });
      return new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } });
    });
    try {
      const agent = capturedAgent.instance;
      const run = agent.runAgent({ runId: 'run-1' }, { onRunStartedEvent: () => runStarted.resolve() });
      await runStarted.promise;
      const [span] = otelMock.spans;
      expect(span.end).not.toHaveBeenCalled();

      agent.abortRun();
      await run;

      expect(span.setAttribute).toHaveBeenCalledExactlyOnceWith('assistant.turn.cancelled', true);
      expect(span.setStatus).not.toHaveBeenCalled();
      expect(span.recordException).not.toHaveBeenCalled();
      expect(span.end).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('records cancellation using the request signal after overlapping initialization', async () => {
    agUiMock.configured = true;
    render(
      <JaegerAssistantProvider>
        <JaegerAssistantDock />
      </JaegerAssistantProvider>
    );

    const firstInitialization = Promise.withResolvers();
    const firstRequestStarted = Promise.withResolvers();
    const firstController = new AbortController();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => {
      if (JSON.parse(init.body).runId === 'run-2') {
        return Promise.resolve(completedRunResponse(init));
      }
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true });
        firstRequestStarted.resolve(init.signal);
      });
    });
    try {
      const agent = capturedAgent.instance;
      const first = agent.runAgent(
        { runId: 'run-1', abortController: firstController },
        { onRunInitialized: () => firstInitialization.promise }
      );
      await agent.runAgent({ runId: 'run-2' });
      firstInitialization.resolve();

      const requestSignal = await firstRequestStarted.promise;
      agent.abortRun();
      await first;

      expect(requestSignal.aborted).toBe(true);
      expect(firstController.signal.aborted).toBe(false);
      const [firstSpan, secondSpan] = otelMock.spans;
      expect(firstSpan.setAttribute).toHaveBeenCalledExactlyOnceWith('assistant.turn.cancelled', true);
      expect(firstSpan.setStatus).not.toHaveBeenCalled();
      expect(firstSpan.end).toHaveBeenCalledTimes(1);
      expect(secondSpan.setAttribute).not.toHaveBeenCalled();
      expect(secondSpan.end).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('preserves each overlapping run’s fetch parent when initialization finishes out of order', async () => {
    agUiMock.configured = true;
    render(
      <JaegerAssistantProvider>
        <JaegerAssistantDock />
      </JaegerAssistantProvider>
    );

    const firstInitialization = Promise.withResolvers();
    const fetchParents = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => {
      fetchParents.push([JSON.parse(init.body).runId, otelMock.activeContext.span]);
      return Promise.resolve(completedRunResponse(init));
    });
    try {
      const agent = capturedAgent.instance;
      const first = agent.runAgent(
        { runId: 'run-1' },
        { onRunInitialized: () => firstInitialization.promise }
      );
      const second = agent.runAgent({ runId: 'run-2' });
      expect(otelMock.spans).toHaveLength(2);

      await second;
      expect(otelMock.spans[1].end).toHaveBeenCalledTimes(1);
      expect(otelMock.spans[0].end).not.toHaveBeenCalled();

      firstInitialization.resolve();
      await first;
      expect(fetchParents).toEqual([
        ['run-2', otelMock.spans[1]],
        ['run-1', otelMock.spans[0]],
      ]);
      expect(otelMock.spans[0].end).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('useAgUiRuntime onError logs AG-UI errors (lines 29–30)', () => {
    agUiMock.configured = true;
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <JaegerAssistantProvider>
        <JaegerAssistantDock />
      </JaegerAssistantProvider>
    );
    expect(capturedAgUiOnError.fn).toEqual(expect.any(Function));
    const err = new Error('ag-ui-failure');
    capturedAgUiOnError.fn(err);
    expect(spy).toHaveBeenCalledWith('[jaeger-assistant] AG-UI error', err);
    spy.mockRestore();
  });
});

describe('JaegerThreadMessageBody', () => {
  beforeEach(() => {
    partsMock.parts = [{ type: 'text' }, { type: 'reasoning', text: '' }];
  });

  it('renders text parts with MessagePartPrimitive.Text (lines 34–47)', () => {
    const { container } = render(<JaegerThreadMessageBody variant="user" />);
    const root = screen.getByTestId('message-primitive-root');
    expect(root).toHaveClass('JaegerAssistantPanel-message', 'JaegerAssistantPanel-message--user');
    expect(container.querySelectorAll('[data-testid="message-part-text"]')).toHaveLength(1);
    expect(screen.getByTestId('message-part-text')).toHaveClass('JaegerAssistantPanel-messageText');
  });

  it('renders assistant variant classes', () => {
    render(<JaegerThreadMessageBody variant="assistant" />);
    expect(screen.getByTestId('message-primitive-root')).toHaveClass(
      'JaegerAssistantPanel-message--assistant'
    );
  });

  it('renders assistant text as markdown instead of MessagePartPrimitive.Text', () => {
    partsMock.parts = [{ type: 'text', text: 'Hello **world**' }];
    const { container } = render(<JaegerThreadMessageBody variant="assistant" />);
    expect(container.querySelector('[data-testid="message-part-text"]')).not.toBeInTheDocument();
    const markdownRoot = container.querySelector('.JaegerAssistantPanel-md');
    expect(markdownRoot).toHaveClass('JaegerAssistantPanel-messageText');
    expect(markdownRoot.querySelector('strong')).toHaveTextContent('world');
  });

  it('still uses MessagePartPrimitive.Text for user variant even when text is present', () => {
    partsMock.parts = [{ type: 'text', text: 'Hello **world**' }];
    const { container } = render(<JaegerThreadMessageBody variant="user" />);
    expect(container.querySelector('[data-testid="message-part-text"]')).toBeInTheDocument();
    expect(container.querySelector('.JaegerAssistantPanel-md')).not.toBeInTheDocument();
  });

  it('routes the first streaming snapshot (empty text) through the markdown path, not MessagePartPrimitive.Text', () => {
    // @assistant-ui/react-ag-ui emits the initial snapshot as { type: 'text', text: '' }
    // before any delta arrives. If this fell through to MessagePartPrimitive.Text (the
    // library's smoothing-aware primitive) for the empty snapshot and switched to
    // AssistantMarkdownText once a delta lands, the message would swap renderers
    // mid-stream. markdown-to-jsx correctly renders nothing for empty input, so the
    // only observable assertion is that the plain-text path was never used.
    partsMock.parts = [{ type: 'text', text: '' }];
    const { container } = render(<JaegerThreadMessageBody variant="assistant" />);
    expect(container.querySelector('[data-testid="message-part-text"]')).not.toBeInTheDocument();
  });

  it('renders snake_case identifiers and inline code literally', () => {
    partsMock.parts = [{ type: 'text', text: 'WHERE customer_id=392 and `customer_id` is the key' }];
    const { container } = render(<JaegerThreadMessageBody variant="assistant" />);
    expect(container.textContent).toContain('customer_id');
    expect(container.textContent).not.toContain('customerid');
    expect(container.querySelector('code')).toHaveTextContent('customer_id');
  });

  it('keeps unpaired asterisks in assistant text', () => {
    partsMock.parts = [{ type: 'text', text: 'SELECT * FROM customer WHERE customer_id=392' }];
    const { container } = render(<JaegerThreadMessageBody variant="assistant" />);
    expect(container.textContent).toContain('SELECT * FROM customer WHERE customer_id=392');
  });

  it('routes an assistant text part with no text field at all through the markdown path', () => {
    partsMock.parts = [{ type: 'text' }];
    const { container } = render(<JaegerThreadMessageBody variant="assistant" />);
    expect(container.querySelector('[data-testid="message-part-text"]')).not.toBeInTheDocument();
  });
});

describe('threadMessageComponents', () => {
  it('UserMessage wraps user variant (line 56)', () => {
    const { UserMessage } = threadMessageComponents;
    const { container } = render(<UserMessage />);
    expect(container.querySelector('.JaegerAssistantPanel-row--user')).toBeInTheDocument();
    expect(screen.getByTestId('message-primitive-root')).toHaveClass('JaegerAssistantPanel-message--user');
  });

  it('AssistantMessage wraps assistant variant (line 63)', () => {
    const { AssistantMessage } = threadMessageComponents;
    const { container } = render(<AssistantMessage />);
    expect(container.querySelector('.JaegerAssistantPanel-row--assistant')).toBeInTheDocument();
    expect(screen.getByTestId('message-primitive-root')).toHaveClass(
      'JaegerAssistantPanel-message--assistant'
    );
  });
});

describe('tool-call part rendering', () => {
  beforeEach(() => {
    partsMock.parts = [{ type: 'text' }];
  });

  it('renders a running indicator when status is running', () => {
    partsMock.parts = [
      { type: 'tool-call', toolName: 'read_skill', status: { type: 'running' }, result: undefined },
    ];
    render(<JaegerThreadMessageBody variant="assistant" />);
    expect(screen.getByText('Calling read_skill…')).toBeInTheDocument();
  });

  it('renders a running indicator when status is requires-action', () => {
    partsMock.parts = [
      { type: 'tool-call', toolName: 'read_skill', status: { type: 'requires-action' }, result: undefined },
    ];
    render(<JaegerThreadMessageBody variant="assistant" />);
    expect(screen.getByText('Calling read_skill…')).toBeInTheDocument();
  });

  it('renders completed state when status is complete even if result is undefined', () => {
    partsMock.parts = [
      { type: 'tool-call', toolName: 'find_traces', status: { type: 'complete' }, result: undefined },
    ];
    render(<JaegerThreadMessageBody variant="assistant" />);
    expect(screen.getByText('Called find_traces')).toBeInTheDocument();
    expect(screen.queryByText('Calling find_traces…')).not.toBeInTheDocument();
    expect(screen.queryByText('Output')).not.toBeInTheDocument();
  });

  it('renders a collapsible details element when tool-call part has a result', () => {
    partsMock.parts = [
      { type: 'tool-call', toolName: 'find_traces', status: { type: 'complete' }, result: 'found 3 traces' },
    ];
    render(<JaegerThreadMessageBody variant="assistant" />);
    expect(screen.getByText('Called find_traces')).toBeInTheDocument();
    expect(screen.getByText('found 3 traces')).toBeInTheDocument();
    expect(screen.queryByText('Calling find_traces…')).not.toBeInTheDocument();
    const details = document.querySelector('details.JaegerAssistantPanel-toolCall');
    expect(details).toBeInTheDocument();
    expect(details.open).toBe(false);
  });

  it('shows Input and Output labels when argsText is present', () => {
    partsMock.parts = [
      {
        type: 'tool-call',
        toolName: 'get_services',
        argsText: '{}',
        status: { type: 'complete' },
        result: '{"services":["jaeger"]}',
      },
    ];
    const { container } = render(<JaegerThreadMessageBody variant="assistant" />);
    expect(screen.getByText('Input')).toBeInTheDocument();
    expect(screen.getByText('Output')).toBeInTheDocument();
    expect(screen.getByText('{}')).toBeInTheDocument();
    expect(container.querySelector('.json-markup')).toBeInTheDocument();
  });

  it('omits Input section when argsText is empty', () => {
    partsMock.parts = [
      {
        type: 'tool-call',
        toolName: 'get_services',
        argsText: '',
        status: { type: 'complete' },
        result: 'ok',
      },
    ];
    render(<JaegerThreadMessageBody variant="assistant" />);
    expect(screen.queryByText('Input')).not.toBeInTheDocument();
    expect(screen.getByText('Output')).toBeInTheDocument();
  });

  it('renders JSON results with JsonView for object values', () => {
    partsMock.parts = [
      {
        type: 'tool-call',
        toolName: 'get_services',
        status: { type: 'complete' },
        result: { services: ['jaeger'] },
      },
    ];
    const { container } = render(<JaegerThreadMessageBody variant="assistant" />);
    expect(container.querySelector('.json-markup')).toBeInTheDocument();
  });

  it('renders JSON results with JsonView for JSON string values', () => {
    partsMock.parts = [
      {
        type: 'tool-call',
        toolName: 'get_services',
        status: { type: 'complete' },
        result: '{"services":["jaeger"]}',
      },
    ];
    const { container } = render(<JaegerThreadMessageBody variant="assistant" />);
    expect(container.querySelector('.json-markup')).toBeInTheDocument();
  });

  it('renders non-string non-object result via formatToolResult', () => {
    partsMock.parts = [
      { type: 'tool-call', toolName: 'count_tool', status: { type: 'complete' }, result: 42 },
    ];
    render(<JaegerThreadMessageBody variant="assistant" />);
    expect(screen.getByText('42')).toBeInTheDocument();
  });

  it('renders plain text result in pre when not JSON', () => {
    partsMock.parts = [
      { type: 'tool-call', toolName: 'bad_tool', status: { type: 'complete' }, result: 'plain text output' },
    ];
    render(<JaegerThreadMessageBody variant="assistant" />);
    expect(screen.getByText('plain text output')).toBeInTheDocument();
  });

  it('renders Failed label with error border when isError is true', () => {
    partsMock.parts = [
      {
        type: 'tool-call',
        toolName: 'bad_tool',
        status: { type: 'complete' },
        isError: true,
        result: 'error msg',
      },
    ];
    render(<JaegerThreadMessageBody variant="assistant" />);
    expect(screen.getByText('Failed bad_tool')).toBeInTheDocument();
    const details = document.querySelector('.JaegerAssistantPanel-toolCall--error');
    expect(details).toBeInTheDocument();
  });

  it('renders Failed label when status is incomplete', () => {
    partsMock.parts = [
      { type: 'tool-call', toolName: 'bad_tool', status: { type: 'incomplete' }, result: undefined },
    ];
    render(<JaegerThreadMessageBody variant="assistant" />);
    expect(screen.getByText('Failed bad_tool')).toBeInTheDocument();
  });

  it('renders text parts correctly alongside tool-call parts', () => {
    partsMock.parts = [
      { type: 'text', text: 'Here is what I found:' },
      { type: 'tool-call', toolName: 'read_skill', status: { type: 'complete' }, result: 'done' },
    ];
    const { container } = render(<JaegerThreadMessageBody variant="assistant" />);
    // Assistant text renders via the markdown path (AssistantMarkdownText),
    // not MessagePartPrimitive.Text -- see JaegerThreadMessageBody tests above.
    expect(container.querySelectorAll('[data-testid="message-part-text"]')).toHaveLength(0);
    expect(container.querySelector('.JaegerAssistantPanel-md')).toHaveTextContent('Here is what I found:');
    expect(screen.getByText('Called read_skill')).toBeInTheDocument();
    expect(screen.getByText('done')).toBeInTheDocument();
  });
});
