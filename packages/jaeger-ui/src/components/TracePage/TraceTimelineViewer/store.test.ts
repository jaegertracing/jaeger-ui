// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import DetailState from './SpanDetail/DetailState';
import { collapseTargets } from './generateRowStates';
import {
  ATTRIBUTE_COLUMN_WIDTH_DEFAULT,
  ATTRIBUTE_COLUMN_WIDTH_MAX,
  ATTRIBUTE_COLUMN_WIDTH_MIN,
  calculateFocusedFindRowStates,
  getEffectiveAttributeColumnWidths,
  normalizeLayoutPrefs,
  getSelectedSpanID,
  setDetailPanelMode,
  SIDE_PANEL_WIDTH_MAX,
  SIDE_PANEL_WIDTH_MIN,
  SPAN_NAME_COLUMN_WIDTH_MAX,
  SPAN_NAME_COLUMN_WIDTH_MIN,
  useDisplayedLayoutStore,
  useTraceTimelineStore,
} from './store';
import { useSavedLayoutPrefsStore } from './store.layout';

vi.mock('../../../utils/config/get-config', () => ({
  default: vi.fn(() => ({})),
}));
vi.mock('../../../utils/filter-spans');
vi.mock('../../../utils/span-ancestor-ids');

import defaultConfig from '../../../constants/default-config';
import getConfig from '../../../utils/config/get-config';
import filterSpans from '../../../utils/filter-spans';
import spanAncestorIds from '../../../utils/span-ancestor-ids';
import { EMPTY_SPAN_FILTER, hiddenServices, withHiddenServices } from '../spanFilter';
import { IOtelSpan } from '../../../types/otel';
import { makeOtelSpan } from '../../../utils/test/makeOtelSpan';

function resetLayoutStores() {
  useDisplayedLayoutStore.setState(useDisplayedLayoutStore.getInitialState(), true);
  useSavedLayoutPrefsStore.setState({}, true);
  localStorage.clear();
}

async function rehydrateLayoutPrefs() {
  await useSavedLayoutPrefsStore.persist.rehydrate();
  return useDisplayedLayoutStore.getState();
}

describe('layout preference hydration', () => {
  beforeEach(() => {
    vi.mocked(getConfig).mockReturnValue({} as ReturnType<typeof getConfig>);
    resetLayoutStores();
  });

  it('displays the saved preferences when the module loads', async () => {
    localStorage.setItem(
      'jaeger.layout',
      JSON.stringify({ state: { timelineBarsVisible: false }, version: 1 })
    );
    vi.resetModules();
    const freshModule = await import('./store.layout');
    expect(freshModule.useDisplayedLayoutStore.getState().timelineBarsVisible).toBe(false);
    expect(freshModule.useSavedLayoutPrefsStore.getState()).toEqual({ timelineBarsVisible: false });
  });

  it('displays the saved preferences before the loading call returns', () => {
    localStorage.setItem(
      'jaeger.layout',
      JSON.stringify({ state: { timelineBarsVisible: false }, version: 1 })
    );
    void useSavedLayoutPrefsStore.persist.rehydrate();
    expect(useDisplayedLayoutStore.getState().timelineBarsVisible).toBe(false);
  });

  it('returns default values when localStorage is empty and config has no traceTimeline', async () => {
    const state = await rehydrateLayoutPrefs();
    expect(state.spanNameColumnWidth).toBe(0.25);
    expect(state.timelineBarsVisible).toBe(true);
    expect(state.detailPanelMode).toBe('inline');
    expect(state.sidePanelWidth).toBeCloseTo(0.375);
    expect(state.attributeColumns).toEqual([]);
    expect(state.attributeColumnWidths).toEqual({});
  });

  it('reads spanNameColumnWidth from localStorage', async () => {
    localStorage.setItem('spanNameColumnWidth', '0.4');
    const state = await rehydrateLayoutPrefs();
    expect(state.spanNameColumnWidth).toBeCloseTo(0.4);
  });

  it('clamps spanNameColumnWidth to [MIN, MAX]', async () => {
    localStorage.setItem('spanNameColumnWidth', '0.01');
    expect((await rehydrateLayoutPrefs()).spanNameColumnWidth).toBe(SPAN_NAME_COLUMN_WIDTH_MIN);

    useSavedLayoutPrefsStore.persist.clearStorage();
    localStorage.setItem('spanNameColumnWidth', '0.99');
    expect((await rehydrateLayoutPrefs()).spanNameColumnWidth).toBe(SPAN_NAME_COLUMN_WIDTH_MAX);
  });

  it('reads sidePanelWidth from localStorage', async () => {
    localStorage.setItem('spanNameColumnWidth', '0.25');
    localStorage.setItem('sidePanelWidth', '0.3');
    const state = await rehydrateLayoutPrefs();
    expect(state.sidePanelWidth).toBeCloseTo(0.3);
  });

  it('clamps sidePanelWidth to [MIN, MAX]', async () => {
    localStorage.setItem('sidePanelWidth', '0.01');
    expect((await rehydrateLayoutPrefs()).sidePanelWidth).toBe(SIDE_PANEL_WIDTH_MIN);

    useSavedLayoutPrefsStore.persist.clearStorage();
    localStorage.setItem('sidePanelWidth', '0.99');
    expect((await rehydrateLayoutPrefs()).sidePanelWidth).toBe(SIDE_PANEL_WIDTH_MAX);
  });

  it('resets sidePanelWidth when sum with spanNameColumnWidth >= 1', async () => {
    localStorage.setItem('spanNameColumnWidth', '0.6');
    localStorage.setItem('sidePanelWidth', '0.6');
    const state = await rehydrateLayoutPrefs();
    expect(state.spanNameColumnWidth + state.sidePanelWidth).toBeLessThan(1);
  });

  it('resets both widths when no combination leaves room', async () => {
    localStorage.setItem('spanNameColumnWidth', '0.85');
    localStorage.setItem('sidePanelWidth', '0.7');
    const state = await rehydrateLayoutPrefs();
    expect(state.spanNameColumnWidth + state.sidePanelWidth).toBeLessThan(1);
  });

  it('uses the derived sidePanelWidth when the stored value is not a number', async () => {
    localStorage.setItem('sidePanelWidth', 'not-a-number');
    expect((await rehydrateLayoutPrefs()).sidePanelWidth).toBe(0.375);
  });

  it('resets only sidePanelWidth when the stored widths leave no room', async () => {
    // 0.6 + 0.5 >= 1; the derived (1 - 0.6) / 2 = 0.2 fits, so the name column is kept.
    localStorage.setItem('spanNameColumnWidth', '0.6');
    localStorage.setItem('sidePanelWidth', '0.5');
    const state = await rehydrateLayoutPrefs();
    expect(state.spanNameColumnWidth).toBe(0.6);
    expect(state.sidePanelWidth).toBe(SIDE_PANEL_WIDTH_MIN);
  });

  it('resets sidePanelWidth when the stored widths sum to exactly 1', async () => {
    localStorage.setItem('spanNameColumnWidth', '0.5');
    localStorage.setItem('sidePanelWidth', '0.5');
    expect((await rehydrateLayoutPrefs()).sidePanelWidth).toBe(0.25);
  });

  it('resets both widths to the defaults when even the minimum side panel leaves no room', async () => {
    localStorage.setItem('spanNameColumnWidth', '0.85');
    localStorage.setItem('sidePanelWidth', '0.5');
    const state = await rehydrateLayoutPrefs();
    expect(state.spanNameColumnWidth).toBe(0.25);
    expect(state.sidePanelWidth).toBe(0.375);
  });

  it('reads timelineBarsVisible=false from localStorage', async () => {
    localStorage.setItem('timelineVisible', 'false');
    expect((await rehydrateLayoutPrefs()).timelineBarsVisible).toBe(false);
  });

  it('reads timelineBarsVisible=true from localStorage when value is not "false"', async () => {
    localStorage.setItem('timelineVisible', 'true');
    expect((await rehydrateLayoutPrefs()).timelineBarsVisible).toBe(true);
  });

  it('reads collapseGapsEnabled from localStorage and defaults it to false', async () => {
    expect((await rehydrateLayoutPrefs()).collapseGapsEnabled).toBe(false);
    localStorage.setItem(
      'jaeger.layout',
      JSON.stringify({ state: { collapseGapsEnabled: true }, version: 1 })
    );
    expect((await rehydrateLayoutPrefs()).collapseGapsEnabled).toBe(true);
  });

  it('ignores a collapseGapsEnabled value that is not a boolean', async () => {
    localStorage.setItem(
      'jaeger.layout',
      JSON.stringify({ state: { collapseGapsEnabled: 'yes' }, version: 1 })
    );
    expect((await rehydrateLayoutPrefs()).collapseGapsEnabled).toBe(false);
  });

  it('defaults detailPanelMode to inline when enableSidePanel is false', async () => {
    localStorage.setItem('detailPanelMode', 'sidepanel');
    vi.mocked(getConfig).mockReturnValue({
      traceTimeline: { enableSidePanel: false },
    } as ReturnType<typeof getConfig>);
    expect((await rehydrateLayoutPrefs()).detailPanelMode).toBe('inline');
  });

  it('reads detailPanelMode=sidepanel from localStorage when enableSidePanel is true', async () => {
    vi.mocked(getConfig).mockReturnValue({
      traceTimeline: { enableSidePanel: true },
    } as ReturnType<typeof getConfig>);
    localStorage.setItem('detailPanelMode', 'sidepanel');
    expect((await rehydrateLayoutPrefs()).detailPanelMode).toBe('sidepanel');
  });

  it('uses defaultDetailPanelMode from config when localStorage is empty and enableSidePanel is true', async () => {
    vi.mocked(getConfig).mockReturnValue({
      traceTimeline: { enableSidePanel: true, defaultDetailPanelMode: 'sidepanel' },
    } as ReturnType<typeof getConfig>);
    expect((await rehydrateLayoutPrefs()).detailPanelMode).toBe('sidepanel');
  });

  it('shows span details in the side panel under the default config when no mode is stored', async () => {
    vi.mocked(getConfig).mockReturnValue(defaultConfig);
    expect((await rehydrateLayoutPrefs()).detailPanelMode).toBe('sidepanel');
  });

  it('keeps detailPanelMode=inline when stored value is not sidepanel', async () => {
    vi.mocked(getConfig).mockReturnValue({
      traceTimeline: { enableSidePanel: true },
    } as ReturnType<typeof getConfig>);
    localStorage.setItem('detailPanelMode', 'inline');
    expect((await rehydrateLayoutPrefs()).detailPanelMode).toBe('inline');
  });
});

