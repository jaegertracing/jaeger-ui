// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';

import { useTraceTimelineStore } from './store';
import useFocusSpan from './useFocusSpan';
import { specToTrace } from '../../../model/test/materializer-otlp';
import { IOtelTrace } from '../../../types/otel';

const traceSpec = {
  traceID: 'abcdef0123456789abcdef0123456789',
  serviceName: 'frontend',
  spans: [{ spanID: '1111111111111111', name: 'GET /orders', startTime: 0, duration: 100 }],
};

describe('useFocusSpan', () => {
  const focusUiFindMatches = vi.fn();
  let trace: IOtelTrace;

  // Renders the hook in a router, beside the location that the hook changes and a way to change
  // the location from outside the hook.
  const renderFocusSpan = () =>
    renderHook(
      (props: { trace: IOtelTrace }) => ({
        focusSpan: useFocusSpan(props.trace),
        location: useLocation(),
        navigate: useNavigate(),
      }),
      {
        initialProps: { trace },
        wrapper: ({ children }) => (
          <MemoryRouter initialEntries={['/trace/abc?view=timeline']}>{children}</MemoryRouter>
        ),
      }
    );

  beforeEach(() => {
    trace = specToTrace(traceSpec);
    focusUiFindMatches.mockReset();
    useTraceTimelineStore.setState({ focusUiFindMatches });
  });

  afterEach(() => {
    useTraceTimelineStore.setState(useTraceTimelineStore.getInitialState(), true);
  });

  it('puts the span ID in the search of the URL and focuses the span in the timeline', () => {
    const { result } = renderFocusSpan();

    act(() => result.current.focusSpan('1111111111111111'));

    expect(result.current.location.pathname).toBe('/trace/abc');
    expect(result.current.location.search).toBe('?uiFind=1111111111111111&view=timeline');
    expect(focusUiFindMatches).toHaveBeenCalledTimes(1);
    expect(focusUiFindMatches).toHaveBeenCalledWith(trace, '1111111111111111', false);
  });

  it('returns the same function after the location and the trace change, and uses the new ones', () => {
    const { result, rerender } = renderFocusSpan();
    const firstFocusSpan = result.current.focusSpan;
    const reloadedTrace = specToTrace(traceSpec);

    act(() => result.current.navigate('/trace/abc?view=graph'));
    rerender({ trace: reloadedTrace });
    expect(result.current.focusSpan).toBe(firstFocusSpan);

    act(() => firstFocusSpan('1111111111111111'));
    expect(result.current.location.search).toBe('?uiFind=1111111111111111&view=graph');
    expect(focusUiFindMatches).toHaveBeenCalledWith(reloadedTrace, '1111111111111111', false);
  });
});
