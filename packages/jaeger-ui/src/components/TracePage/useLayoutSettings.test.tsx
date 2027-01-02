// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React, { type ComponentProps, type PropsWithChildren } from 'react';
import { act, renderHook } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import getConfig from '../../utils/config/get-config';
import {
  normalizeLayoutPrefs,
  setDetailPanelMode,
  useDisplayedLayoutStore,
  useSavedLayoutPrefsStore,
  useTraceTimelineStore,
} from './TraceTimelineViewer/store';
import DetailState from './TraceTimelineViewer/SpanDetail/DetailState';
import { useLayoutSettings } from './useLayoutSettings';
import type { LayoutOverrides } from './url';

vi.mock('../../utils/config/get-config', () => ({
  default: vi.fn(() => ({ traceTimeline: { enableSidePanel: true } })),
}));

interface IHookProps {
  enableSidePanel: boolean;
  heuristics: Partial<LayoutOverrides>;
}

function renderLayout(
  initialEntries: ComponentProps<typeof MemoryRouter>['initialEntries'] = ['/trace/one'],
  props: IHookProps = { enableSidePanel: true, heuristics: {} }
) {
  return renderHook(
    (options: IHookProps) => {
      const location = useLocation();
      const navigate = useNavigate();
      const settings = useLayoutSettings(location, options.enableSidePanel, options.heuristics);
      return { settings, location, navigate };
    },
    {
      initialProps: props,
      wrapper: ({ children }: PropsWithChildren) => (
        <MemoryRouter initialEntries={initialEntries}>{children}</MemoryRouter>
      ),
    }
  );
}