describe('normalizeLayoutPrefs()', () => {
  beforeEach(() => {
    vi.mocked(getConfig).mockReturnValue({} as ReturnType<typeof getConfig>);
  });

  it('reserves the timeline column in sidepanel mode by resetting both widths when needed', () => {
    vi.mocked(getConfig).mockReturnValue({
      traceTimeline: { enableSidePanel: true },
    } as ReturnType<typeof getConfig>);
    // Wide name column with a derived (non-explicit) side panel: the first budget check is skipped,
    // so the sidepanel-specific reset must kick in and reset both widths to defaults.
    const state = normalizeLayoutPrefs({ spanNameColumnWidth: 0.76, detailPanelMode: 'sidepanel' });
    expect(state.detailPanelMode).toBe('sidepanel');
    expect(state.spanNameColumnWidth).toBe(0.25);
    expect(state.sidePanelWidth).toBeCloseTo(0.35);
  });

  it('shrinks only the side panel in sidepanel mode when that alone leaves room for the timeline', () => {
    vi.mocked(getConfig).mockReturnValue({
      traceTimeline: { enableSidePanel: true },
    } as ReturnType<typeof getConfig>);
    // Sum (0.99) is under 1 (first budget check skipped) but over the sidepanel limit (0.95);
    // shrinking the side panel alone restores the timeline column without resetting the name column.
    const state = normalizeLayoutPrefs({
      spanNameColumnWidth: 0.7,
      sidePanelWidth: 0.29,
      detailPanelMode: 'sidepanel',
    });
    expect(state.spanNameColumnWidth).toBeCloseTo(0.7);
    expect(state.sidePanelWidth).toBeCloseTo(0.25);
  });

  it('uses defaultAttributeColumns from config when no columns are stored and attributeColumnsEnabled is not false', () => {
    vi.mocked(getConfig).mockReturnValue({
      ...defaultConfig,
      traceTimeline: {
        ...defaultConfig.traceTimeline,
        defaultAttributeColumns: [' http.method ', 'customer.id', 'http.method', ''],
      },
    });
    const state = normalizeLayoutPrefs({});
    expect(state.attributeColumns).toEqual(['http.method', 'customer.id']);
  });

  it('forces attributeColumns to empty when attributeColumnsEnabled is false without altering saved prefs', async () => {
    localStorage.setItem(
      'jaeger.layout',
      JSON.stringify({ state: { attributeColumns: ['http.method'] }, version: 1 })
    );
    vi.mocked(getConfig).mockReturnValue({
      ...defaultConfig,
      traceTimeline: {
        ...defaultConfig.traceTimeline,
        attributeColumnsEnabled: false,
        defaultAttributeColumns: ['db.system'],
      },
    });
    await useSavedLayoutPrefsStore.persist.rehydrate();
    expect(useDisplayedLayoutStore.getState().attributeColumns).toEqual([]);
    expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state.attributeColumns).toEqual([
      'http.method',
    ]);
  });

  it('sanitizes stored attributeColumns and attributeColumnWidths and clamps other columns to fit', () => {
    vi.mocked(getConfig).mockReturnValue({
      ...defaultConfig,
      traceTimeline: { ...defaultConfig.traceTimeline, enableSidePanel: true },
    });
    const state = normalizeLayoutPrefs({
      spanNameColumnWidth: 0.5,
      sidePanelWidth: 0.4,
      detailPanelMode: 'sidepanel',
      attributeColumns: [
        'http.method',
        '  customer.id ',
        '',
        '__proto__',
        'http.method',
        42 as unknown as string,
      ],
      attributeColumnWidths: {
        'http.method': 0.9,
        'customer.id': 0.01,
        bad: Number.NaN,
        '   ': 0.1,
      },
    });
    expect(state.attributeColumns).toEqual(['http.method', 'customer.id']);
    expect(state.attributeColumnWidths).toEqual({
      'http.method': ATTRIBUTE_COLUMN_WIDTH_MAX,
      'customer.id': ATTRIBUTE_COLUMN_WIDTH_MIN,
    });
    const { totalWidth } = getEffectiveAttributeColumnWidths(state);
    expect(state.spanNameColumnWidth + state.sidePanelWidth + totalWidth).toBeLessThanOrEqual(0.95 + 1e-9);
  });

  it('scales effective attribute column widths proportionally when many columns exceed available budget', () => {
    const cols = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'];
    const { widths, totalWidth } = getEffectiveAttributeColumnWidths({
      attributeColumns: cols,
      attributeColumnWidths: {},
      detailPanelMode: 'sidepanel',
      timelineBarsVisible: true,
    });
    // 1 - 0.15 (min name) - 0.20 (min sidepanel) - 0.05 (min timeline) = 0.60
    expect(totalWidth).toBeCloseTo(0.6);
    expect(Object.values(widths).reduce((sum, w) => sum + w, 0)).toBeCloseTo(0.6);
    expect(widths.c1).toBeCloseTo(0.6 / 7);
  });
});

describe('useSavedLayoutPrefsStore persistence (legacy migration + corrupted value)', () => {
  beforeEach(() => {
    vi.mocked(getConfig).mockReturnValue({} as ReturnType<typeof getConfig>);
    resetLayoutStores();
  });

  it('migrates legacy unprefixed keys on rehydrate', async () => {
    localStorage.setItem('spanNameColumnWidth', '0.4');
    localStorage.setItem('sidePanelWidth', '0.3');
    localStorage.setItem('timelineVisible', 'false');
    await useSavedLayoutPrefsStore.persist.rehydrate();
    const state = useDisplayedLayoutStore.getState();
    expect(state.spanNameColumnWidth).toBeCloseTo(0.4);
    expect(state.sidePanelWidth).toBeCloseTo(0.3);
    expect(state.timelineBarsVisible).toBe(false);
  });

  it('reads detailPanelMode=sidepanel from the legacy key when enableSidePanel is true', async () => {
    vi.mocked(getConfig).mockReturnValue({
      traceTimeline: { enableSidePanel: true },
    } as ReturnType<typeof getConfig>);
    localStorage.setItem('detailPanelMode', 'sidepanel');
    await useSavedLayoutPrefsStore.persist.rehydrate();
    expect(useDisplayedLayoutStore.getState().detailPanelMode).toBe('sidepanel');
  });

  it('honors a legacy detailPanelMode=inline over the config default and reads timelineVisible=true', async () => {
    vi.mocked(getConfig).mockReturnValue({
      traceTimeline: { enableSidePanel: true, defaultDetailPanelMode: 'sidepanel' },
    } as ReturnType<typeof getConfig>);
    localStorage.setItem('detailPanelMode', 'inline');
    localStorage.setItem('timelineVisible', 'true');
    await useSavedLayoutPrefsStore.persist.rehydrate();
    const state = useDisplayedLayoutStore.getState();
    expect(state.detailPanelMode).toBe('inline');
    expect(state.timelineBarsVisible).toBe(true);
  });

  it('ignores unparseable legacy width values and falls back to defaults', async () => {
    localStorage.setItem('spanNameColumnWidth', 'not-a-number');
    await useSavedLayoutPrefsStore.persist.rehydrate();
    expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBe(0.25);
  });

  it('prefers the namespaced jaeger.layout key over legacy keys', async () => {
    localStorage.setItem('spanNameColumnWidth', '0.4');
    localStorage.setItem(
      'jaeger.layout',
      JSON.stringify({ state: { spanNameColumnWidth: 0.5 }, version: 1 })
    );
    await useSavedLayoutPrefsStore.persist.rehydrate();
    expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.5);
  });

  it('drops a corrupted namespaced value and falls back to legacy keys', async () => {
    localStorage.setItem('jaeger.layout', '{ not valid json');
    localStorage.setItem('spanNameColumnWidth', '0.4');
    await useSavedLayoutPrefsStore.persist.rehydrate();
    expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.4);
    expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state).toEqual({ spanNameColumnWidth: 0.4 });
  });

  it('keeps current state when storage is empty on rehydrate', async () => {
    useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.33);
    localStorage.clear();
    await useSavedLayoutPrefsStore.persist.rehydrate();
    expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.33);
  });

  it('falls back to defaults when the namespaced value has no state property', async () => {
    localStorage.setItem('jaeger.layout', JSON.stringify({ version: 1 }));
    await useSavedLayoutPrefsStore.persist.rehydrate();
    expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBe(0.25);
  });

  it('clearStorage removes the namespaced key', () => {
    localStorage.setItem('jaeger.layout', JSON.stringify({ state: {}, version: 1 }));
    useSavedLayoutPrefsStore.persist.clearStorage();
    expect(localStorage.getItem('jaeger.layout')).toBeNull();
  });

  it('writes migrated preferences once and then removes the old keys', async () => {
    localStorage.setItem('spanNameColumnWidth', '0.4');
    await useSavedLayoutPrefsStore.persist.rehydrate();
    expect(JSON.parse(localStorage.getItem('jaeger.layout')!)).toEqual({
      state: { spanNameColumnWidth: 0.4 },
      version: 1,
    });
    expect(localStorage.getItem('spanNameColumnWidth')).toBeNull();

    localStorage.setItem('spanNameColumnWidth', '0.6');
    await useSavedLayoutPrefsStore.persist.rehydrate();
    expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.4);
  });

  it('removes all four old keys once their preferences are saved under jaeger.layout', async () => {
    localStorage.setItem('spanNameColumnWidth', '0.4');
    localStorage.setItem('sidePanelWidth', '0.3');
    localStorage.setItem('detailPanelMode', 'inline');
    localStorage.setItem('timelineVisible', 'false');
    await useSavedLayoutPrefsStore.persist.rehydrate();
    expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state).toEqual({
      spanNameColumnWidth: 0.4,
      sidePanelWidth: 0.3,
      detailPanelMode: 'inline',
      timelineBarsVisible: false,
    });
    ['spanNameColumnWidth', 'sidePanelWidth', 'detailPanelMode', 'timelineVisible'].forEach(key =>
      expect(localStorage.getItem(key)).toBeNull()
    );
  });

  it.each([0.8, 0.85])('preserves a name-column choice of %s across repeated rehydration', async width => {
    useDisplayedLayoutStore.getState().setSpanNameColumnWidth(width);
    expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state).toEqual({ spanNameColumnWidth: width });
    await useSavedLayoutPrefsStore.persist.rehydrate();
    await useSavedLayoutPrefsStore.persist.rehydrate();
    expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(width);
  });

  it('allows a new configured panel mode when the user has only resized a column', async () => {
    useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.4);
    expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state.detailPanelMode).toBeUndefined();
    vi.mocked(getConfig).mockReturnValue({
      traceTimeline: { enableSidePanel: true, defaultDetailPanelMode: 'sidepanel' },
    } as ReturnType<typeof getConfig>);
    await useSavedLayoutPrefsStore.persist.rehydrate();
    expect(useDisplayedLayoutStore.getState().detailPanelMode).toBe('sidepanel');
    useDisplayedLayoutStore.getState().setTimelineBarsVisible(false);
    expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state.detailPanelMode).toBeUndefined();
  });

  it('keeps an explicitly chosen inline mode over a new configuration default', async () => {
    useDisplayedLayoutStore.getState().applyDetailPanelModeToLayout('inline');
    vi.mocked(getConfig).mockReturnValue({
      traceTimeline: { enableSidePanel: true, defaultDetailPanelMode: 'sidepanel' },
    } as ReturnType<typeof getConfig>);
    await useSavedLayoutPrefsStore.persist.rehydrate();
    expect(useDisplayedLayoutStore.getState().detailPanelMode).toBe('inline');
  });

  it('retains a chosen side-panel width when another preference changes', async () => {
    useDisplayedLayoutStore.getState().setSidePanelWidth(0.3);
    useDisplayedLayoutStore.getState().setTimelineBarsVisible(false);
    await useSavedLayoutPrefsStore.persist.rehydrate();
    expect(useDisplayedLayoutStore.getState().sidePanelWidth).toBeCloseTo(0.3);
    expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state).toEqual({
      sidePanelWidth: 0.3,
      timelineBarsVisible: false,
    });
  });

  it('does not persist values forced by a disabled side-panel configuration', async () => {
    localStorage.setItem(
      'jaeger.layout',
      JSON.stringify({ state: { detailPanelMode: 'sidepanel' }, version: 1 })
    );
    await useSavedLayoutPrefsStore.persist.rehydrate();
    expect(useDisplayedLayoutStore.getState().detailPanelMode).toBe('inline');
    useDisplayedLayoutStore.getState().setTimelineBarsVisible(false);
    expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state.detailPanelMode).toBe('sidepanel');
    vi.mocked(getConfig).mockReturnValue({ traceTimeline: { enableSidePanel: true } } as ReturnType<
      typeof getConfig
    >);
    await useSavedLayoutPrefsStore.persist.rehydrate();
    expect(useDisplayedLayoutStore.getState().detailPanelMode).toBe('sidepanel');
  });

  it('passes the saved version to migration on a future version change', async () => {
    const options = useSavedLayoutPrefsStore.persist.getOptions();
    const migrate = vi.fn(() => ({ spanNameColumnWidth: 0.45 }));
    try {
      useSavedLayoutPrefsStore.persist.setOptions({ version: 2, migrate });
      localStorage.setItem(
        'jaeger.layout',
        JSON.stringify({ state: { spanNameColumnWidth: 0.4 }, version: 1 })
      );
      await useSavedLayoutPrefsStore.persist.rehydrate();
      expect(migrate).toHaveBeenCalledWith({ spanNameColumnWidth: 0.4 }, 1);
      expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.45);
      expect(JSON.parse(localStorage.getItem('jaeger.layout')!).version).toBe(2);
    } finally {
      useSavedLayoutPrefsStore.persist.setOptions(options);
    }
  });

  it.each(['null', '7', '[]', '{"state":null}', '{"state":[]}'])(
    'falls back to old keys for the invalid stored value %s',
    async raw => {
      localStorage.setItem('jaeger.layout', raw);
      localStorage.setItem('spanNameColumnWidth', '0.4');
      await useSavedLayoutPrefsStore.persist.rehydrate();
      expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.4);
    }
  );

  it('ignores invalid field types and never replaces store actions with stored values', async () => {
    localStorage.setItem(
      'jaeger.layout',
      JSON.stringify({
        state: {
          spanNameColumnWidth: 'bad',
          sidePanelWidth: null,
          detailPanelMode: 'unknown',
          timelineBarsVisible: 'false',
          setSpanNameColumnWidth: 'not a function',
        },
        version: 1,
      })
    );
    await useSavedLayoutPrefsStore.persist.rehydrate();
    expect(useDisplayedLayoutStore.getState()).toMatchObject({
      spanNameColumnWidth: 0.25,
      sidePanelWidth: 0.375,
      detailPanelMode: 'inline',
      timelineBarsVisible: true,
    });
    expect(useDisplayedLayoutStore.getState().setSpanNameColumnWidth).toBeTypeOf('function');
  });

  it('keeps both widths in sidepanel mode when they leave the minimum timeline column', async () => {
    vi.mocked(getConfig).mockReturnValue({
      traceTimeline: { enableSidePanel: true },
    } as ReturnType<typeof getConfig>);
    localStorage.setItem('spanNameColumnWidth', '0.5');
    localStorage.setItem('detailPanelMode', 'sidepanel');
    const state = await rehydrateLayoutPrefs();
    expect(state.spanNameColumnWidth).toBe(0.5);
    expect(state.sidePanelWidth).toBe(0.25);
  });
});

