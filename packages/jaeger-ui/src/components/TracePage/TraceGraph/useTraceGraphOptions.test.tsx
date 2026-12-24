// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React, { type PropsWithChildren } from 'react';
import { act, renderHook } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';

import { EColorBy, EDetailLevel, EGraphDirection, EGraphSpacing, type TTraceGraphOptions } from './options';
import { useSavedTraceGraphOptionsStore } from './store.options';
import { useTraceGraphOptions } from './useTraceGraphOptions';

function renderOptions(search = '', heuristics: Partial<TTraceGraphOptions> = {}) {
  return renderHook(
    () => {
      const location = useLocation();
      return { ...useTraceGraphOptions(heuristics), location };
    },
    {
      wrapper: ({ children }: PropsWithChildren) => (
        <MemoryRouter
          initialEntries={[{ pathname: '/trace/abc', search, hash: '#span', state: { from: 'x' } }]}
        >
          {children}
        </MemoryRouter>
      ),
    }
  );
}

describe('useTraceGraphOptions', () => {
  beforeEach(() => {
    localStorage.clear();
    useSavedTraceGraphOptionsStore.setState({}, true);
  });

  it('has the defaults when nothing sets an option', () => {
    const { result } = renderOptions();

    expect(result.current.options).toEqual({
      detailLevel: EDetailLevel.Service,
      splitByInstance: false,
      colorBy: EColorBy.Service,
      spacing: EGraphSpacing.Compact,
      showCallOrder: false,
      combineRepeatedNodes: false,
      direction: EGraphDirection.Auto,
    });
  });

  it('takes a saved option over the default', () => {
    useSavedTraceGraphOptionsStore.setState({ detailLevel: EDetailLevel.Endpoint, splitByInstance: true });

    const { result } = renderOptions();

    expect(result.current.options).toEqual({
      detailLevel: EDetailLevel.Endpoint,
      splitByInstance: true,
      colorBy: EColorBy.Service,
      spacing: EGraphSpacing.Compact,
      showCallOrder: false,
      combineRepeatedNodes: false,
      direction: EGraphDirection.Auto,
    });
  });

  it('takes the heuristic over a saved option', () => {
    useSavedTraceGraphOptionsStore.setState({ detailLevel: EDetailLevel.Endpoint });

    const { result } = renderOptions('', { detailLevel: EDetailLevel.Span });

    expect(result.current.options.detailLevel).toBe(EDetailLevel.Span);
  });

  it('takes the URL over the heuristic and over a saved option', () => {
    useSavedTraceGraphOptionsStore.setState({
      detailLevel: EDetailLevel.Endpoint,
      splitByInstance: true,
      colorBy: EColorBy.Time,
      spacing: EGraphSpacing.Comfortable,
    });

    const { result } = renderOptions(
      '?graphDetail=service&graphSplitByInstance=off&graphColor=selftime&graphSpacing=compact',
      { detailLevel: EDetailLevel.Span }
    );

    expect(result.current.options).toEqual({
      detailLevel: EDetailLevel.Service,
      splitByInstance: false,
      colorBy: EColorBy.SelfTime,
      spacing: EGraphSpacing.Compact,
      showCallOrder: false,
      combineRepeatedNodes: false,
      direction: EGraphDirection.Auto,
    });
  });

  it('falls back from a URL value that is not known', () => {
    const { result } = renderOptions('?graphDetail=operation', { detailLevel: EDetailLevel.Span });

    expect(result.current.options.detailLevel).toBe(EDetailLevel.Span);
  });

  it('falls back to the saved spacing, and then to Compact, from a URL spacing that is not known', () => {
    expect(renderOptions('?graphSpacing=dense').result.current.options.spacing).toBe(EGraphSpacing.Compact);

    useSavedTraceGraphOptionsStore.setState({ spacing: EGraphSpacing.Comfortable });

    expect(renderOptions('?graphSpacing=dense').result.current.options.spacing).toBe(
      EGraphSpacing.Comfortable
    );
  });

  it('does not save an option that only the URL sets', () => {
    renderOptions('?graphColor=time');

    expect(useSavedTraceGraphOptionsStore.getState()).toEqual({});
  });

  it('writes a changed option to the URL, keeps the rest of the URL, and leaves the saved options as they were', () => {
    useSavedTraceGraphOptionsStore.setState({ splitByInstance: true });
    const { result } = renderOptions('?uiFind=cart&graphColor=time');

    act(() => result.current.setOption('detailLevel', EDetailLevel.Endpoint));

    expect(result.current.options.detailLevel).toBe(EDetailLevel.Endpoint);
    expect(result.current.location).toMatchObject({
      pathname: '/trace/abc',
      search: '?uiFind=cart&graphColor=time&graphDetail=endpoint',
      hash: '#span',
      state: { from: 'x' },
    });
    expect(useSavedTraceGraphOptionsStore.getState()).toEqual({ splitByInstance: true });
  });

  it('writes a changed option to the URL also when the new value is the default', () => {
    const { result } = renderOptions();

    act(() => result.current.setOption('colorBy', EColorBy.Service));
    act(() => result.current.setOption('splitByInstance', false));

    expect(result.current.location.search).toBe('?graphColor=service&graphSplitByInstance=off');
    expect(useSavedTraceGraphOptionsStore.getState()).toEqual({});
  });

  describe('urlOverridesSavedOptions', () => {
    it.each([
      { name: 'the URL sets no option', search: '', saved: {}, expected: false },
      {
        name: 'the URL sets the default and no value is saved',
        search: '?graphColor=service',
        saved: {},
        expected: false,
      },
      {
        name: 'the URL sets the saved value',
        search: '?graphColor=time',
        saved: { colorBy: EColorBy.Time },
        expected: false,
      },
      {
        name: 'the URL sets another value than the default and no value is saved',
        search: '?graphColor=time',
        saved: {},
        expected: true,
      },
      {
        name: 'the URL sets another value than the saved one',
        search: '?graphColor=service',
        saved: { colorBy: EColorBy.Time },
        expected: true,
      },
      {
        name: 'one of the options that the URL sets has another value than the saved one',
        search: '?graphColor=time&graphDetail=endpoint',
        saved: { colorBy: EColorBy.Time },
        expected: true,
      },
    ])('is $expected when $name', ({ search, saved, expected }) => {
      useSavedTraceGraphOptionsStore.setState(saved);

      const { result } = renderOptions(search);

      expect(result.current.urlOverridesSavedOptions).toBe(expected);
    });

    it('is false when only a heuristic sets another value than the saved one', () => {
      const { result } = renderOptions('', { detailLevel: EDetailLevel.Span });

      expect(result.current.options.detailLevel).toBe(EDetailLevel.Span);
      expect(result.current.urlOverridesSavedOptions).toBe(false);
    });
  });

  describe('saveUrlOptions', () => {
    it('saves the options that the URL sets and keeps the other saved options and the URL', () => {
      useSavedTraceGraphOptionsStore.setState({ splitByInstance: true });
      const { result } = renderOptions('?uiFind=cart&graphColor=time&graphDetail=endpoint');

      act(() => result.current.saveUrlOptions());

      expect(useSavedTraceGraphOptionsStore.getState()).toEqual({
        splitByInstance: true,
        colorBy: EColorBy.Time,
        detailLevel: EDetailLevel.Endpoint,
      });
      expect(result.current.location.search).toBe('?uiFind=cart&graphColor=time&graphDetail=endpoint');
      expect(result.current.urlOverridesSavedOptions).toBe(false);
    });

    it('does not save the value that a heuristic sets', () => {
      const { result } = renderOptions('?graphColor=time', { detailLevel: EDetailLevel.Span });
      expect(result.current.options.detailLevel).toBe(EDetailLevel.Span);

      act(() => result.current.saveUrlOptions());

      expect(useSavedTraceGraphOptionsStore.getState()).toEqual({ colorBy: EColorBy.Time });
    });

    it('saves an option that the URL sets to its default while no value is saved', () => {
      const { result } = renderOptions('?graphColor=time&graphDetail=service');

      act(() => result.current.saveUrlOptions());

      expect(useSavedTraceGraphOptionsStore.getState()).toEqual({
        colorBy: EColorBy.Time,
        detailLevel: EDetailLevel.Service,
      });
    });

    it('gives the saved values to a page whose URL sets no option', () => {
      const { result, unmount } = renderOptions('?graphColor=time');
      act(() => result.current.setOption('detailLevel', EDetailLevel.Endpoint));
      act(() => result.current.saveUrlOptions());
      unmount();

      const { result: nextPage } = renderOptions();

      expect(nextPage.current.options).toEqual({
        detailLevel: EDetailLevel.Endpoint,
        splitByInstance: false,
        colorBy: EColorBy.Time,
        showCallOrder: false,
        spacing: EGraphSpacing.Compact,
        combineRepeatedNodes: false,
        direction: EGraphDirection.Auto,
      });
      expect(nextPage.current.urlOverridesSavedOptions).toBe(false);
    });
  });

  it('lets a change in the URL win over the heuristic', () => {
    const { result } = renderOptions('', { detailLevel: EDetailLevel.Span });

    act(() => result.current.setOption('detailLevel', EDetailLevel.Service));

    expect(result.current.options.detailLevel).toBe(EDetailLevel.Service);
  });

  it('returns the same options object while no option changes', () => {
    const { result, rerender } = renderOptions();
    const { options } = result.current;

    rerender();

    expect(result.current.options).toBe(options);
  });

  describe('the call order option', () => {
    it('takes the saved value over the default, which is off', () => {
      useSavedTraceGraphOptionsStore.setState({ showCallOrder: true });

      const { result } = renderOptions();

      expect(result.current.options.showCallOrder).toBe(true);
    });

    it('takes the URL over the saved value', () => {
      useSavedTraceGraphOptionsStore.setState({ showCallOrder: true });

      const { result } = renderOptions('?graphCallOrder=off');

      expect(result.current.options.showCallOrder).toBe(false);
    });

    it('writes a change to the URL, and saves it only when the options of the URL are saved', () => {
      const { result } = renderOptions('?uiFind=cart');

      act(() => result.current.setOption('showCallOrder', true));

      expect(result.current.options.showCallOrder).toBe(true);
      expect(result.current.location.search).toBe('?uiFind=cart&graphCallOrder=on');
      expect(useSavedTraceGraphOptionsStore.getState()).toEqual({});
      expect(result.current.urlOverridesSavedOptions).toBe(true);

      act(() => result.current.saveUrlOptions());

      expect(useSavedTraceGraphOptionsStore.getState()).toEqual({ showCallOrder: true });
    });
  });
});
