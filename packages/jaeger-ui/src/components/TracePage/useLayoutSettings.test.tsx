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

  it('keeps the name width that the side panel narrowed when the user switches back to inline', () => {
    useDisplayedLayoutStore.getState().setSidePanelWidth(0.3);
    useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.7);
    const { result } = renderLayout();

    act(() => result.current.settings.setDetailPanelMode('sidepanel'));
    expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.65);
    act(() => result.current.settings.setDetailPanelMode('inline'));

    expect(useDisplayedLayoutStore.getState().detailPanelMode).toBe('inline');
    expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.65);
  });

  it('restores the inline name width when the user closes a shared side panel', () => {
    useDisplayedLayoutStore.getState().setSidePanelWidth(0.3);
    useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.69);
    const { result } = renderLayout(['/trace/one?sidebar=sidepanel']);

    act(() => result.current.settings.setDetailPanelMode('inline'));

    expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBe(0.69);
  });

  it('keeps a resized side panel and the inline name width when leaving a shared side panel', () => {
    useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.8);
    const { result } = renderLayout(['/trace/one?sidebar=sidepanel']);

    act(() => useDisplayedLayoutStore.getState().setSidePanelWidth(0.3));
    act(() => result.current.navigate('/trace/two'));

    expect(useDisplayedLayoutStore.getState()).toMatchObject({
      detailPanelMode: 'inline',
      spanNameColumnWidth: 0.8,
      sidePanelWidth: 0.3,
    });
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

  describe('when another tab saves preferences', () => {
    const KEY = 'jaeger.layout';

    // Writes the preferences as another tab would, and lets this tab know unless it is stale.
    function saveInAnotherTab(prefs: Record<string, unknown>, notify = true) {
      const stored = JSON.parse(localStorage.getItem(KEY) ?? '{"state":{}}').state;
      localStorage.setItem(KEY, JSON.stringify({ state: { ...stored, ...prefs }, version: 1 }));
      if (notify) act(() => void window.dispatchEvent(new StorageEvent('storage', { key: KEY })));
    }
    const readSaved = () => JSON.parse(localStorage.getItem(KEY)!).state;

    it('keeps the bars hidden by the URL when a column width is refreshed', () => {
      useDisplayedLayoutStore.getState().setTimelineBarsVisible(true);
      const { result } = renderLayout(['/trace/one?timeline=off']);

      saveInAnotherTab({ spanNameColumnWidth: 0.4 });

      expect(result.current.location.search).toBe('?timeline=off');
      expect(result.current.settings.timelineBarsVisible.value).toBe(false);
      expect(useDisplayedLayoutStore.getState()).toMatchObject({
        timelineBarsVisible: false,
        spanNameColumnWidth: 0.4,
      });
    });

    it('never displays a changed saved choice in place of the choice in the URL', () => {
      renderLayout(['/trace/one?timeline=on&sidebar=inline']);
      const displayed: unknown[] = [];
      const unsubscribe = useDisplayedLayoutStore.subscribe(state => {
        displayed.push([state.timelineBarsVisible, state.detailPanelMode]);
      });

      saveInAnotherTab({ timelineBarsVisible: false, detailPanelMode: 'sidepanel' });
      unsubscribe();

      expect(displayed).toEqual([]);
      expect(useSavedLayoutPrefsStore.getState()).toMatchObject({
        timelineBarsVisible: false,
        detailPanelMode: 'sidepanel',
      });
    });

    it('applies the changed choices when the URL has none', () => {
      const { result } = renderLayout();

      saveInAnotherTab({ timelineBarsVisible: false, detailPanelMode: 'sidepanel' });

      expect(result.current.settings.timelineBarsVisible.value).toBe(false);
      expect(useDisplayedLayoutStore.getState()).toMatchObject({
        timelineBarsVisible: false,
        detailPanelMode: 'sidepanel',
      });
    });

    it('applies a missed change when the window gets the focus', () => {
      renderLayout();
      saveInAnotherTab({ timelineBarsVisible: false, collapseGapsEnabled: true }, false);

      act(() => void window.dispatchEvent(new Event('focus')));

      expect(useDisplayedLayoutStore.getState()).toMatchObject({
        timelineBarsVisible: false,
        collapseGapsEnabled: true,
      });
    });

    it.each([
      ['name width', () => useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.3)],
      ['side panel width', () => useDisplayedLayoutStore.getState().setSidePanelWidth(0.3)],
      ['Collapse Empty Gaps', () => useDisplayedLayoutStore.getState().toggleCollapseGaps()],
    ])('keeps a choice of another tab when a stale tab saves the %s', (_, save) => {
      renderLayout();
      saveInAnotherTab({ timelineBarsVisible: false, detailPanelMode: 'sidepanel' }, false);

      act(save);

      expect(readSaved()).toMatchObject({ timelineBarsVisible: false, detailPanelMode: 'sidepanel' });
      expect(Object.keys(readSaved())).toHaveLength(3);
    });

    it('keeps the choices of another tab when a stale tab toggles a setting', () => {
      const { result } = renderLayout();
      saveInAnotherTab({ spanNameColumnWidth: 0.4, collapseGapsEnabled: true }, false);

      act(() => result.current.settings.setTimelineBarsVisible(false));
      saveInAnotherTab({ sidePanelWidth: 0.3 }, false);
      act(() => result.current.settings.setDetailPanelMode('sidepanel'));

      expect(readSaved()).toEqual({
        spanNameColumnWidth: 0.4,
        sidePanelWidth: 0.3,
        collapseGapsEnabled: true,
        timelineBarsVisible: false,
        detailPanelMode: 'sidepanel',
      });
    });

    it('shows a width of another tab in full after leaving a shared side panel', () => {
      useDisplayedLayoutStore.getState().setSidePanelWidth(0.2);
      const { result } = renderLayout(['/trace/one?sidebar=sidepanel']);
      saveInAnotherTab({ spanNameColumnWidth: 0.78 });
      const shared = useDisplayedLayoutStore.getState();
      expect(shared).toMatchObject({ detailPanelMode: 'sidepanel', sidePanelWidth: 0.2 });
      expect(shared.spanNameColumnWidth).toBeCloseTo(0.75);

      act(() => result.current.navigate('/trace/two'));

      expect(useDisplayedLayoutStore.getState()).toMatchObject({
        detailPanelMode: 'inline',
        spanNameColumnWidth: 0.78,
        sidePanelWidth: 0.2,
      });
    });

    it('keeps the name width that the side panel narrowed when another tab resizes the panel', () => {
      useDisplayedLayoutStore.getState().setSidePanelWidth(0.27);
      useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.7);
      const { result } = renderLayout();
      act(() => result.current.settings.setDetailPanelMode('sidepanel'));
      act(() => result.current.settings.setDetailPanelMode('inline'));

      saveInAnotherTab({ sidePanelWidth: 0.2 });

      expect(useDisplayedLayoutStore.getState().sidePanelWidth).toBe(0.2);
      expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.68);
    });

    it('keeps the name width that the side panel narrowed when another tab switches the panel on and off', () => {
      useDisplayedLayoutStore.getState().setSidePanelWidth(0.3);
      useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.7);
      renderLayout();

      saveInAnotherTab({ detailPanelMode: 'sidepanel' });
      saveInAnotherTab({ detailPanelMode: 'inline' });

      const { detailPanelMode, spanNameColumnWidth, inlineWidths } = useDisplayedLayoutStore.getState();
      expect(detailPanelMode).toBe('inline');
      expect(spanNameColumnWidth).toBeCloseTo(0.65);
      expect(inlineWidths.spanNameColumnWidth).toBe(spanNameColumnWidth);
    });

    it('keeps the inline name width when another tab resizes the panel during a shared side panel', () => {
      useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.8);
      const { result } = renderLayout(['/trace/one?sidebar=sidepanel']);

      saveInAnotherTab({ sidePanelWidth: 0.3 });
      act(() => result.current.navigate('/trace/two'));

      expect(useDisplayedLayoutStore.getState()).toMatchObject({
        detailPanelMode: 'inline',
        spanNameColumnWidth: 0.8,
        sidePanelWidth: 0.3,
      });
    });

    it('fits the widths to the panel mode that is saved with them', () => {
      setDetailPanelMode('sidepanel');
      renderLayout();

      saveInAnotherTab({ detailPanelMode: 'inline', spanNameColumnWidth: 0.78, sidePanelWidth: 0.2 });

      expect(useDisplayedLayoutStore.getState()).toMatchObject({
        detailPanelMode: 'inline',
        spanNameColumnWidth: 0.78,
        sidePanelWidth: 0.2,
      });
    });

    it('fits the widths to the panel mode in the URL', () => {
      renderLayout(['/trace/one?sidebar=inline']);

      saveInAnotherTab({ detailPanelMode: 'sidepanel', spanNameColumnWidth: 0.78, sidePanelWidth: 0.2 });

      expect(useDisplayedLayoutStore.getState()).toMatchObject({
        detailPanelMode: 'inline',
        spanNameColumnWidth: 0.78,
        sidePanelWidth: 0.2,
      });
    });

    it.each([
      ['name', { sidePanelWidth: 0.6 }, () => useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.6)],
      [
        'side panel',
        { spanNameColumnWidth: 0.6 },
        () => useDisplayedLayoutStore.getState().setSidePanelWidth(0.6),
      ],
    ])('leaves room for the timeline when a stale tab drags the %s width', (_, other, drag) => {
      setDetailPanelMode('sidepanel');
      useDisplayedLayoutStore.getState().setSidePanelWidth(0.2);
      renderLayout();
      saveInAnotherTab(other, false);

      act(drag);

      const { spanNameColumnWidth, sidePanelWidth } = useDisplayedLayoutStore.getState();
      expect(spanNameColumnWidth + sidePanelWidth).toBeLessThanOrEqual(0.95 + 1e-9);
      expect(readSaved()).toMatchObject({ spanNameColumnWidth, sidePanelWidth });
    });

    it.each([
      [
        'shows the bars',
        { timelineBarsVisible: false, detailPanelMode: 'sidepanel' },
        { timelineBarsVisible: true },
      ],
      ['opens the side panel', { detailPanelMode: 'inline' }, { detailPanelMode: 'sidepanel' }],
    ])(
      'leaves room for the timeline when a stale tab drags after another tab %s',
      async (_, saved, change) => {
        saveInAnotherTab({ ...saved, sidePanelWidth: 0.6 }, false);
        await useSavedLayoutPrefsStore.persist.rehydrate();
        renderLayout();
        saveInAnotherTab(change, false);

        act(() => useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.6));

        const displayed = useDisplayedLayoutStore.getState();
        expect(displayed).toMatchObject(change);
        expect(displayed.spanNameColumnWidth + displayed.sidePanelWidth).toBeLessThanOrEqual(0.95 + 1e-9);
        expect(readSaved().spanNameColumnWidth).toBe(displayed.spanNameColumnWidth);
      }
    );

    it('leaves room for the timeline when another tab shows the bars', async () => {
      saveInAnotherTab(
        { timelineBarsVisible: false, detailPanelMode: 'sidepanel', sidePanelWidth: 0.6 },
        false
      );
      await useSavedLayoutPrefsStore.persist.rehydrate();
      renderLayout();
      act(() => useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.6));

      saveInAnotherTab({ timelineBarsVisible: true });

      expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.35);
    });

    it('displays several changes of another tab in one update', () => {
      renderLayout();
      const onChange = vi.fn();
      const unsubscribe = useDisplayedLayoutStore.subscribe(onChange);

      const stored = { timelineBarsVisible: false, spanNameColumnWidth: 0.4, collapseGapsEnabled: true };
      saveInAnotherTab(stored);
      unsubscribe();

      expect(onChange).toHaveBeenCalledOnce();
      expect(useDisplayedLayoutStore.getState()).toMatchObject(stored);
      expect(useSavedLayoutPrefsStore.getState()).toMatchObject(stored);
    });

    it('keeps one open span when another tab saves the side panel', () => {
      renderLayout();
      act(() =>
        useTraceTimelineStore.setState({
          detailStates: new Map([
            ['first', new DetailState()],
            ['second', new DetailState()],
          ]),
        })
      );

      saveInAnotherTab({ detailPanelMode: 'sidepanel' });

      expect([...useTraceTimelineStore.getState().detailStates.keys()]).toEqual(['first']);
    });

    it('expands the details of the open span when another tab saves the side panel', () => {
      renderLayout();
      act(() => useTraceTimelineStore.setState({ detailStates: new Map([['first', new DetailState()]]) }));

      saveInAnotherTab({ detailPanelMode: 'sidepanel' });

      expect(useTraceTimelineStore.getState().detailStates.get('first')).toEqual(
        DetailState.forDetailPanelMode('sidepanel')
      );
    });

    it('keeps the details in the side panel as they are when another tab changes a different setting', () => {
      renderLayout();
      saveInAnotherTab({ detailPanelMode: 'sidepanel' });
      const details = new Map([['first', new DetailState()]]);
      act(() => useTraceTimelineStore.setState({ detailStates: details }));

      saveInAnotherTab({ detailPanelMode: 'sidepanel', timelineBarsVisible: false });

      expect(useTraceTimelineStore.getState().detailStates).toBe(details);
    });

    it('shows the inline widths of another tab after leaving a side panel that only the URL still asks for', () => {
      setDetailPanelMode('sidepanel');
      const { result } = renderLayout(['/trace/one?sidebar=sidepanel']);
      saveInAnotherTab({ detailPanelMode: 'inline', spanNameColumnWidth: 0.78, sidePanelWidth: 0.2 });
      expect(useDisplayedLayoutStore.getState().detailPanelMode).toBe('sidepanel');

      act(() => result.current.navigate('/trace/two'));

      expect(useDisplayedLayoutStore.getState()).toMatchObject({
        detailPanelMode: 'inline',
        spanNameColumnWidth: 0.78,
        sidePanelWidth: 0.2,
      });
    });

    it('shows a width of another tab when a stale tab saves the panel mode', () => {
      saveInAnotherTab({ spanNameColumnWidth: 0.4 }, false);

      setDetailPanelMode('sidepanel');

      expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBe(0.4);
    });

    it('does not change a displayed layout whose saved preferences are the same', () => {
      renderLayout(['/trace/one?sidebar=sidepanel']);
      const before = useDisplayedLayoutStore.getState();

      act(() => void window.dispatchEvent(new Event('focus')));

      expect(useDisplayedLayoutStore.getState()).toBe(before);
    });
  });
});