const makeSpan = (overrides: Record<string, unknown> = {}) =>
  makeOtelSpan({ spanID: 'span-1', ...overrides }) as any;

const makeTrace = (traceID = 'trace-1', spans: any[] = [makeSpan()]) =>
  ({
    traceID,
    spans,
    spanMap: new Map(spans.map(s => [s.spanID, s])),
  }) as any;

describe('trace timeline zustand stores', () => {
  beforeEach(() => {
    localStorage.clear();
    useSavedLayoutPrefsStore.setState({}, true);
    useDisplayedLayoutStore.setState({
      spanNameColumnWidth: 0.25,
      sidePanelWidth: 0.375,
      detailPanelMode: 'inline',
      timelineBarsVisible: true,
      attributeColumns: [],
      attributeColumnWidths: {},
    });
    useTraceTimelineStore.setState({
      traceID: null,
      traceSpans: null,
      collapsedSpanIDs: new Set(),
      detailStates: new Map(),
      shouldScrollToFirstUiFindMatch: false,
    });
    vi.mocked(filterSpans).mockReset();
    vi.mocked(spanAncestorIds).mockReset();
  });

  describe('useDisplayedLayoutStore', () => {
    it('keeps temporary settings out of storage and restores saved choices on reload', async () => {
      vi.mocked(getConfig).mockReturnValue({ traceTimeline: { enableSidePanel: true } } as ReturnType<
        typeof getConfig
      >);
      useDisplayedLayoutStore.getState().applyDetailPanelModeToLayout('inline');
      useDisplayedLayoutStore.getState().setTimelineBarsVisible(true);
      useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.8);
      const saved = localStorage.getItem('jaeger.layout');

      useDisplayedLayoutStore.getState().applyDetailPanelModeToLayout('sidepanel', { persist: false });
      useDisplayedLayoutStore.getState().setTimelineBarsVisible(false, { persist: false });
      const view = useDisplayedLayoutStore.getState();
      expect(view.detailPanelMode).toBe('sidepanel');
      expect(view.timelineBarsVisible).toBe(false);
      expect(view.spanNameColumnWidth).toBeLessThan(0.8);
      expect(localStorage.getItem('jaeger.layout')).toBe(saved);

      const reloaded = await rehydrateLayoutPrefs();
      expect(reloaded.detailPanelMode).toBe('inline');
      expect(reloaded.timelineBarsVisible).toBe(true);
      expect(reloaded.spanNameColumnWidth).toBeCloseTo(0.8);
    });

    it('saves a later explicit choice without the temporary settings', async () => {
      vi.mocked(getConfig).mockReturnValue({ traceTimeline: { enableSidePanel: true } } as ReturnType<
        typeof getConfig
      >);
      useDisplayedLayoutStore.getState().applyDetailPanelModeToLayout('sidepanel', { persist: false });
      useDisplayedLayoutStore.getState().setTimelineBarsVisible(false, { persist: false });
      useDisplayedLayoutStore.getState().setSidePanelWidth(0.3);
      expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state).toEqual({ sidePanelWidth: 0.3 });

      const reloaded = await rehydrateLayoutPrefs();
      expect(reloaded.detailPanelMode).toBe('inline');
      expect(reloaded.timelineBarsVisible).toBe(true);
    });

    it('saves only the explicit mode after a temporary timeline change', async () => {
      vi.mocked(getConfig).mockReturnValue({ traceTimeline: { enableSidePanel: true } } as ReturnType<
        typeof getConfig
      >);
      useDisplayedLayoutStore.getState().setTimelineBarsVisible(false, { persist: false });
      useDisplayedLayoutStore.getState().applyDetailPanelModeToLayout('sidepanel');
      expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state).toEqual({
        detailPanelMode: 'sidepanel',
      });

      const reloaded = await rehydrateLayoutPrefs();
      expect(reloaded.detailPanelMode).toBe('sidepanel');
      expect(reloaded.timelineBarsVisible).toBe(true);
    });

    it('saves a setting once it is chosen explicitly after a temporary change', async () => {
      useDisplayedLayoutStore.getState().setTimelineBarsVisible(false, { persist: false });
      useDisplayedLayoutStore.getState().setTimelineBarsVisible(false);
      expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state).toEqual({
        timelineBarsVisible: false,
      });
      expect((await rehydrateLayoutPrefs()).timelineBarsVisible).toBe(false);
    });

    it('preserves defaults saved by another tab when temporary settings are applied after hydration', async () => {
      await rehydrateLayoutPrefs();
      const saved = JSON.stringify({ state: { sidePanelWidth: 0.4 }, version: 1 });
      localStorage.setItem('jaeger.layout', saved);
      const setItem = vi.spyOn(Storage.prototype, 'setItem');
      try {
        useDisplayedLayoutStore.getState().setTimelineBarsVisible(false, { persist: false });
        expect(useDisplayedLayoutStore.getState().timelineBarsVisible).toBe(false);
        expect(localStorage.getItem('jaeger.layout')).toBe(saved);

        useDisplayedLayoutStore.getState().applyDetailPanelModeToLayout('sidepanel', { persist: false });
        expect(useDisplayedLayoutStore.getState().detailPanelMode).toBe('sidepanel');
        expect(localStorage.getItem('jaeger.layout')).toBe(saved);

        setDetailPanelMode('inline', { persist: false });
        expect(useDisplayedLayoutStore.getState().detailPanelMode).toBe('inline');
        expect(localStorage.getItem('jaeger.layout')).toBe(saved);
        expect(setItem).not.toHaveBeenCalled();
      } finally {
        setItem.mockRestore();
      }
    });

    it('saves the newer choice when a subscriber calls the setter during an update', () => {
      const unsubscribe = useDisplayedLayoutStore.subscribe(state => {
        if (!state.timelineBarsVisible) state.setTimelineBarsVisible(true);
      });
      try {
        useDisplayedLayoutStore.getState().setTimelineBarsVisible(false);
      } finally {
        unsubscribe();
      }
      expect(useDisplayedLayoutStore.getState().timelineBarsVisible).toBe(true);
      expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state).toEqual({ timelineBarsVisible: true });
    });

    describe('setSpanNameColumnWidth', () => {
      it('updates spanNameColumnWidth and persists to localStorage', () => {
        useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.4);
        expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.4);
        expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state.spanNameColumnWidth).toBeCloseTo(0.4);
      });

      it('clamps to SPAN_NAME_COLUMN_WIDTH_MIN', () => {
        useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.01);
        expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBe(SPAN_NAME_COLUMN_WIDTH_MIN);
      });

      it('clamps to SPAN_NAME_COLUMN_WIDTH_MAX in inline mode', () => {
        useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.99);
        expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBe(SPAN_NAME_COLUMN_WIDTH_MAX);
      });

      it('clamps to leave room for side panel and timeline in sidepanel mode', () => {
        useDisplayedLayoutStore.setState({ detailPanelMode: 'sidepanel', sidePanelWidth: 0.3 });
        useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.99);
        expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.65);
      });

      it('clamps to leave room for side panel when timeline is hidden', () => {
        useDisplayedLayoutStore.setState({
          detailPanelMode: 'sidepanel',
          sidePanelWidth: 0.7,
          timelineBarsVisible: false,
        });
        useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.99);
        expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(1 - SIDE_PANEL_WIDTH_MIN);
      });
    });

    describe('setSidePanelWidth', () => {
      it('updates sidePanelWidth and persists to localStorage', () => {
        useDisplayedLayoutStore.getState().setSidePanelWidth(0.4);
        expect(useDisplayedLayoutStore.getState().sidePanelWidth).toBeCloseTo(0.4);
        expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state.sidePanelWidth).toBeCloseTo(0.4);
      });

      it('clamps to SIDE_PANEL_WIDTH_MIN', () => {
        useDisplayedLayoutStore.getState().setSidePanelWidth(0.01);
        expect(useDisplayedLayoutStore.getState().sidePanelWidth).toBe(SIDE_PANEL_WIDTH_MIN);
      });

      it('clamps to SIDE_PANEL_WIDTH_MAX', () => {
        useDisplayedLayoutStore.getState().setSidePanelWidth(0.99);
        expect(useDisplayedLayoutStore.getState().sidePanelWidth).toBe(SIDE_PANEL_WIDTH_MAX);
      });

      it('accounts for timeline column when timeline bars are visible', () => {
        useDisplayedLayoutStore.setState({ timelineBarsVisible: true, spanNameColumnWidth: 0.7 });
        useDisplayedLayoutStore.getState().setSidePanelWidth(0.5);
        expect(useDisplayedLayoutStore.getState().sidePanelWidth).toBeCloseTo(0.25);
      });

      it('does not reserve timeline column when timeline bars are hidden', () => {
        useDisplayedLayoutStore.setState({ timelineBarsVisible: false, spanNameColumnWidth: 0.7 });
        useDisplayedLayoutStore.getState().setSidePanelWidth(0.5);
        expect(useDisplayedLayoutStore.getState().sidePanelWidth).toBeCloseTo(0.3);
      });
    });

    describe('setTimelineBarsVisible', () => {
      it('updates timelineBarsVisible and persists to localStorage', () => {
        useDisplayedLayoutStore.getState().setTimelineBarsVisible(false);
        expect(useDisplayedLayoutStore.getState().timelineBarsVisible).toBe(false);
        expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state.timelineBarsVisible).toBe(false);
      });

      it('persists true as "true"', () => {
        useDisplayedLayoutStore.getState().setTimelineBarsVisible(false);
        useDisplayedLayoutStore.getState().setTimelineBarsVisible(true);
        expect(useDisplayedLayoutStore.getState().timelineBarsVisible).toBe(true);
        expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state.timelineBarsVisible).toBe(true);
      });

      it('updates the view without saving when persist is false', () => {
        const setItem = vi.spyOn(Storage.prototype, 'setItem');
        try {
          useDisplayedLayoutStore.getState().setTimelineBarsVisible(false, { persist: false });
          expect(useDisplayedLayoutStore.getState().timelineBarsVisible).toBe(false);
          expect(useSavedLayoutPrefsStore.getState()).toEqual({});
          expect(JSON.parse(localStorage.getItem('jaeger.layout')!)).toEqual({ state: {}, version: 1 });
          expect(setItem).not.toHaveBeenCalled();
        } finally {
          setItem.mockRestore();
        }
      });
    });

    describe('applyDetailPanelModeToLayout', () => {
      it('updates detailPanelMode and persists by default', () => {
        useDisplayedLayoutStore.getState().applyDetailPanelModeToLayout('sidepanel');
        expect(useDisplayedLayoutStore.getState().detailPanelMode).toBe('sidepanel');
        expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state.detailPanelMode).toBe('sidepanel');
      });

      it('keeps the saved mode when persist is false', () => {
        useDisplayedLayoutStore.getState().applyDetailPanelModeToLayout('inline');
        useDisplayedLayoutStore.getState().applyDetailPanelModeToLayout('sidepanel', { persist: false });
        expect(useDisplayedLayoutStore.getState().detailPanelMode).toBe('sidepanel');
        expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state).toEqual({
          detailPanelMode: 'inline',
        });
      });

      it('clamps widths when switching to sidepanel with active attributeColumns', () => {
        useDisplayedLayoutStore.setState({
          spanNameColumnWidth: 0.5,
          sidePanelWidth: 0.4,
          attributeColumns: ['a', 'b', 'c'],
        });
        useDisplayedLayoutStore.getState().applyDetailPanelModeToLayout('sidepanel');
        const state = useDisplayedLayoutStore.getState();
        expect(state.spanNameColumnWidth + state.sidePanelWidth + 0.3).toBeLessThanOrEqual(0.95 + 1e-9);
      });
    });

    describe('setAttributeColumns and setAttributeColumnWidth', () => {
      it('persists sanitized attributeColumns by default and skips storage when persist is false', () => {
        useDisplayedLayoutStore
          .getState()
          .setAttributeColumns([' http.method ', 'customer.id', 'http.method']);
        expect(useDisplayedLayoutStore.getState().attributeColumns).toEqual(['http.method', 'customer.id']);
        expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state.attributeColumns).toEqual([
          'http.method',
          'customer.id',
        ]);

        useDisplayedLayoutStore.getState().setAttributeColumns(['db.system'], { persist: false });
        expect(useDisplayedLayoutStore.getState().attributeColumns).toEqual(['db.system']);
        expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state.attributeColumns).toEqual([
          'http.method',
          'customer.id',
        ]);
      });

      it('clamps spanNameColumnWidth when adding attribute columns or re-showing timeline bars', () => {
        useDisplayedLayoutStore.setState({ spanNameColumnWidth: 0.8, timelineBarsVisible: false });
        useDisplayedLayoutStore.getState().setAttributeColumns(['a', 'b', 'c']);
        // With timeline hidden in inline mode, max name width is 1 - 0.3 = 0.7
        expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.7);

        useDisplayedLayoutStore.getState().setTimelineBarsVisible(true);
        // Re-showing timeline reserves MIN_TIMELINE_COLUMN_WIDTH (0.05), clamping name width to 0.65
        expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.65);
      });

      it('accounts for active attributeColumns in setSpanNameColumnWidth and setSidePanelWidth', () => {
        useDisplayedLayoutStore.setState({
          detailPanelMode: 'sidepanel',
          sidePanelWidth: 0.3,
          attributeColumns: ['a', 'b'], // 2 * 0.1 = 0.2
        });
        useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.9);
        // 1 - 0.3 (sidepanel) - 0.2 (attrs) - 0.05 (timeline) = 0.45
        expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.45);

        useDisplayedLayoutStore.getState().setSidePanelWidth(0.6);
        // 1 - 0.45 (name) - 0.2 (attrs) - 0.05 (timeline) = 0.30
        expect(useDisplayedLayoutStore.getState().sidePanelWidth).toBeCloseTo(0.3);
      });

      it('updates and clamps individual attribute column widths and ignores invalid keys', () => {
        useDisplayedLayoutStore.setState({
          spanNameColumnWidth: 0.5,
          attributeColumns: ['a', 'b'],
        });
        useDisplayedLayoutStore.getState().setAttributeColumnWidth('a', 0.2);
        expect(useDisplayedLayoutStore.getState().attributeColumnWidths.a).toBeCloseTo(0.2);
        expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state.attributeColumnWidths.a).toBeCloseTo(
          0.2
        );

        // b's max: 1 - 0.5 (name) - 0.2 (a) - 0.05 (timeline) = 0.25
        useDisplayedLayoutStore.getState().setAttributeColumnWidth('b', 0.39);
        expect(useDisplayedLayoutStore.getState().attributeColumnWidths.b).toBeCloseTo(0.25);

        // Min clamp
        useDisplayedLayoutStore.getState().setAttributeColumnWidth('a', 0.01);
        expect(useDisplayedLayoutStore.getState().attributeColumnWidths.a).toBe(ATTRIBUTE_COLUMN_WIDTH_MIN);
        expect(ATTRIBUTE_COLUMN_WIDTH_DEFAULT).toBe(0.1);

        // Invalid keys / NaN ignored
        useDisplayedLayoutStore.getState().setAttributeColumnWidth('   ', 0.2);
        useDisplayedLayoutStore.getState().setAttributeColumnWidth('__proto__', 0.2);
        useDisplayedLayoutStore.getState().setAttributeColumnWidth('a', Number.NaN);
        expect(useDisplayedLayoutStore.getState().attributeColumnWidths.a).toBe(ATTRIBUTE_COLUMN_WIDTH_MIN);
      });

      it('preserves requested resize width when active columns are proportionally scaled down', () => {
        const sevenCols = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'];
        useDisplayedLayoutStore.setState({
          detailPanelMode: 'sidepanel',
          timelineBarsVisible: true,
        });
        useDisplayedLayoutStore.getState().setAttributeColumns(sevenCols);

        // 7 default columns scale to 0.6 / 7 ≈ 0.085714 each; dragging c1 to 0.08 must stay 0.08 on render
        useDisplayedLayoutStore.getState().setAttributeColumnWidth('c1', 0.08);
        const state = useDisplayedLayoutStore.getState();
        const effective = getEffectiveAttributeColumnWidths({
          attributeColumns: state.attributeColumns,
          attributeColumnWidths: state.attributeColumnWidths,
          detailPanelMode: state.detailPanelMode,
          timelineBarsVisible: state.timelineBarsVisible,
        });
        expect(effective.widths.c1).toBeCloseTo(0.08, 5);
        expect(effective.totalWidth).toBeLessThanOrEqual(0.6 + 1e-9);
      });

      it('uses hidden-bars layout reservations when resizing attribute columns', () => {
        // Inline + bars hidden: reserves only SPAN_NAME_COLUMN_WIDTH_MIN (0.15), not stored 0.85
        useDisplayedLayoutStore.setState({
          detailPanelMode: 'inline',
          timelineBarsVisible: false,
          spanNameColumnWidth: 0.85,
          attributeColumns: ['a'],
          attributeColumnWidths: { a: 0.1 },
        });
        useDisplayedLayoutStore.getState().setAttributeColumnWidth('a', 0.2);
        expect(useDisplayedLayoutStore.getState().attributeColumnWidths.a).toBeCloseTo(0.2);

        // Sidepanel + bars hidden: reserves spanNameColumnWidth (0.25) + SIDE_PANEL_WIDTH_MIN (0.20), not stored 0.65
        useDisplayedLayoutStore.setState({
          detailPanelMode: 'sidepanel',
          timelineBarsVisible: false,
          spanNameColumnWidth: 0.25,
          sidePanelWidth: 0.65,
          attributeColumns: ['a'],
          attributeColumnWidths: { a: 0.1 },
        });
        useDisplayedLayoutStore.getState().setAttributeColumnWidth('a', 0.2);
        expect(useDisplayedLayoutStore.getState().attributeColumnWidths.a).toBeCloseTo(0.2);
      });
    });

    describe('toggleCollapseGaps', () => {
      it('flips collapseGapsEnabled and persists it to localStorage', () => {
        useDisplayedLayoutStore.setState({ collapseGapsEnabled: false });
        useDisplayedLayoutStore.getState().toggleCollapseGaps();
        expect(useDisplayedLayoutStore.getState().collapseGapsEnabled).toBe(true);
        expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state.collapseGapsEnabled).toBe(true);

        useDisplayedLayoutStore.getState().toggleCollapseGaps();
        expect(useDisplayedLayoutStore.getState().collapseGapsEnabled).toBe(false);
        expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state.collapseGapsEnabled).toBe(false);
      });

      it('saves only collapseGapsEnabled after temporary layout changes', () => {
        useDisplayedLayoutStore.setState({ collapseGapsEnabled: false });
        useDisplayedLayoutStore.getState().setTimelineBarsVisible(false, { persist: false });
        useDisplayedLayoutStore.getState().applyDetailPanelModeToLayout('sidepanel', { persist: false });
        useDisplayedLayoutStore.getState().toggleCollapseGaps();
        expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state).toEqual({
          collapseGapsEnabled: true,
        });
      });
    });
  });

  describe('setDetailPanelMode coordinator', () => {
    it('updates detailPanelMode and persists to localStorage', () => {
      setDetailPanelMode('sidepanel');
      expect(useDisplayedLayoutStore.getState().detailPanelMode).toBe('sidepanel');
      expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state.detailPanelMode).toBe('sidepanel');
    });

    it('trims detailStates for sidepanel without saving the mode when persist is false', () => {
      useTraceTimelineStore.setState({
        detailStates: new Map([
          ['span-1', new DetailState()],
          ['span-2', new DetailState()],
        ]),
      });
      const setItem = vi.spyOn(Storage.prototype, 'setItem');
      try {
        setDetailPanelMode('sidepanel', { persist: false });
        expect(useDisplayedLayoutStore.getState().detailPanelMode).toBe('sidepanel');
        expect([...useTraceTimelineStore.getState().detailStates.keys()]).toEqual(['span-1']);
        expect(useSavedLayoutPrefsStore.getState()).toEqual({});
        expect(JSON.parse(localStorage.getItem('jaeger.layout')!)).toEqual({ state: {}, version: 1 });
        expect(setItem).not.toHaveBeenCalled();
      } finally {
        setItem.mockRestore();
      }
    });

    it('keeps the clamped width after a temporary sidepanel switches back to inline', () => {
      useDisplayedLayoutStore.setState({ sidePanelWidth: 0.3 });
      useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.8);
      setDetailPanelMode('sidepanel', { persist: false });
      setDetailPanelMode('inline', { persist: false });
      expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.65);
      expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state).toEqual({ spanNameColumnWidth: 0.8 });
    });

    it('clamps spanNameColumnWidth when switching to sidepanel', () => {
      useDisplayedLayoutStore.setState({ spanNameColumnWidth: 0.8, sidePanelWidth: 0.3 });
      setDetailPanelMode('sidepanel');
      expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.65);
    });

    it('clamps spanNameColumnWidth when switching to sidepanel with timeline hidden', () => {
      useDisplayedLayoutStore.setState({
        spanNameColumnWidth: SPAN_NAME_COLUMN_WIDTH_MAX,
        sidePanelWidth: 0.7,
        timelineBarsVisible: false,
      });
      setDetailPanelMode('sidepanel');
      expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(1 - SIDE_PANEL_WIDTH_MIN);
    });

    it('does not clamp spanNameColumnWidth when switching to inline', () => {
      useDisplayedLayoutStore.setState({ spanNameColumnWidth: 0.8, detailPanelMode: 'sidepanel' });
      setDetailPanelMode('inline');
      expect(useDisplayedLayoutStore.getState().detailPanelMode).toBe('inline');
      expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.8);
    });

    it('trims detailStates to one entry upgraded to sidepanel mode when switching to sidepanel', () => {
      const first = new DetailState();
      const second = new DetailState();
      useTraceTimelineStore.setState({
        detailStates: new Map([
          ['span-a', first],
          ['span-b', second],
        ]),
      });
      setDetailPanelMode('sidepanel');
      const { detailStates } = useTraceTimelineStore.getState();
      expect(detailStates.size).toBe(1);
      expect(detailStates.has('span-a')).toBe(true);
      expect(detailStates.get('span-a')!.isAttributesOpen).toBe(true);
      expect(detailStates.get('span-a')!.isResourceOpen).toBe(true);
    });

    it('upgrades a single inline detailState to sidepanel defaults when switching to sidepanel', () => {
      useTraceTimelineStore.setState({ detailStates: new Map([['span-a', new DetailState()]]) });
      setDetailPanelMode('sidepanel');
      const { detailStates } = useTraceTimelineStore.getState();
      expect(detailStates.size).toBe(1);
      expect(detailStates.get('span-a')!.isAttributesOpen).toBe(true);
      expect(detailStates.get('span-a')!.isResourceOpen).toBe(true);
    });

    it('does not touch detailStates when switching to inline', () => {
      const ds = new Map([['span-a', new DetailState()]]);
      useDisplayedLayoutStore.setState({ detailPanelMode: 'sidepanel' });
      useTraceTimelineStore.setState({ detailStates: ds });
      setDetailPanelMode('inline');
      expect(useDisplayedLayoutStore.getState().detailPanelMode).toBe('inline');
      expect(useTraceTimelineStore.getState().detailStates).toBe(ds);
    });
  });

  describe('useTraceTimelineStore', () => {
    it('starts with empty trace interaction state', () => {
      const state = useTraceTimelineStore.getInitialState();
      expect(state.traceID).toBeNull();
      expect(state.traceSpans).toBeNull();
      expect(state.collapsedSpanIDs).toEqual(new Set());
      expect(state.detailStates).toEqual(new Map());
      expect(state.shouldScrollToFirstUiFindMatch).toBe(false);
      expect(state.spanFilter).toEqual(EMPTY_SPAN_FILTER);
    });
    it('preserves manual interactions and layout preferences on same-ID reload', () => {
      const trace = makeTrace('same-trace', [makeSpan({ spanID: 'span-x' })]);
      useTraceTimelineStore.getState().setTrace(trace);
      useDisplayedLayoutStore.setState({ spanNameColumnWidth: 0.5 });
      useTraceTimelineStore.setState({
        collapsedSpanIDs: new Set(['span-x']),
        detailStates: new Map([['span-x', new DetailState()]]),
        spanFilter: withHiddenServices(EMPTY_SPAN_FILTER, new Set(['service'])),
        shouldScrollToFirstUiFindMatch: true,
      });

      const previous = useTraceTimelineStore.getState();
      const refreshed = { ...trace, spans: [...trace.spans, makeSpan({ spanID: 'arrived' })] };
      useTraceTimelineStore.getState().setTrace(refreshed);

      const state = useTraceTimelineStore.getState();
      expect(state.traceID).toBe(trace.traceID);
      expect(state.traceSpans).toBe(refreshed.spans);
      expect(state.collapsedSpanIDs).toBe(previous.collapsedSpanIDs);
      expect(state.collapsedSpanIDs.has('arrived')).toBe(false);
      expect(state.detailStates).toBe(previous.detailStates);
      expect(state.spanFilter).toBe(previous.spanFilter);
      expect(state.shouldScrollToFirstUiFindMatch).toBe(true);
      expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBe(0.5);
    });

    describe('setTrace', () => {
      it.each(['', null, undefined])('does not focus find matches when uiFind is %s', uiFind => {
        useTraceTimelineStore
          .getState()
          .setTrace(makeTrace('trace-1', [makeSpan({ hasChildren: true })]), uiFind);
        expect(filterSpans).not.toHaveBeenCalled();
        expect(useTraceTimelineStore.getState().detailStates).toEqual(new Map());
        expect(useTraceTimelineStore.getState().collapsedSpanIDs).toEqual(new Set());
        expect(useTraceTimelineStore.getState().shouldScrollToFirstUiFindMatch).toBe(false);
      });
      it('resets ephemeral state when traceID changes', () => {
        useTraceTimelineStore.setState({
          traceID: 'old-trace',
          collapsedSpanIDs: new Set(['span-x']),
          detailStates: new Map([['span-x', new DetailState()]]),
          shouldScrollToFirstUiFindMatch: true,
          spanFilter: withHiddenServices(EMPTY_SPAN_FILTER, new Set(['svc-a'])),
        });
        useTraceTimelineStore.getState().setTrace(makeTrace('new-trace'));
        const s = useTraceTimelineStore.getState();
        expect(s.traceID).toBe('new-trace');
        expect(s.collapsedSpanIDs.size).toBe(0);
        expect(s.detailStates.size).toBe(0);
        expect(s.shouldScrollToFirstUiFindMatch).toBe(false);
      });

      it('leaves the span filter alone when traceID changes, because the URL hook owns it', () => {
        const filter = withHiddenServices(EMPTY_SPAN_FILTER, new Set(['svc-a']));
        useTraceTimelineStore.setState({ traceID: 'old-trace', spanFilter: filter });
        useTraceTimelineStore.getState().setTrace(makeTrace('new-trace'));
        expect(useTraceTimelineStore.getState().spanFilter).toBe(filter);
      });

      it('preserves layout prefs when traceID changes', () => {
        useDisplayedLayoutStore.setState({ spanNameColumnWidth: 0.5 });
        useTraceTimelineStore.setState({ traceID: 'old' });
        useTraceTimelineStore.getState().setTrace(makeTrace('new'));
        expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBe(0.5);
      });

      it('is a no-op when traceID and spans are unchanged', () => {
        const trace = makeTrace('same');
        useTraceTimelineStore.getState().setTrace(trace);
        useTraceTimelineStore.setState({
          collapsedSpanIDs: new Set(['span-x']),
        });
        const state = useTraceTimelineStore.getState();
        useTraceTimelineStore.getState().setTrace({ ...trace });
        expect(useTraceTimelineStore.getState()).toBe(state);
        expect(useTraceTimelineStore.getState().collapsedSpanIDs.has('span-x')).toBe(true);
      });

      it('prunes absent detailStates keys on same-ID reload in inline mode while retaining valid entries', () => {
        useDisplayedLayoutStore.setState({ detailPanelMode: 'inline' });
        const spanA = makeSpan({ spanID: 'span-a' });
        const spanB = makeSpan({ spanID: 'span-b' });
        const spanC = makeSpan({ spanID: 'span-c' });
        const trace = makeTrace('same', [spanA, spanB, spanC]);
        useTraceTimelineStore.getState().setTrace(trace);
        useTraceTimelineStore.setState({
          detailStates: new Map([
            ['span-b', new DetailState()],
            ['span-c', new DetailState()],
          ]),
        });
        expect(useTraceTimelineStore.getState().detailStates.size).toBe(2);

        // Reload with span-b dropped
        const refreshed = makeTrace('same', [spanA, spanC]);
        useTraceTimelineStore.getState().setTrace(refreshed);

        const { detailStates } = useTraceTimelineStore.getState();
        expect(detailStates.size).toBe(1);
        expect(detailStates.has('span-b')).toBe(false);
        expect(detailStates.has('span-c')).toBe(true);
      });

      it('does not select removed span when switching to side-panel mode after inline reload (regression)', () => {
        useDisplayedLayoutStore.setState({ detailPanelMode: 'inline' });
        const spanA = makeSpan({ spanID: 'span-a' });
        const spanB = makeSpan({ spanID: 'span-b' });
        const trace = makeTrace('same', [spanA, spanB]);
        useTraceTimelineStore.getState().setTrace(trace);

        // Open span-b details inline
        useTraceTimelineStore.setState({
          detailStates: new Map([['span-b', new DetailState()]]),
        });
        expect(useTraceTimelineStore.getState().detailStates.has('span-b')).toBe(true);

        // Reload without span-b
        const refreshed = makeTrace('same', [spanA]);
        useTraceTimelineStore.getState().setTrace(refreshed);

        // Verify span-b was pruned
        expect(useTraceTimelineStore.getState().detailStates.has('span-b')).toBe(false);

        // Switch to side-panel mode
        setDetailPanelMode('sidepanel');

        // Removed span should not be selected
        expect(getSelectedSpanID(useTraceTimelineStore.getState().detailStates)).toBeNull();
        expect(useTraceTimelineStore.getState().detailStates.size).toBe(0);
      });

      it('clears selected span on same-ID reload when dropped in side-panel mode', () => {
        useDisplayedLayoutStore.setState({ detailPanelMode: 'sidepanel' });
        const spanA = makeSpan({ spanID: 'span-a' });
        const spanB = makeSpan({ spanID: 'span-b' });
        const trace = makeTrace('same', [spanA, spanB]);
        useTraceTimelineStore.getState().setTrace(trace);
        useTraceTimelineStore.setState({
          detailStates: new Map([['span-b', DetailState.forDetailPanelMode('sidepanel')]]),
        });
        expect(useTraceTimelineStore.getState().detailStates.has('span-b')).toBe(true);

        // Reload without span-b
        const refreshed = makeTrace('same', [spanA]);
        useTraceTimelineStore.getState().setTrace(refreshed);

        expect(useTraceTimelineStore.getState().detailStates.size).toBe(0);
      });

      it('preserves selected span on same-ID reload when still present in side-panel mode', () => {
        useDisplayedLayoutStore.setState({ detailPanelMode: 'sidepanel' });
        const spanA = makeSpan({ spanID: 'span-a' });
        const spanB = makeSpan({ spanID: 'span-b' });
        const trace = makeTrace('same', [spanA, spanB]);
        useTraceTimelineStore.getState().setTrace(trace);
        useTraceTimelineStore.setState({
          detailStates: new Map([['span-b', DetailState.forDetailPanelMode('sidepanel')]]),
        });

        // Reload with span-b still present plus span-c added
        const spanC = makeSpan({ spanID: 'span-c' });
        const refreshed = makeTrace('same', [spanA, spanB, spanC]);
        useTraceTimelineStore.getState().setTrace(refreshed);

        expect(useTraceTimelineStore.getState().detailStates.has('span-b')).toBe(true);
      });

      it('is a no-op when traceID and spans reference are identical', () => {
        const spans = [makeSpan({ spanID: 'span-1' })];
        const trace = makeTrace('same', spans);
        useTraceTimelineStore.getState().setTrace(trace);
        useTraceTimelineStore.setState({
          collapsedSpanIDs: new Set(['span-x']),
        });
        vi.mocked(filterSpans).mockClear();
        useTraceTimelineStore.getState().setTrace(trace, 'myFind');
        expect(filterSpans).not.toHaveBeenCalled();
        expect(useTraceTimelineStore.getState().collapsedSpanIDs.has('span-x')).toBe(true);
      });

      it('does not recompute find-focus on same-ID reload when spans change and uiFind is provided', () => {
        vi.mocked(filterSpans).mockReturnValue(new Set(['span-1']));
        vi.mocked(spanAncestorIds).mockReturnValue([]);
        const spans1 = [makeSpan({ spanID: 'span-1' })];
        const trace1 = makeTrace('t1', spans1);
        useTraceTimelineStore.getState().setTrace(trace1, 'myFind');

        expect(useTraceTimelineStore.getState().shouldScrollToFirstUiFindMatch).toBe(true);
        useTraceTimelineStore.getState().clearShouldScrollToFirstUiFindMatch();
        useTraceTimelineStore.setState({ collapsedSpanIDs: new Set(['span-x']) });
        const stateBeforeReload = useTraceTimelineStore.getState();

        vi.mocked(filterSpans).mockClear();
        vi.mocked(filterSpans).mockReturnValue(new Set(['span-1', 'span-2']));
        const spans2 = [makeSpan({ spanID: 'span-1' }), makeSpan({ spanID: 'span-2' })];
        const trace2 = makeTrace('t1', spans2);
        useTraceTimelineStore.getState().setTrace(trace2, 'myFind');

        const state = useTraceTimelineStore.getState();
        expect(filterSpans).not.toHaveBeenCalled();
        expect(state.traceSpans).toBe(spans2);
        expect(state.collapsedSpanIDs).toBe(stateBeforeReload.collapsedSpanIDs);
        expect(state.detailStates).toBe(stateBeforeReload.detailStates);
        expect(state.shouldScrollToFirstUiFindMatch).toBe(false);
      });

      it('same-ID reload with uiFind keeps manual collapses and does not scroll', () => {
        vi.mocked(spanAncestorIds).mockReturnValue([]);
        const root = makeSpan({ spanID: 'root', hasChildren: true });
        const spans1 = [root, makeSpan({ spanID: 'child-1' })];
        useTraceTimelineStore.getState().setTrace(makeTrace('t1', spans1), new Set(['child-1']));
        useTraceTimelineStore.getState().clearShouldScrollToFirstUiFindMatch();
        useTraceTimelineStore.setState({ collapsedSpanIDs: new Set(['root']) });
        const stateBeforeReload = useTraceTimelineStore.getState();

        const spans2 = [...spans1, makeSpan({ spanID: 'child-2' })];
        useTraceTimelineStore.getState().setTrace(makeTrace('t1', spans2), new Set(['child-1', 'child-2']));

        const state = useTraceTimelineStore.getState();
        expect(state.traceSpans).toBe(spans2);
        expect(state.collapsedSpanIDs).toBe(stateBeforeReload.collapsedSpanIDs);
        expect(state.collapsedSpanIDs.has('root')).toBe(true);
        expect(state.shouldScrollToFirstUiFindMatch).toBe(false);
      });

      it('treats opening the same trace after clearTrace as an open that focuses the matches', () => {
        vi.mocked(spanAncestorIds).mockReturnValue([]);
        const spans = [makeSpan({ spanID: 'span-1' })];
        useTraceTimelineStore.getState().setTrace(makeTrace('t1', spans), new Set(['span-1']));
        useTraceTimelineStore.getState().clearShouldScrollToFirstUiFindMatch();
        useTraceTimelineStore.setState({ collapsedSpanIDs: new Set(['span-x']) });

        useTraceTimelineStore.getState().clearTrace();
        useTraceTimelineStore.getState().setTrace(makeTrace('t1', [...spans]), new Set(['span-1']));

        const state = useTraceTimelineStore.getState();
        expect(state.collapsedSpanIDs.has('span-x')).toBe(false);
        expect(state.shouldScrollToFirstUiFindMatch).toBe(true);
      });

      it('clearTrace forgets the trace and its interaction state but keeps the span filter', () => {
        const spanFilter = withHiddenServices(EMPTY_SPAN_FILTER, new Set(['service']));
        useTraceTimelineStore.getState().setTrace(makeTrace('t1', [makeSpan({ spanID: 'span-1' })]));
        useTraceTimelineStore.setState({
          collapsedSpanIDs: new Set(['span-1']),
          detailStates: new Map([['span-1', new DetailState()]]),
          shouldScrollToFirstUiFindMatch: true,
          spanFilter,
        });

        useTraceTimelineStore.getState().clearTrace();

        const state = useTraceTimelineStore.getState();
        expect(state.traceID).toBeNull();
        expect(state.traceSpans).toBeNull();
        expect(state.collapsedSpanIDs.size).toBe(0);
        expect(state.detailStates.size).toBe(0);
        expect(state.shouldScrollToFirstUiFindMatch).toBe(false);
        expect(state.spanFilter).toBe(spanFilter);
      });

      it.each(['inline', 'sidepanel'] as const)(
        'keeps a matching child arriving on same-ID reload without a row in %s mode',
        async detailPanelMode => {
          const actualFilter = await vi.importActual<typeof import('../../../utils/filter-spans')>(
            '../../../utils/filter-spans'
          );
          const actualAncestors = await vi.importActual<typeof import('../../../utils/span-ancestor-ids')>(
            '../../../utils/span-ancestor-ids'
          );
          vi.mocked(filterSpans).mockImplementation(actualFilter.default);
          vi.mocked(spanAncestorIds).mockImplementation(actualAncestors.default);
          const attributes = { entries: () => [] };
          const resource = { serviceName: 'service', attributes };
          const root = makeSpan({ spanID: 'root', name: 'root', hasChildren: true, attributes, resource });
          const parent = makeSpan({
            spanID: 'parent',
            name: 'parent',
            hasChildren: true,
            parentSpan: root,
            attributes,
            resource,
          });
          const existing = makeSpan({
            spanID: 'existing',
            name: 'existing',
            parentSpan: parent,
            attributes,
            resource,
          });
          const arrived = makeSpan({
            spanID: 'arrived',
            name: 'late-match',
            parentSpan: parent,
            attributes,
            resource,
          });
          useDisplayedLayoutStore.setState({ detailPanelMode, spanNameColumnWidth: 0.5 });
          useTraceTimelineStore
            .getState()
            .setTrace(makeTrace('same', [root, parent, existing]), 'late-match');
          expect(useTraceTimelineStore.getState().collapsedSpanIDs.has('root')).toBe(true);
          expect(useTraceTimelineStore.getState().collapsedSpanIDs.has('parent')).toBe(true);
          expect(useTraceTimelineStore.getState().detailStates.size).toBe(0);
          useTraceTimelineStore.getState().clearShouldScrollToFirstUiFindMatch();
          useTraceTimelineStore
            .getState()
            .setSpanFilter(withHiddenServices(EMPTY_SPAN_FILTER, new Set(['other-service'])));

          useTraceTimelineStore
            .getState()
            .setTrace(makeTrace('same', [root, parent, existing, arrived]), 'late-match');

          const state = useTraceTimelineStore.getState();
          expect(state.collapsedSpanIDs.has('root')).toBe(true);
          expect(state.collapsedSpanIDs.has('parent')).toBe(true);
          expect(state.detailStates.size).toBe(0);
          expect(state.detailStates.has('arrived')).toBe(false);
          expect(state.shouldScrollToFirstUiFindMatch).toBe(false);
          expect(hiddenServices(state.spanFilter)).toEqual(new Set(['other-service']));
          expect(useDisplayedLayoutStore.getState().detailPanelMode).toBe(detailPanelMode);
          expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBe(0.5);
        }
      );

      it('applies uiFind filter when provided', () => {
        vi.mocked(filterSpans).mockReturnValue(new Set(['span-1']));
        vi.mocked(spanAncestorIds).mockReturnValue([]);
        useTraceTimelineStore.getState().setTrace(makeTrace('t1'), 'myFind');
        expect(useTraceTimelineStore.getState().shouldScrollToFirstUiFindMatch).toBe(true);
      });

      it('focuses a given set of matches without searching the spans again', () => {
        vi.mocked(filterSpans).mockClear();
        vi.mocked(spanAncestorIds).mockReturnValue([]);
        useTraceTimelineStore.getState().setTrace(makeTrace('t1'), new Set(['span-1']));
        expect(filterSpans).not.toHaveBeenCalled();
        expect(useTraceTimelineStore.getState().detailStates.has('span-1')).toBe(true);
        expect(useTraceTimelineStore.getState().shouldScrollToFirstUiFindMatch).toBe(true);
      });

      it('trims uiFind detailStates to one entry when in side-panel mode', () => {
        vi.mocked(filterSpans).mockReturnValue(new Set(['span-a', 'span-b']));
        vi.mocked(spanAncestorIds).mockReturnValue([]);
        const trace = makeTrace('t1', [makeSpan({ spanID: 'span-a' }), makeSpan({ spanID: 'span-b' })]);
        useDisplayedLayoutStore.setState({ detailPanelMode: 'sidepanel' });
        useTraceTimelineStore.getState().setTrace(trace, 'myFind');
        const s = useTraceTimelineStore.getState();
        expect(s.detailStates.size).toBe(1);
        expect(s.detailStates.has('span-a')).toBe(true);
        expect(s.detailStates.get('span-a')!.isAttributesOpen).toBe(true);
      });
    });

    describe('childrenToggle', () => {
      it('adds spanID to collapsedSpanIDs when not present', () => {
        useTraceTimelineStore.getState().childrenToggle('span-a');
        expect(useTraceTimelineStore.getState().collapsedSpanIDs.has('span-a')).toBe(true);
      });

      it('removes spanID from collapsedSpanIDs when already present', () => {
        useTraceTimelineStore.setState({ collapsedSpanIDs: new Set(['span-a']) });
        useTraceTimelineStore.getState().childrenToggle('span-a');
        expect(useTraceTimelineStore.getState().collapsedSpanIDs.has('span-a')).toBe(false);
      });

      it('replaces the set on each toggle and leaves earlier sets unchanged', () => {
        const initial = useTraceTimelineStore.getState().collapsedSpanIDs;
        useTraceTimelineStore.getState().childrenToggle('span-a');
        const toggled = useTraceTimelineStore.getState().collapsedSpanIDs;
        useTraceTimelineStore.getState().childrenToggle('span-a');
        expect(initial).toEqual(new Set());
        expect(toggled).toEqual(new Set(['span-a']));
        expect(useTraceTimelineStore.getState().collapsedSpanIDs).toEqual(new Set());
      });
    });

    describe('expandAll', () => {
      it('keeps an empty collapsed set empty', () => {
        useTraceTimelineStore.getState().expandAll();
        expect(useTraceTimelineStore.getState().collapsedSpanIDs).toEqual(new Set());
      });
      it('clears all collapsed children', () => {
        useTraceTimelineStore.setState({ collapsedSpanIDs: new Set(['a', 'b', 'c']) });
        useTraceTimelineStore.getState().expandAll();
        expect(useTraceTimelineStore.getState().collapsedSpanIDs.size).toBe(0);
      });
    });

    describe('expandOne', () => {
      it('expands the shallowest collapsed parent level', () => {
        const spans = [
          makeSpan({ spanID: 'root', depth: 0, hasChildren: true }),
          makeSpan({ spanID: 'child-parent', depth: 1, hasChildren: true }),
          makeSpan({ spanID: 'leaf', depth: 2 }),
        ];
        useTraceTimelineStore.setState({ collapsedSpanIDs: new Set(['root', 'child-parent']) });
        useTraceTimelineStore.getState().expandOne(spans);
        const { collapsedSpanIDs } = useTraceTimelineStore.getState();
        expect(collapsedSpanIDs.has('root')).toBe(false);
        expect(collapsedSpanIDs.has('child-parent')).toBe(true);
      });

      it('expands each level on successive calls', () => {
        const spans = [
          makeSpan({ spanID: 'root', depth: 0, hasChildren: true }),
          makeSpan({ spanID: 'child-parent', depth: 1, hasChildren: true }),
          makeSpan({ spanID: 'leaf', depth: 2 }),
        ];
        useTraceTimelineStore.setState({ collapsedSpanIDs: new Set(['root', 'child-parent']) });
        useTraceTimelineStore.getState().expandOne(spans);
        useTraceTimelineStore.getState().expandOne(spans);
        expect(useTraceTimelineStore.getState().collapsedSpanIDs.size).toBe(0);
      });

      it('skips a collapsed span that draws no children', () => {
        const spans = [
          makeSpan({ spanID: 'root', depth: 0, hasChildren: true }),
          makeSpan({ spanID: 'childless', depth: 1, hasChildren: false }),
        ];
        const collapsedSpanIDs = new Set(['childless']);
        useTraceTimelineStore.setState({ collapsedSpanIDs });
        useTraceTimelineStore.getState().expandOne(spans);
        expect(useTraceTimelineStore.getState().collapsedSpanIDs).toBe(collapsedSpanIDs);
      });

      it('is a no-op when nothing is collapsed', () => {
        const spans = [makeSpan({ spanID: 'root', depth: 0, hasChildren: true })];
        const stateBefore = useTraceTimelineStore.getState();
        useTraceTimelineStore.getState().expandOne(spans);
        expect(useTraceTimelineStore.getState()).toBe(stateBefore);
      });
    });

    describe('collapseAll', () => {
      it('hides all parent spans', () => {
        const spans = [makeSpan({ spanID: 'parent', hasChildren: true }), makeSpan({ spanID: 'child' })];
        useTraceTimelineStore.getState().collapseAll(spans);
        expect(useTraceTimelineStore.getState().collapsedSpanIDs.has('parent')).toBe(true);
        expect(useTraceTimelineStore.getState().collapsedSpanIDs.has('child')).toBe(false);
      });

      it('is a no-op when all parents are already collapsed', () => {
        const spans = [makeSpan({ spanID: 'parent', hasChildren: true })];
        useTraceTimelineStore.setState({ collapsedSpanIDs: new Set(['parent']) });
        useTraceTimelineStore.getState().collapseAll(spans);
        expect(useTraceTimelineStore.getState().collapsedSpanIDs.has('parent')).toBe(true);
      });

      it('collapses when the collapsed set has one ID per parent but the wrong IDs', () => {
        const spans = [
          makeSpan({ spanID: 'parent-a', hasChildren: true }),
          makeSpan({ spanID: 'parent-b', hasChildren: true }),
          makeSpan({ spanID: 'child' }),
        ];
        useTraceTimelineStore.setState({ collapsedSpanIDs: new Set(['parent-a', 'stray']) });
        useTraceTimelineStore.getState().collapseAll(spans);
        expect(useTraceTimelineStore.getState().collapsedSpanIDs).toEqual(
          new Set(['parent-a', 'stray', 'parent-b'])
        );
      });

      it('keeps the collapse state of spans that are not among the targets', () => {
        const spans = [
          makeSpan({ spanID: 'visible-parent', hasChildren: true }),
          makeSpan({ spanID: 'visible-child' }),
        ];
        useTraceTimelineStore.setState({ collapsedSpanIDs: new Set(['hidden-parent']) });
        useTraceTimelineStore.getState().collapseAll(spans);
        expect(useTraceTimelineStore.getState().collapsedSpanIDs).toEqual(
          new Set(['hidden-parent', 'visible-parent'])
        );
      });
    });

    describe('collapseOne', () => {
      it('spends no click on a filtered-out level when the targets come from the lifted tree', () => {
        const span = (spanID: string, depth: number) => ({ spanID, depth, status: {} });
        const root = span('root', 0);
        const filteredOutSpan = span('filtered-out', 1);
        const lifted = span('lifted', 2);
        const leaf = span('leaf', 3);
        const targets = collapseTargets(
          [root, filteredOutSpan, lifted, leaf] as unknown as IOtelSpan[],
          new Set(['filtered-out']),
          'lift'
        );
        useTraceTimelineStore.getState().collapseOne(targets);
        expect([...useTraceTimelineStore.getState().collapsedSpanIDs]).toEqual(['lifted']);
        useTraceTimelineStore.getState().collapseOne(targets);
        expect([...useTraceTimelineStore.getState().collapsedSpanIDs].sort()).toEqual(['lifted', 'root']);
        useTraceTimelineStore.getState().collapseOne(targets);
        expect(useTraceTimelineStore.getState().collapsedSpanIDs.size).toBe(2);
        useTraceTimelineStore.getState().expandOne(targets);
        expect([...useTraceTimelineStore.getState().collapsedSpanIDs]).toEqual(['lifted']);
        // A collapse recorded on the filtered-out span has no row and is left alone.
        useTraceTimelineStore.setState({ collapsedSpanIDs: new Set(['filtered-out', 'lifted']) });
        useTraceTimelineStore.getState().expandOne(targets);
        expect([...useTraceTimelineStore.getState().collapsedSpanIDs]).toEqual(['filtered-out']);
      });

      it('collapses only the deepest uncollapsed parent level', () => {
        const spans = [
          makeSpan({ spanID: 'root', depth: 0, hasChildren: true }),
          makeSpan({ spanID: 'child-parent', depth: 1, hasChildren: true }),
          makeSpan({ spanID: 'leaf', depth: 2 }),
        ];
        useTraceTimelineStore.getState().collapseOne(spans);
        const { collapsedSpanIDs } = useTraceTimelineStore.getState();
        expect(collapsedSpanIDs.has('child-parent')).toBe(true);
        expect(collapsedSpanIDs.has('root')).toBe(false);
        expect(collapsedSpanIDs.has('leaf')).toBe(false);
      });

      it('collapses the next shallower level on a successive call', () => {
        const spans = [
          makeSpan({ spanID: 'root', depth: 0, hasChildren: true }),
          makeSpan({ spanID: 'child-parent', depth: 1, hasChildren: true }),
          makeSpan({ spanID: 'leaf', depth: 2 }),
        ];
        useTraceTimelineStore.getState().collapseOne(spans);
        useTraceTimelineStore.getState().collapseOne(spans);
        const { collapsedSpanIDs } = useTraceTimelineStore.getState();
        expect(collapsedSpanIDs.has('child-parent')).toBe(true);
        expect(collapsedSpanIDs.has('root')).toBe(true);
        expect(collapsedSpanIDs.has('leaf')).toBe(false);
      });

      it('is a no-op when all parents are already collapsed', () => {
        const spans = [
          makeSpan({ spanID: 'root', depth: 0, hasChildren: true }),
          makeSpan({ spanID: 'child-parent', depth: 1, hasChildren: true }),
        ];
        useTraceTimelineStore.setState({
          collapsedSpanIDs: new Set(['root', 'child-parent']),
        });
        const stateBefore = useTraceTimelineStore.getState();
        useTraceTimelineStore.getState().collapseOne(spans);
        expect(useTraceTimelineStore.getState()).toBe(stateBefore);
      });

      it('collapses when the collapsed set has one ID per parent but the wrong IDs', () => {
        const spans = [
          makeSpan({ spanID: 'root', depth: 0, hasChildren: true }),
          makeSpan({ spanID: 'child-parent', depth: 1, hasChildren: true }),
          makeSpan({ spanID: 'leaf', depth: 2 }),
        ];
        useTraceTimelineStore.setState({ collapsedSpanIDs: new Set(['root', 'stray']) });
        useTraceTimelineStore.getState().collapseOne(spans);
        expect(useTraceTimelineStore.getState().collapsedSpanIDs.has('child-parent')).toBe(true);
      });
    });

    describe('expand and collapse on a tree with sibling parents', () => {
      // 0
      // - 1
      // --- 2
      // - 3
      // --- 4
      // - 5
      const spans = [
        makeSpan({ spanID: '0', depth: 0, hasChildren: true }),
        makeSpan({ spanID: '1', depth: 1, hasChildren: true }),
        makeSpan({ spanID: '2', depth: 2 }),
        makeSpan({ spanID: '3', depth: 1, hasChildren: true }),
        makeSpan({ spanID: '4', depth: 2 }),
        makeSpan({ spanID: '5', depth: 1 }),
      ];
      const allCollapsed = ['0', '1', '3'];

      it.each([
        ['expandOne', allCollapsed, ['1', '3']],
        ['expandOne', ['1'], []],
        ['collapseOne', allCollapsed, allCollapsed],
        ['collapseOne', [], ['1', '3']],
        ['collapseOne', ['1'], ['1', '3']],
      ] as const)('%s turns collapsed %j into %j', (action, initial, expected) => {
        useTraceTimelineStore.setState({ collapsedSpanIDs: new Set(initial) });
        useTraceTimelineStore.getState()[action](spans);
        expect(useTraceTimelineStore.getState().collapsedSpanIDs).toEqual(new Set(expected));
      });
    });

    describe('detailToggle', () => {
      it('adds a DetailState for the span in inline mode', () => {
        useTraceTimelineStore.getState().detailToggle('span-a');
        expect(useTraceTimelineStore.getState().detailStates.has('span-a')).toBe(true);
      });

      it('removes an existing DetailState for the span in inline mode', () => {
        useTraceTimelineStore.setState({ detailStates: new Map([['span-a', new DetailState()]]) });
        useTraceTimelineStore.getState().detailToggle('span-a');
        expect(useTraceTimelineStore.getState().detailStates.has('span-a')).toBe(false);
      });

      it('replaces detailStates with a single entry in sidepanel mode', () => {
        useDisplayedLayoutStore.setState({ detailPanelMode: 'sidepanel' });
        useTraceTimelineStore.setState({
          detailStates: new Map([['span-x', new DetailState()]]),
        });
        useTraceTimelineStore.getState().detailToggle('span-y');
        const { detailStates } = useTraceTimelineStore.getState();
        expect(detailStates.size).toBe(1);
        expect(detailStates.has('span-y')).toBe(true);
      });

      it('clears detailStates when toggling an already-open span in sidepanel mode', () => {
        useDisplayedLayoutStore.setState({ detailPanelMode: 'sidepanel' });
        useTraceTimelineStore.setState({
          detailStates: new Map([['span-a', new DetailState()]]),
        });
        useTraceTimelineStore.getState().detailToggle('span-a');
        expect(useTraceTimelineStore.getState().detailStates.size).toBe(0);
      });

      it('opens a span with attributes and resource expanded in sidepanel mode', () => {
        useDisplayedLayoutStore.setState({ detailPanelMode: 'sidepanel' });
        useTraceTimelineStore.getState().detailToggle('span-a');
        const detailState = useTraceTimelineStore.getState().detailStates.get('span-a')!;
        expect(detailState.isAttributesOpen).toBe(true);
        expect(detailState.isResourceOpen).toBe(true);
      });

      it('replaces the map on each inline toggle and leaves earlier maps unchanged', () => {
        const initial = useTraceTimelineStore.getState().detailStates;
        useTraceTimelineStore.getState().detailToggle('span-a');
        const toggled = useTraceTimelineStore.getState().detailStates;
        useTraceTimelineStore.getState().detailToggle('span-a');
        expect(initial).toEqual(new Map());
        expect(toggled).toEqual(new Map([['span-a', new DetailState()]]));
        expect(useTraceTimelineStore.getState().detailStates).toEqual(new Map());
      });
    });

    describe('detail subsection toggles', () => {
      it('detailTagsToggle creates and toggles attributes', () => {
        useTraceTimelineStore.getState().detailTagsToggle('span-a');
        expect(useTraceTimelineStore.getState().detailStates.get('span-a')!.isAttributesOpen).toBe(true);
        useTraceTimelineStore.getState().detailTagsToggle('span-a');
        expect(useTraceTimelineStore.getState().detailStates.get('span-a')!.isAttributesOpen).toBe(false);
      });

      it('detailProcessToggle creates and toggles resource', () => {
        useTraceTimelineStore.getState().detailProcessToggle('span-a');
        expect(useTraceTimelineStore.getState().detailStates.get('span-a')!.isResourceOpen).toBe(true);
      });

      it('detailWarningsToggle creates and toggles warnings', () => {
        useTraceTimelineStore.getState().detailWarningsToggle('span-a');
        expect(useTraceTimelineStore.getState().detailStates.get('span-a')!.isWarningsOpen).toBe(true);
      });

      it('detailSpanFieldsToggle creates and toggles the span fields', () => {
        useTraceTimelineStore.getState().detailSpanFieldsToggle('span-a');
        expect(useTraceTimelineStore.getState().detailStates.get('span-a')!.isSpanFieldsOpen).toBe(true);
      });

      it('detailScopeToggle creates and toggles the scope', () => {
        useTraceTimelineStore.getState().detailScopeToggle('span-a');
        expect(useTraceTimelineStore.getState().detailStates.get('span-a')!.isScopeOpen).toBe(true);
      });

      it('starts an unknown span from side-panel defaults in sidepanel mode', () => {
        useDisplayedLayoutStore.setState({ detailPanelMode: 'sidepanel' });
        useTraceTimelineStore.getState().detailTagsToggle('span-a');
        const detailState = useTraceTimelineStore.getState().detailStates.get('span-a')!;
        // Toggled from the side-panel default (open); resource keeps that default.
        expect(detailState.isAttributesOpen).toBe(false);
        expect(detailState.isResourceOpen).toBe(true);
      });

      it.each([
        ['detailTagsToggle', 'toggleTags'],
        ['detailProcessToggle', 'toggleProcess'],
        ['detailWarningsToggle', 'toggleWarnings'],
        ['detailSpanFieldsToggle', 'toggleSpanFields'],
        ['detailScopeToggle', 'toggleScope'],
      ] as const)('%s toggles an open detail both ways without changing earlier states', (action, toggle) => {
        useTraceTimelineStore.getState().detailToggle('span-a');
        const initial = useTraceTimelineStore.getState().detailStates;
        useTraceTimelineStore.getState()[action]('span-a');
        const toggled = useTraceTimelineStore.getState().detailStates;
        useTraceTimelineStore.getState()[action]('span-a');
        expect(initial.get('span-a')).toEqual(new DetailState());
        expect(toggled.get('span-a')).toEqual(new DetailState()[toggle]());
        expect(useTraceTimelineStore.getState().detailStates.get('span-a')).toEqual(new DetailState());
      });
    });

    describe('detailLogItemToggle', () => {
      it('opens a log item and persists to detailStates', () => {
        const logItem = {} as any;
        useTraceTimelineStore.getState().detailLogItemToggle('span-a', logItem);
        expect(
          useTraceTimelineStore.getState().detailStates.get('span-a')!.events.openedItems.has(logItem)
        ).toBe(true);
      });

      it("keeps another span's detail entry when toggling a log item", () => {
        const logItem = {} as any;
        useTraceTimelineStore.getState().detailToggle('span-a');
        useTraceTimelineStore.getState().detailToggle('span-b');
        const otherDetail = useTraceTimelineStore.getState().detailStates.get('span-b');
        useTraceTimelineStore.getState().detailLogItemToggle('span-a', logItem);
        expect(useTraceTimelineStore.getState().detailStates.get('span-a')).toEqual(
          new DetailState().toggleLogItem(logItem)
        );
        expect(useTraceTimelineStore.getState().detailStates.get('span-b')).toBe(otherDetail);
      });
    });

    describe('detailTabSelect', () => {
      it('records the chosen tab of an open detail and leaves the earlier map unchanged', () => {
        useTraceTimelineStore.getState().detailToggle('span-a');
        const initialDetailStates = useTraceTimelineStore.getState().detailStates;
        useTraceTimelineStore.getState().detailTabSelect('span-a', 'events');
        expect(initialDetailStates.get('span-a')).toEqual(new DetailState());
        expect(useTraceTimelineStore.getState().detailStates.get('span-a')).toEqual(
          new DetailState().selectTab('events')
        );
      });

      it('creates the detail state of a span that has none, from the defaults of the panel mode', () => {
        useDisplayedLayoutStore.setState({ detailPanelMode: 'sidepanel' });
        useTraceTimelineStore.getState().detailTabSelect('span-a', 'links');
        expect(useTraceTimelineStore.getState().detailStates).toEqual(
          new Map([['span-a', DetailState.forDetailPanelMode('sidepanel').selectTab('links')]])
        );
      });

      it("keeps another span's detail entry when a tab is chosen", () => {
        useTraceTimelineStore.getState().detailToggle('span-a');
        useTraceTimelineStore.getState().detailToggle('span-b');
        useTraceTimelineStore.getState().detailTabSelect('span-b', 'links');
        const otherDetail = useTraceTimelineStore.getState().detailStates.get('span-b');
        useTraceTimelineStore.getState().detailTabSelect('span-a', 'events');
        expect(useTraceTimelineStore.getState().detailStates.get('span-b')).toBe(otherDetail);
        expect(otherDetail!.selectedTabKey).toBe('links');
      });
    });

    describe('clearShouldScrollToFirstUiFindMatch', () => {
      it('sets flag to false when it is true', () => {
        useTraceTimelineStore.setState({ shouldScrollToFirstUiFindMatch: true });
        useTraceTimelineStore.getState().clearShouldScrollToFirstUiFindMatch();
        expect(useTraceTimelineStore.getState().shouldScrollToFirstUiFindMatch).toBe(false);
      });

      it('is a no-op when flag is already false', () => {
        const stateBefore = useTraceTimelineStore.getState();
        useTraceTimelineStore.getState().clearShouldScrollToFirstUiFindMatch();
        expect(useTraceTimelineStore.getState()).toBe(stateBefore);
      });
    });

    describe('setSpanFilter', () => {
      it('stores the filter as given', () => {
        const filter = withHiddenServices(EMPTY_SPAN_FILTER, new Set(['svc-a', 'svc-b']));
        useTraceTimelineStore.getState().setSpanFilter(filter);
        expect(useTraceTimelineStore.getState().spanFilter).toBe(filter);
      });
    });

    describe('focusUiFindMatches', () => {
      it.each(['', null, undefined])('is a no-op when uiFind is %s', uiFind => {
        const stateBefore = useTraceTimelineStore.getState();
        useTraceTimelineStore.getState().focusUiFindMatches(makeTrace(), uiFind);
        expect(useTraceTimelineStore.getState()).toBe(stateBefore);
      });

      it('updates collapsedSpanIDs, detailStates, shouldScrollToFirstUiFindMatch', () => {
        vi.mocked(filterSpans).mockReturnValue(new Set(['span-1']));
        vi.mocked(spanAncestorIds).mockReturnValue([]);
        useTraceTimelineStore.getState().focusUiFindMatches(makeTrace(), 'myFind');
        const s = useTraceTimelineStore.getState();
        expect(s.shouldScrollToFirstUiFindMatch).toBe(true);
        expect(s.detailStates.has('span-1')).toBe(true);
      });

      it('is a no-op when the match set is empty', () => {
        const stateBefore = useTraceTimelineStore.getState();
        useTraceTimelineStore.getState().focusUiFindMatches(makeTrace(), new Set());
        expect(useTraceTimelineStore.getState()).toBe(stateBefore);
      });

      it('focuses a match set without matching the text again', () => {
        vi.mocked(spanAncestorIds).mockReturnValue([]);
        const trace = makeTrace('t1', [makeSpan({ spanID: 'span-a' }), makeSpan({ spanID: 'span-b' })]);
        useTraceTimelineStore.getState().focusUiFindMatches(trace, new Set(['span-b']));
        const s = useTraceTimelineStore.getState();
        expect(filterSpans).not.toHaveBeenCalled();
        expect(s.detailStates.has('span-b')).toBe(true);
        expect(s.detailStates.has('span-a')).toBe(false);
        expect(s.shouldScrollToFirstUiFindMatch).toBe(true);
      });

      it('keeps only the first match in detailStates when in side-panel mode', () => {
        vi.mocked(filterSpans).mockReturnValue(new Set(['span-a', 'span-b']));
        vi.mocked(spanAncestorIds).mockReturnValue([]);
        const trace = makeTrace('t1', [makeSpan({ spanID: 'span-a' }), makeSpan({ spanID: 'span-b' })]);
        useDisplayedLayoutStore.setState({ detailPanelMode: 'sidepanel' });
        useTraceTimelineStore.getState().focusUiFindMatches(trace, 'myFind');
        const s = useTraceTimelineStore.getState();
        expect(s.detailStates.size).toBe(1);
        expect(s.detailStates.has('span-a')).toBe(true);
        expect(s.detailStates.has('span-b')).toBe(false);
        expect(s.detailStates.get('span-a')!.isAttributesOpen).toBe(true);
      });
    });
  });
});

