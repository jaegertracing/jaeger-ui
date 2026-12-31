// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React, { type PropsWithChildren } from 'react';
import { act, renderHook } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';

import { EColorBy, EDetailLevel, type TTraceGraphOptions } from './options';
import { useSavedTraceGraphOptionsStore } from './store.options';
import { useTraceGraphOptions } from './useTraceGraphOptions';

function renderOptions(search: string, heuristics: Partial<TTraceGraphOptions> = {}) {
  return renderHook(() => ({ ...useTraceGraphOptions(heuristics), search: useLocation().search }), {
    wrapper: ({ children }: PropsWithChildren) => (
      <MemoryRouter initialEntries={[`/trace/abc${search}`]}>{children}</MemoryRouter>
    ),
  });
}

describe('useTraceGraphOptions', () => {
  beforeEach(() => {
    localStorage.clear();
    useSavedTraceGraphOptionsStore.setState({}, true);
  });

  const savedEndpoint = { detailLevel: EDetailLevel.Endpoint };
  const heuristicSpan = { detailLevel: EDetailLevel.Span };

  it.each([
    ['the default when nothing sets the option', '', {}, {}, EDetailLevel.Service],
    ['the saved value over the default', '', {}, savedEndpoint, EDetailLevel.Endpoint],
    ['the heuristic over the saved value', '', heuristicSpan, savedEndpoint, EDetailLevel.Span],
    ['the URL over the rest', '?graphDetail=service', heuristicSpan, savedEndpoint, EDetailLevel.Service],
  ])('takes %s', (_description, search, heuristics, saved, expected) => {
    useSavedTraceGraphOptionsStore.setState(saved);

    const { result } = renderOptions(search, heuristics);

    expect(result.current.options.detailLevel).toBe(expected);
  });

  it('writes a changed option to the URL, also when it is the default, and leaves the saved options alone', () => {
    useSavedTraceGraphOptionsStore.setState({ colorBy: EColorBy.Time });
    const { result } = renderOptions('');

    act(() => result.current.setOption('detailLevel', EDetailLevel.Endpoint));
    expect(result.current.search).toBe('?graphDetail=endpoint');
    expect(result.current.options.detailLevel).toBe(EDetailLevel.Endpoint);

    act(() => result.current.setOption('detailLevel', EDetailLevel.Service));
    expect(result.current.search).toBe('?graphDetail=service');
    expect(useSavedTraceGraphOptionsStore.getState()).toEqual({ colorBy: EColorBy.Time });
  });

  it.each([
    [false, 'the URL sets no option', '', {}, savedEndpoint],
    [false, 'the URL sets the saved value', '?graphDetail=endpoint', {}, savedEndpoint],
    [true, 'the URL sets another value than the saved one', '?graphDetail=service', {}, savedEndpoint],
    [true, 'the URL sets another value than the default, and none is saved', '?graphDetail=span', {}, {}],
    [false, 'the URL sets the default, and none is saved', '?graphDetail=service', {}, {}],
    [false, 'only a heuristic sets another value than the default', '', heuristicSpan, {}],
  ])('urlOverridesUserDefaults is %s when %s', (expected, _description, search, heuristics, saved) => {
    useSavedTraceGraphOptionsStore.setState(saved);

    const { result } = renderOptions(search, heuristics);

    expect(result.current.urlOverridesUserDefaults).toBe(expected);
  });

  describe('saveUrlOptions', () => {
    it('saves the options of the URL, defaults included, and not a heuristic, and keeps the other saved ones', () => {
      useSavedTraceGraphOptionsStore.setState(savedEndpoint);
      const { result } = renderOptions('?graphColor=time&graphSplitByInstance=off', heuristicSpan);

      act(() => result.current.saveUrlOptions());

      expect(useSavedTraceGraphOptionsStore.getState()).toEqual({
        detailLevel: EDetailLevel.Endpoint,
        colorBy: EColorBy.Time,
        splitByInstance: false,
      });
    });

    it('keeps an option that another tab saved after this page loaded', () => {
      const { result } = renderOptions('?graphDetail=endpoint');
      const storageKey = 'jaeger.trace-graph.options';
      localStorage.setItem(storageKey, JSON.stringify({ state: { colorBy: 'time' }, version: 1 }));

      act(() => result.current.saveUrlOptions());

      expect(JSON.parse(localStorage.getItem(storageKey)!).state).toEqual({
        colorBy: 'time',
        detailLevel: 'endpoint',
      });
    });
  });

  it('returns the same options object while no option changes', () => {
    const { result, rerender } = renderOptions('');
    const { options } = result.current;

    rerender();

    expect(result.current.options).toBe(options);
  });
});