describe('useLayoutSettings', () => {
  beforeEach(() => {
    vi.mocked(getConfig).mockReturnValue({ traceTimeline: { enableSidePanel: true } } as ReturnType<
      typeof getConfig
    >);
    useDisplayedLayoutStore.setState(useDisplayedLayoutStore.getInitialState(), true);
    useSavedLayoutPrefsStore.setState({}, true);
    useTraceTimelineStore.setState(useTraceTimelineStore.getInitialState(), true);
    localStorage.clear();
  });

  afterEach(() => vi.restoreAllMocks());

  it('applies URL overrides to the view and detail states without writing saved preferences', () => {
    useDisplayedLayoutStore.getState().setTimelineBarsVisible(true);
    useDisplayedLayoutStore.getState().applyDetailPanelModeToLayout('inline');
    useTraceTimelineStore.setState({
      detailStates: new Map([
        ['first', new DetailState()],
        ['second', new DetailState()],
      ]),
    });
    const saved = localStorage.getItem('jaeger.layout');
    const setItem = vi.spyOn(Storage.prototype, 'setItem');

    const { result } = renderLayout(['/trace/one?timeline=off&sidebar=sidepanel']);

    expect(result.current.settings.timelineBarsVisible).toEqual({
      value: false,
      source: 'url',
      isOverridden: true,
    });
    expect(result.current.settings.detailPanelMode).toEqual({
      value: 'sidepanel',
      source: 'url',
      isOverridden: true,
    });
    expect(useDisplayedLayoutStore.getState()).toMatchObject({
      timelineBarsVisible: false,
      detailPanelMode: 'sidepanel',
    });
    expect([...useTraceTimelineStore.getState().detailStates.keys()]).toEqual(['first']);
    expect(localStorage.getItem('jaeger.layout')).toBe(saved);
    expect(setItem).not.toHaveBeenCalled();
  });

  it('uses saved preferences when the URL and heuristics supply no value', () => {
    useDisplayedLayoutStore.getState().setTimelineBarsVisible(false);
    useDisplayedLayoutStore.getState().applyDetailPanelModeToLayout('sidepanel');

    const { result } = renderLayout();

    expect(result.current.settings.timelineBarsVisible).toEqual({
      value: false,
      source: 'localstorage',
      isOverridden: false,
    });
    expect(result.current.settings.detailPanelMode).toEqual({
      value: 'sidepanel',
      source: 'localstorage',
      isOverridden: false,
    });
  });

  it('uses configured defaults when no preference has been saved', () => {
    vi.mocked(getConfig).mockReturnValue({
      traceTimeline: { enableSidePanel: true, defaultDetailPanelMode: 'sidepanel' },
    } as ReturnType<typeof getConfig>);

    const { result } = renderLayout();

    expect(result.current.settings.detailPanelMode.value).toBe('sidepanel');
    expect(result.current.settings.timelineBarsVisible.value).toBe(true);
    expect(localStorage.getItem('jaeger.layout')).toBeNull();
  });

  it('resolves URL values before heuristics and heuristics before saved preferences', () => {
    const { result, rerender } = renderLayout(['/trace/one?timeline=on&sidebar=inline'], {
      enableSidePanel: true,
      heuristics: { timelineBarsVisible: false, detailPanelMode: 'sidepanel' },
    });

    expect(result.current.settings.timelineBarsVisible).toEqual({
      value: true,
      source: 'url',
      isOverridden: false,
    });
    expect(result.current.settings.detailPanelMode.source).toBe('url');

    act(() => result.current.navigate('/trace/one?timeline=invalid&sidebar=invalid'));
    expect(result.current.settings.timelineBarsVisible).toEqual({
      value: false,
      source: 'heuristic',
      isOverridden: true,
    });
    expect(result.current.settings.detailPanelMode.value).toBe('sidepanel');
    expect(result.current.settings.detailPanelMode.source).toBe('heuristic');

    rerender({ enableSidePanel: true, heuristics: {} });
    expect(result.current.settings.timelineBarsVisible.source).toBe('localstorage');
    expect(result.current.settings.timelineBarsVisible.value).toBe(true);
    expect(result.current.settings.detailPanelMode.value).toBe('inline');
  });

  it('resolves each setting independently', () => {
    const { result } = renderLayout(['/trace/one?timeline=off'], {
      enableSidePanel: true,
      heuristics: { timelineBarsVisible: true, detailPanelMode: 'sidepanel' },
    });

    expect(result.current.settings.timelineBarsVisible.source).toBe('url');
    expect(result.current.settings.timelineBarsVisible.value).toBe(false);
    expect(result.current.settings.detailPanelMode.source).toBe('heuristic');
    expect(result.current.settings.detailPanelMode.value).toBe('sidepanel');
  });

  it('ignores URL and heuristic requests for a disabled side panel', () => {
    vi.mocked(getConfig).mockReturnValue({ traceTimeline: { enableSidePanel: false } } as ReturnType<
      typeof getConfig
    >);
    const { result } = renderLayout(['/trace/one?sidebar=sidepanel'], {
      enableSidePanel: false,
      heuristics: { detailPanelMode: 'sidepanel' },
    });

    expect(result.current.settings.detailPanelMode).toEqual({
      value: 'inline',
      source: 'localstorage',
      isOverridden: false,
    });
    expect(useDisplayedLayoutStore.getState().detailPanelMode).toBe('inline');
    expect(localStorage.getItem('jaeger.layout')).toBeNull();
  });

  it('does not carry a previous trace layout into a newly mounted trace', () => {
    useDisplayedLayoutStore.getState().setTimelineBarsVisible(false, { persist: false });
    setDetailPanelMode('sidepanel', { persist: false });
    const saved = localStorage.getItem('jaeger.layout');
    const { result } = renderLayout();

    expect(result.current.settings.timelineBarsVisible.value).toBe(true);
    expect(result.current.settings.detailPanelMode.value).toBe('inline');
    expect(useDisplayedLayoutStore.getState()).toMatchObject({
      timelineBarsVisible: true,
      detailPanelMode: 'inline',
    });
    expect(localStorage.getItem('jaeger.layout')).toBe(saved);
  });

  it('restores the saved baseline when navigating to another trace without layout parameters', () => {
    const { result } = renderLayout(['/trace/one?timeline=off&sidebar=sidepanel']);

    act(() => result.current.navigate('/trace/two?uiFind=error'));

    expect(result.current.settings.timelineBarsVisible.value).toBe(true);
    expect(result.current.settings.detailPanelMode.value).toBe('inline');
    expect(useDisplayedLayoutStore.getState()).toMatchObject({
      timelineBarsVisible: true,
      detailPanelMode: 'inline',
    });
  });

  it.each(['navigate', 'remount'])(
    'restores the name width when leaving a shared side panel via %s',
    exit => {
      useDisplayedLayoutStore.getState().setSidePanelWidth(0.3);
      useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.8);
      const saved = localStorage.getItem('jaeger.layout');
      const first = renderLayout(['/trace/one?sidebar=sidepanel']);

      expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.65);

      if (exit === 'navigate') {
        act(() => first.result.current.navigate('/trace/two'));
      } else {
        first.unmount();
        renderLayout(['/trace/two']);
      }

      expect(useDisplayedLayoutStore.getState()).toMatchObject({
        detailPanelMode: 'inline',
        spanNameColumnWidth: 0.8,
        sidePanelWidth: 0.3,
      });
      expect(localStorage.getItem('jaeger.layout')).toBe(saved);
    }
  );

  it('restores the name width that a page load showed when leaving a shared side panel', () => {
    // A load resets a saved name width that leaves no room beside the saved side panel width.
    useSavedLayoutPrefsStore.setState({ spanNameColumnWidth: 0.8, sidePanelWidth: 0.3 });
    useDisplayedLayoutStore.setState(normalizeLayoutPrefs(useSavedLayoutPrefsStore.getState()));
    expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBe(0.25);
    const { result } = renderLayout(['/trace/one?sidebar=sidepanel']);

    act(() => result.current.navigate('/trace/two'));

    expect(useDisplayedLayoutStore.getState()).toMatchObject({
      detailPanelMode: 'inline',
      spanNameColumnWidth: 0.25,
    });
  });

  it('keeps a deliberate resize when leaving a shared side panel', () => {
    const { result } = renderLayout(['/trace/one?sidebar=sidepanel']);

    act(() => useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.4));
    act(() => result.current.navigate('/trace/two'));

    expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBe(0.4);
    expect(useSavedLayoutPrefsStore.getState().spanNameColumnWidth).toBe(0.4);
  });

  it('re-resolves layout during back and forward navigation', () => {
    const { result } = renderLayout(['/trace/one?timeline=off']);
    act(() => result.current.navigate('/trace/two?sidebar=sidepanel'));
    act(() => result.current.navigate(-1));
    expect(result.current.settings.timelineBarsVisible.value).toBe(false);
    expect(result.current.settings.detailPanelMode.value).toBe('inline');

    act(() => result.current.navigate(1));
    expect(result.current.settings.timelineBarsVisible.value).toBe(true);
    expect(result.current.settings.detailPanelMode.value).toBe('sidepanel');
  });

  it('writes a toggle to the URL and saves it, preserving repeated parameters, hash and state', () => {
    useDisplayedLayoutStore.getState().setTimelineBarsVisible(false);
    const state = { fromSearch: '/search?service=frontend' };
    const { result } = renderLayout([
      {
        pathname: '/trace/one',
        search: '?f=first&f=second&uiFind=error&sidebar=sidepanel',
        hash: '#span',
        state,
      },
    ]);

    act(() => result.current.settings.setTimelineBarsVisible(true));
    act(() => result.current.settings.setDetailPanelMode('inline'));

    const params = new URLSearchParams(result.current.location.search);
    expect(params.get('timeline')).toBe('on');
    expect(params.get('sidebar')).toBe('inline');
    expect(params.getAll('f')).toEqual(['first', 'second']);
    expect(params.get('uiFind')).toBe('error');
    expect(result.current.location.pathname).toBe('/trace/one');
    expect(result.current.location.hash).toBe('#span');
    expect(result.current.location.state).toEqual(state);
    expect(useDisplayedLayoutStore.getState()).toMatchObject({
      timelineBarsVisible: true,
      detailPanelMode: 'inline',
    });
    expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state).toMatchObject({
      timelineBarsVisible: true,
      detailPanelMode: 'inline',
    });
  });

  it('saves only the toggled setting and leaves a URL-displayed setting unsaved', () => {
    useSavedLayoutPrefsStore.setState({ detailPanelMode: 'sidepanel', spanNameColumnWidth: 0.3 });
    const { result } = renderLayout(['/trace/one?sidebar=inline']);

    act(() => result.current.settings.setTimelineBarsVisible(false));

    expect(useSavedLayoutPrefsStore.getState()).toEqual({
      detailPanelMode: 'sidepanel',
      spanNameColumnWidth: 0.3,
      timelineBarsVisible: false,
    });
    expect(useDisplayedLayoutStore.getState()).toMatchObject({
      timelineBarsVisible: false,
      detailPanelMode: 'inline',
    });
  });

  it.each([
    ['without a URL parameter', '/trace/one'],
    ['with a URL parameter', '/trace/one?timeline=on&sidebar=inline'],
  ])('changes the displayed layout once per toggle %s', (_, entry) => {
    const { result } = renderLayout([entry]);
    const changes: string[] = [];
    const unsubscribe = useDisplayedLayoutStore.subscribe((next, prev) => {
      if (next.timelineBarsVisible !== prev.timelineBarsVisible) {
        changes.push(`timeline:${next.timelineBarsVisible}`);
      }
      if (next.detailPanelMode !== prev.detailPanelMode) changes.push(`mode:${next.detailPanelMode}`);
    });

    act(() => result.current.settings.setTimelineBarsVisible(false));
    act(() => result.current.settings.setDetailPanelMode('sidepanel'));
    unsubscribe();

    expect(changes).toEqual(['timeline:false', 'mode:sidepanel']);
  });

  it('displays and writes a toggle back to the saved value while a URL overrides it', () => {
    useSavedLayoutPrefsStore.setState({ timelineBarsVisible: true });
    const { result } = renderLayout(['/trace/one?timeline=off']);
    expect(useDisplayedLayoutStore.getState().timelineBarsVisible).toBe(false);

    act(() => result.current.settings.setTimelineBarsVisible(true));

    expect(new URLSearchParams(result.current.location.search).get('timeline')).toBe('on');
    expect(result.current.settings.timelineBarsVisible).toEqual({
      value: true,
      source: 'url',
      isOverridden: false,
    });
    expect(useDisplayedLayoutStore.getState().timelineBarsVisible).toBe(true);
    expect(useSavedLayoutPrefsStore.getState().timelineBarsVisible).toBe(true);
  });

  it('keeps a newer default from another tab intact when applying a shared layout', async () => {
    await useSavedLayoutPrefsStore.persist.rehydrate();
    const saved = JSON.stringify({ state: { timelineBarsVisible: false, heatmapEnabled: true }, version: 1 });
    localStorage.setItem('jaeger.layout', saved);
    const save = vi.spyOn(useSavedLayoutPrefsStore, 'setState');
    renderLayout(['/trace/one?sidebar=sidepanel&timeline=on']);

    expect(useDisplayedLayoutStore.getState().detailPanelMode).toBe('sidepanel');
    expect(localStorage.getItem('jaeger.layout')).toBe(saved);
    expect(save).not.toHaveBeenCalled();
  });

  it('resolves attributeColumns across URL, heuristics, and localStorage without writing temporary overrides', () => {
    useDisplayedLayoutStore.getState().setAttributeColumns(['saved.col']);
    const saved = localStorage.getItem('jaeger.layout');

    const { result, rerender } = renderLayout(['/trace/one?columns=url.col,second.col'], {
      enableSidePanel: true,
      heuristics: { attributeColumns: ['heuristic.col'] },
    });

    expect(result.current.settings.attributeColumns).toEqual({
      value: ['url.col', 'second.col'],
      source: 'url',
      isOverridden: true,
    });
    expect(useDisplayedLayoutStore.getState().attributeColumns).toEqual(['url.col', 'second.col']);
    expect(localStorage.getItem('jaeger.layout')).toBe(saved);

    // Explicit empty ?columns= overrides saved columns to []
    act(() => result.current.navigate('/trace/one?columns='));
    expect(result.current.settings.attributeColumns).toEqual({
      value: [],
      source: 'url',
      isOverridden: true,
    });
    expect(useDisplayedLayoutStore.getState().attributeColumns).toEqual([]);

    // Removing URL param falls back to heuristic, then saved localStorage
    act(() => result.current.navigate('/trace/one'));
    expect(result.current.settings.attributeColumns).toEqual({
      value: ['heuristic.col'],
      source: 'heuristic',
      isOverridden: true,
    });

    rerender({ enableSidePanel: true, heuristics: {} });
    expect(result.current.settings.attributeColumns).toEqual({
      value: ['saved.col'],
      source: 'localstorage',
      isOverridden: false,
    });
  });

  it('ignores URL and heuristic attributeColumns when attributeColumnsEnabled is false', () => {
    vi.mocked(getConfig).mockReturnValue({
      traceTimeline: { enableSidePanel: true, attributeColumnsEnabled: false },
    } as ReturnType<typeof getConfig>);

    const { result } = renderLayout(['/trace/one?columns=http.method'], {
      enableSidePanel: true,
      heuristics: { attributeColumns: ['db.system'] },
    });

    expect(result.current.settings.attributeColumns).toEqual({
      value: [],
      source: 'localstorage',
      isOverridden: false,
    });
    expect(useDisplayedLayoutStore.getState().attributeColumns).toEqual([]);
  });

  it('writes setAttributeColumns to the URL and saves it with a single displayed store update', () => {
    const { result } = renderLayout(['/trace/one?uiFind=err']);
    const updates: string[][] = [];
    const unsubscribe = useDisplayedLayoutStore.subscribe((next, prev) => {
      if (next.attributeColumns !== prev.attributeColumns) {
        updates.push(next.attributeColumns);
      }
    });

    act(() => result.current.settings.setAttributeColumns([' http.method ', 'customer.id', 'http.method']));
    unsubscribe();

    const params = new URLSearchParams(result.current.location.search);
    expect(params.get('columns')).toBe('http.method,customer.id');
    expect(params.get('uiFind')).toBe('err');
    expect(updates).toEqual([['http.method', 'customer.id']]);
    expect(useSavedLayoutPrefsStore.getState().attributeColumns).toEqual(['http.method', 'customer.id']);
  });

  it('restores narrowed widths when leaving temporary URL attributeColumns', () => {
    useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.8);
    const saved = localStorage.getItem('jaeger.layout');
    const { result } = renderLayout(['/trace/one?columns=a,b,c']);

    // 1 - 0.3 (3 cols * 0.1) - 0.05 (timeline) = 0.65
    expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.65);

    act(() => result.current.navigate('/trace/two'));
    expect(useDisplayedLayoutStore.getState().attributeColumns).toEqual([]);
    expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.8);
    expect(localStorage.getItem('jaeger.layout')).toBe(saved);
  });

  it('restores narrowed widths when leaving temporary URL attributeColumns with nonempty saved columns', () => {
    useDisplayedLayoutStore.getState().setAttributeColumns(['a']);
    useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.8);
    const { result } = renderLayout(['/trace/one?columns=a,b,c']);

    expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.65);

    act(() => result.current.navigate('/trace/two'));
    expect(useDisplayedLayoutStore.getState().attributeColumns).toEqual(['a']);
    expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.8);
  });

  it('clamps restored widths to the destination layout if side panel was enabled during temporary columns', () => {
    useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.8);
    const { result } = renderLayout(['/trace/one?columns=a,b,c']);

    expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.65);

    // User enables side panel (saved sidePanelWidth defaults to 0.375)
    act(() => result.current.settings.setDetailPanelMode('sidepanel'));
    expect(useDisplayedLayoutStore.getState().detailPanelMode).toBe('sidepanel');

    // Removing ?columns= must clamp restored inline name width (0.8) to leave MIN_TIMELINE_COLUMN_WIDTH (0.05)
    act(() => result.current.navigate('/trace/two?sidebar=sidepanel'));
    const { spanNameColumnWidth, sidePanelWidth } = useDisplayedLayoutStore.getState();
    expect(sidePanelWidth).toBeCloseTo(0.375);
    expect(spanNameColumnWidth).toBeCloseTo(0.575);
    expect(spanNameColumnWidth + sidePanelWidth).toBeLessThanOrEqual(0.95 + 1e-9);
  });
});