describe('calculateFocusedFindRowStates', () => {
  beforeEach(() => {
    vi.mocked(filterSpans).mockReset();
    vi.mocked(spanAncestorIds).mockReset();
  });

  it('expands every match ancestor and keeps unrelated parents collapsed', () => {
    const spans = Array.from({ length: 30 }, (_, index) =>
      makeSpan({ spanID: String(index), hasChildren: index % 3 !== 2 })
    );
    const ancestors: Record<string, string[]> = {
      '5': ['0', '3', '4'],
      '10': ['0', '3', '4', '5', '8', '9'],
      '15': ['0', '3', '13', '14'],
    };
    const matches = new Set(['5', '10', '15']);
    const expanded = new Set(Object.values(ancestors).flat());
    vi.mocked(filterSpans).mockReturnValue(matches);
    vi.mocked(spanAncestorIds).mockImplementation(span => ancestors[span!.spanID]);
    const result = calculateFocusedFindRowStates('find', spans);
    expect(filterSpans).toHaveBeenCalledWith('find', spans);
    spans.forEach(span => {
      expect(result.collapsedSpanIDs.has(span.spanID)).toBe(span.hasChildren && !expanded.has(span.spanID));
      expect(result.detailStates.has(span.spanID)).toBe(matches.has(span.spanID));
    });
    expect(result.shouldScrollToFirstUiFindMatch).toBe(true);
  });

  it('only collapses parent spans (hasChildren=true) when no match', () => {
    vi.mocked(filterSpans).mockReturnValue(new Set());
    vi.mocked(spanAncestorIds).mockReturnValue([]);
    const spans = [makeSpan({ spanID: 'parent', hasChildren: true }), makeSpan({ spanID: 'leaf' })];
    const result = calculateFocusedFindRowStates('noMatch', spans);
    // Only the parent should be in collapsedSpanIDs, not the leaf.
    expect(result.collapsedSpanIDs.has('parent')).toBe(true);
    expect(result.collapsedSpanIDs.has('leaf')).toBe(false);
    expect(result.detailStates.size).toBe(0);
    expect(result.shouldScrollToFirstUiFindMatch).toBe(false);
  });

  it('expands ancestors of matching spans and scrolls to first match', () => {
    vi.mocked(filterSpans).mockReturnValue(new Set(['leaf']));
    vi.mocked(spanAncestorIds).mockReturnValue(['root']);
    const spans = [makeSpan({ spanID: 'root', hasChildren: true }), makeSpan({ spanID: 'leaf' })];
    const result = calculateFocusedFindRowStates('find', spans);
    expect(result.shouldScrollToFirstUiFindMatch).toBe(true);
    expect(result.detailStates.has('leaf')).toBe(true);
    expect(result.collapsedSpanIDs.has('root')).toBe(false);
  });

  it('ignores matched IDs that are not present in spans (no detailStates, no scroll flag)', () => {
    vi.mocked(filterSpans).mockReturnValue(new Set(['unknown-id']));
    vi.mocked(spanAncestorIds).mockReturnValue([]);
    const spans = [makeSpan({ spanID: 'only-span' })];
    const result = calculateFocusedFindRowStates('find', spans);
    expect(result.detailStates.size).toBe(0);
    expect(result.shouldScrollToFirstUiFindMatch).toBe(false);
  });

  it('allows multiple detailStates in inline mode when several spans match', () => {
    vi.mocked(filterSpans).mockReturnValue(new Set(['a', 'b']));
    vi.mocked(spanAncestorIds).mockReturnValue([]);
    const spans = [makeSpan({ spanID: 'a' }), makeSpan({ spanID: 'b' })];
    const result = calculateFocusedFindRowStates('find', spans);
    expect(result.detailStates.size).toBe(2);
    expect(result.shouldScrollToFirstUiFindMatch).toBe(true);
  });
});

describe('getSelectedSpanID', () => {
  it('returns null when detailStates is empty', () => {
    expect(getSelectedSpanID(new Map())).toBeNull();
  });

  it('returns the first key when detailStates has entries', () => {
    const map = new Map([
      ['span-a', new DetailState()],
      ['span-b', new DetailState()],
    ]);
    expect(getSelectedSpanID(map)).toBe('span-a');
  });
});

describe('layout preference hydration with storage blocked', () => {
  beforeEach(() => {
    vi.mocked(getConfig).mockReturnValue({} as ReturnType<typeof getConfig>);
    resetLayoutStores();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns the defaults when reading is blocked', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('SecurityError');
    });
    const state = await rehydrateLayoutPrefs();
    expect(state.spanNameColumnWidth).toBe(0.25);
    expect(state.timelineBarsVisible).toBe(true);
    expect(state.detailPanelMode).toBe('inline');
    expect(state.sidePanelWidth).toBeCloseTo(0.375);
    expect(state.attributeColumns).toEqual([]);
    expect(state.attributeColumnWidths).toEqual({});
  });

  it('keeps the old keys until the migrated preferences are saved', async () => {
    localStorage.setItem('spanNameColumnWidth', '0.4');
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('QuotaExceededError');
    });
    const state = await rehydrateLayoutPrefs();
    expect(state.spanNameColumnWidth).toBeCloseTo(0.4);
    expect(localStorage.getItem('jaeger.layout')).toBeNull();
    expect(localStorage.getItem('spanNameColumnWidth')).toBe('0.4');

    setItem.mockRestore();
    await rehydrateLayoutPrefs();
    expect(JSON.parse(localStorage.getItem('jaeger.layout')!).state).toEqual({ spanNameColumnWidth: 0.4 });
    expect(localStorage.getItem('spanNameColumnWidth')).toBeNull();
  });

  it('keeps the width setters working when writing is blocked', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('QuotaExceededError');
    });
    expect(() => useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.4)).not.toThrow();
    expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.4);
  });

  it.each(['SecurityError', 'QuotaExceededError'])('keeps every setter working after %s', errorName => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage unavailable', errorName);
    });
    expect(() => {
      useDisplayedLayoutStore.getState().setSpanNameColumnWidth(0.4);
      useDisplayedLayoutStore.getState().setSidePanelWidth(0.3);
      useDisplayedLayoutStore.getState().applyDetailPanelModeToLayout('inline');
      useDisplayedLayoutStore.getState().setTimelineBarsVisible(false);
    }).not.toThrow();
    expect(useDisplayedLayoutStore.getState()).toMatchObject({
      spanNameColumnWidth: 0.4,
      sidePanelWidth: 0.3,
      detailPanelMode: 'inline',
      timelineBarsVisible: false,
    });
  });

  it('can discard an invalid value when removing storage is blocked', async () => {
    localStorage.setItem('jaeger.layout', '{broken');
    localStorage.setItem('spanNameColumnWidth', '0.4');
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('Storage unavailable', 'SecurityError');
    });
    await useSavedLayoutPrefsStore.persist.rehydrate();
    expect(useDisplayedLayoutStore.getState().spanNameColumnWidth).toBeCloseTo(0.4);
    expect(() => useSavedLayoutPrefsStore.persist.clearStorage()).not.toThrow();
  });
});
