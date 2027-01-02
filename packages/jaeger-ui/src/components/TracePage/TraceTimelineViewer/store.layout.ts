// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { create } from 'zustand';
import { persist, type PersistStorage, type StorageValue } from 'zustand/middleware';
import type { SpanDetailPanelMode } from '../../../types/config';
import getConfig from '../../../utils/config/get-config';
import storage from '../../../utils/storage';
import syncPersistedStore from '../../../utils/sync-persisted-store';
import {
  MIN_TIMELINE_COLUMN_WIDTH,
  SIDE_PANEL_WIDTH_MAX,
  SIDE_PANEL_WIDTH_MIN,
  SPAN_NAME_COLUMN_WIDTH_MAX,
  SPAN_NAME_COLUMN_WIDTH_MIN,
} from './store.constants';

function getMaxNameColumnWidth(opts: {
  detailPanelMode: string;
  timelineBarsVisible: boolean;
  sidePanelWidth: number;
}): number {
  if (opts.detailPanelMode !== 'sidepanel') {
    return SPAN_NAME_COLUMN_WIDTH_MAX;
  }
  const availableWidth = opts.timelineBarsVisible
    ? 1 - opts.sidePanelWidth - MIN_TIMELINE_COLUMN_WIDTH
    : 1 - SIDE_PANEL_WIDTH_MIN;
  return Math.min(SPAN_NAME_COLUMN_WIDTH_MAX, availableWidth);
}

// The layout settings. The displayed layout has a value for each one. The saved preferences are
// `Partial<LayoutSettings>`, in which a setting is absent until the user chooses it.
type LayoutSettings = {
  spanNameColumnWidth: number;
  sidePanelWidth: number;
  detailPanelMode: SpanDetailPanelMode;
  timelineBarsVisible: boolean;
  collapseGapsEnabled: boolean;
};

type ColumnWidths = Pick<LayoutSettings, 'spanNameColumnWidth' | 'sidePanelWidth'>;

export type LayoutUpdateOptions = {
  persist?: boolean;
};

type DisplayedLayoutStore = LayoutSettings & {
  // What the open trace takes from its URL or a heuristic in place of the saved preferences.
  overriddenLayout: Partial<Pick<LayoutSettings, 'detailPanelMode' | 'timelineBarsVisible'>>;
  // The widths to show once a temporary side panel, which may have narrowed them, is left.
  inlineWidths: ColumnWidths;
  setSpanNameColumnWidth: (width: number) => void;
  setSidePanelWidth: (width: number) => void;
  // With `persist: false` the view changes without writing to localStorage.
  applyDetailPanelModeToLayout: (mode: SpanDetailPanelMode, options?: LayoutUpdateOptions) => void;
  setTimelineBarsVisible: (visible: boolean, options?: LayoutUpdateOptions) => void;
  toggleCollapseGaps: () => void;
};

// Single namespaced localStorage key holding the JSON-serialized prefs (replaces the four raw keys).
const STORAGE_KEY = 'jaeger.layout';
const STORAGE_VERSION = 1;

// The unprefixed keys that held each preference before `jaeger.layout`.
const LEGACY_STORAGE_KEYS = {
  spanNameColumnWidth: 'spanNameColumnWidth',
  sidePanelWidth: 'sidePanelWidth',
  detailPanelMode: 'detailPanelMode',
  timelineBarsVisible: 'timelineVisible',
};

// Reads the legacy unprefixed keys into a partial LayoutSettings, or returns null when none are present.
// Used as a one-time fallback on first load before the namespaced key exists.
function readLegacyLayoutPrefs(): Partial<LayoutSettings> | null {
  const rawSpanNameColumnWidth = storage.getItem(LEGACY_STORAGE_KEYS.spanNameColumnWidth);
  const rawSidePanelWidth = storage.getItem(LEGACY_STORAGE_KEYS.sidePanelWidth);
  const rawDetailPanelMode = storage.getItem(LEGACY_STORAGE_KEYS.detailPanelMode);
  const rawTimelineVisible = storage.getItem(LEGACY_STORAGE_KEYS.timelineBarsVisible);

  if (
    rawSpanNameColumnWidth === null &&
    rawSidePanelWidth === null &&
    rawDetailPanelMode === null &&
    rawTimelineVisible === null
  ) {
    return null;
  }

  const prefs: Partial<LayoutSettings> = {};
  const parsedSpanNameColumnWidth = parseFloat(rawSpanNameColumnWidth ?? '');
  if (!Number.isNaN(parsedSpanNameColumnWidth)) {
    prefs.spanNameColumnWidth = parsedSpanNameColumnWidth;
  }
  const parsedSidePanelWidth = parseFloat(rawSidePanelWidth ?? '');
  if (!Number.isNaN(parsedSidePanelWidth)) {
    prefs.sidePanelWidth = parsedSidePanelWidth;
  }
  if (rawDetailPanelMode === 'sidepanel' || rawDetailPanelMode === 'inline') {
    prefs.detailPanelMode = rawDetailPanelMode;
  }
  if (rawTimelineVisible !== null) {
    prefs.timelineBarsVisible = rawTimelineVisible !== 'false';
  }
  return prefs;
}

// Resolves saved choices against configuration defaults and the available column widths.
function normalizeLayoutPrefs(stored: Partial<LayoutSettings>): LayoutSettings {
  const { traceTimeline } = getConfig();

  let detailPanelMode: SpanDetailPanelMode = 'inline';
  if (traceTimeline?.enableSidePanel) {
    if (stored.detailPanelMode === 'sidepanel') {
      detailPanelMode = 'sidepanel';
    } else if (traceTimeline.defaultDetailPanelMode === 'sidepanel' && stored.detailPanelMode === undefined) {
      detailPanelMode = 'sidepanel';
    }
  }

  const timelineBarsVisible = stored.timelineBarsVisible ?? true;

  let spanNameColumnWidth =
    stored.spanNameColumnWidth === undefined
      ? 0.25
      : Math.min(
          Math.max(stored.spanNameColumnWidth, SPAN_NAME_COLUMN_WIDTH_MIN),
          SPAN_NAME_COLUMN_WIDTH_MAX
        );

  const sidePanelWidthExplicit = stored.sidePanelWidth !== undefined;
  const rawSidePanelWidth = stored.sidePanelWidth ?? (1 - spanNameColumnWidth) / 2;
  let sidePanelWidth = Math.min(Math.max(rawSidePanelWidth, SIDE_PANEL_WIDTH_MIN), SIDE_PANEL_WIDTH_MAX);

  // The two stored widths must leave room for the timeline column.
  // Only applies when sidePanelWidth was explicitly stored (not derived from spanNameColumnWidth),
  // since the default formula always produces a consistent value before clamping.
  // First try resetting only sidePanelWidth. If spanNameColumnWidth is so large that even the
  // minimum side-panel width leaves no room (sum still >= 1), reset both to defaults.
  if (sidePanelWidthExplicit && spanNameColumnWidth + sidePanelWidth >= 1) {
    sidePanelWidth = Math.min(
      Math.max((1 - spanNameColumnWidth) / 2, SIDE_PANEL_WIDTH_MIN),
      SIDE_PANEL_WIDTH_MAX
    );
    if (spanNameColumnWidth + sidePanelWidth >= 1) {
      spanNameColumnWidth = 0.25;
      sidePanelWidth = (1 - spanNameColumnWidth) / 2;
    }
  }
  // in side-panel mode the timeline column must also have MIN_TIMELINE_COLUMN_WIDTH.
  if (
    detailPanelMode === 'sidepanel' &&
    spanNameColumnWidth + sidePanelWidth > 1 - MIN_TIMELINE_COLUMN_WIDTH
  ) {
    sidePanelWidth = Math.min(
      Math.max(1 - MIN_TIMELINE_COLUMN_WIDTH - spanNameColumnWidth, SIDE_PANEL_WIDTH_MIN),
      SIDE_PANEL_WIDTH_MAX
    );
    if (spanNameColumnWidth + sidePanelWidth > 1 - MIN_TIMELINE_COLUMN_WIDTH) {
      spanNameColumnWidth = 0.25;
      sidePanelWidth = (1 - MIN_TIMELINE_COLUMN_WIDTH - spanNameColumnWidth) / 2;
    }
  }

  const collapseGapsEnabled = stored.collapseGapsEnabled ?? false;

  return {
    spanNameColumnWidth,
    sidePanelWidth,
    detailPanelMode,
    timelineBarsVisible,
    collapseGapsEnabled,
  };
}

// Storage is untrusted input. Copy only valid preference values, never actions or other store fields.
function readLayoutPrefs(value: unknown): Partial<LayoutSettings> {
  if (!value || typeof value !== 'object') return {};
  const stored = value as Partial<LayoutSettings>;
  const prefs: Partial<LayoutSettings> = {};
  if (typeof stored.spanNameColumnWidth === 'number' && Number.isFinite(stored.spanNameColumnWidth)) {
    prefs.spanNameColumnWidth = stored.spanNameColumnWidth;
  }
  if (typeof stored.sidePanelWidth === 'number' && Number.isFinite(stored.sidePanelWidth)) {
    prefs.sidePanelWidth = stored.sidePanelWidth;
  }
  if (stored.detailPanelMode === 'inline' || stored.detailPanelMode === 'sidepanel') {
    prefs.detailPanelMode = stored.detailPanelMode;
  }
  if (typeof stored.timelineBarsVisible === 'boolean') {
    prefs.timelineBarsVisible = stored.timelineBarsVisible;
  }
  if (typeof stored.collapseGapsEnabled === 'boolean') {
    prefs.collapseGapsEnabled = stored.collapseGapsEnabled;
  }
  return prefs;
}

function removeLegacyLayoutPrefs() {
  Object.values(LEGACY_STORAGE_KEYS).forEach(key => storage.removeItem(key));
}

// Keep the stored version intact so persist can run migrations before resolving the layout.
// This store migrates from the old keys when `jaeger.layout` is missing or invalid.
const layoutPrefsStorage: PersistStorage<Partial<LayoutSettings>> = {
  getItem: name => {
    const raw = storage.getItem(name);
    if (raw !== null) {
      try {
        const parsed = JSON.parse(raw) as StorageValue<Partial<LayoutSettings>>;
        if (parsed && parsed.state && typeof parsed.state === 'object' && !Array.isArray(parsed.state)) {
          return parsed;
        }
      } catch {
        // Invalid JSON: try the old keys instead.
      }
      storage.removeItem(name);
    }
    const legacy = readLegacyLayoutPrefs();
    return legacy ? { state: legacy, version: 0 } : null;
  },
  setItem: (name, value) => {
    const serialized = JSON.stringify(value);
    storage.setItem(name, serialized);
    // The storage wrapper swallows write errors, so read the value back before dropping the old keys.
    if (storage.getItem(name) === serialized) {
      removeLegacyLayoutPrefs();
    }
  },
  removeItem: name => storage.removeItem(name),
};

// This store holds the preferences that the user chose, as saved in localStorage. Resolved defaults
// stay out of it, because saving them would turn untouched fields into explicit preferences and
// change the next load's layout.
export const useSavedLayoutPrefsStore = create<Partial<LayoutSettings>>()(
  persist(() => ({}), {
    name: STORAGE_KEY,
    version: STORAGE_VERSION,
    storage: layoutPrefsStorage,
    // Loading starts below, after the listener that updates the displayed layout is registered.
    skipHydration: true,
    // Version 0 is the same four preferences read from the old, separate keys.
    migrate: persisted => readLayoutPrefs(persisted),
    merge: (persisted, current) => readLayoutPrefs(persisted ?? current),
  })
);

function getDisplayedLayout(prefs: Partial<LayoutSettings>) {
  const layout = normalizeLayoutPrefs(prefs);
  const { spanNameColumnWidth, sidePanelWidth } = layout;
  return { ...layout, inlineWidths: { spanNameColumnWidth, sidePanelWidth } };
}

// Shows the preferences that another tab changed. What the trace takes from its URL stays, and so does a
// setting that did not change, so that a refresh does not undo a temporary layout.
function displayRefreshedPrefs(saved: Partial<LayoutSettings>, previous: Partial<LayoutSettings>) {
  const displayedLayout = useDisplayedLayoutStore.getState();
  const { overriddenLayout } = displayedLayout;
  const isChanged = (name: keyof LayoutSettings) => saved[name] !== previous[name];
  const { detailPanelMode, timelineBarsVisible, collapseGapsEnabled } = normalizeLayoutPrefs(saved);
  const layoutUpdate: Partial<DisplayedLayoutStore> = {};
  if (isChanged('collapseGapsEnabled')) layoutUpdate.collapseGapsEnabled = collapseGapsEnabled;
  if (isChanged('timelineBarsVisible') && overriddenLayout.timelineBarsVisible === undefined) {
    layoutUpdate.timelineBarsVisible = timelineBarsVisible;
  }
  if (isChanged('detailPanelMode') && overriddenLayout.detailPanelMode === undefined) {
    layoutUpdate.detailPanelMode = detailPanelMode;
  }
  if (layoutUpdate.detailPanelMode === 'inline') {
    // As in this tab, leaving a saved side panel keeps the widths that it narrowed.
    const { spanNameColumnWidth, sidePanelWidth } = displayedLayout;
    layoutUpdate.inlineWidths = { spanNameColumnWidth, sidePanelWidth };
  }
  for (const name of Object.keys(displayedLayout.inlineWidths) as (keyof ColumnWidths)[]) {
    if (!isChanged(name)) continue;
    // Each width is read on its own, so that it does not change the other one.
    layoutUpdate[name] = normalizeLayoutPrefs({ [name]: saved[name], detailPanelMode: 'inline' })[name];
    layoutUpdate.inlineWidths = {
      ...displayedLayout.inlineWidths,
      ...layoutUpdate.inlineWidths,
      [name]: layoutUpdate[name],
    };
  }
  if (Object.keys(layoutUpdate).length === 0) return;
  // A side panel, and the bars beside it, limit the width of the name column.
  const layout = { ...displayedLayout, ...layoutUpdate };
  layoutUpdate.spanNameColumnWidth = Math.min(layout.spanNameColumnWidth, getMaxNameColumnWidth(layout));
  useDisplayedLayoutStore.setState(layoutUpdate);
}

const refreshSavedPrefs = syncPersistedStore(useSavedLayoutPrefsStore, {
  // The displayed layout starts as the saved preferences resolved against the configuration defaults.
  onLoad: saved => useDisplayedLayoutStore.setState(getDisplayedLayout(saved)),
  onRefresh: displayRefreshedPrefs,
});

// The displayed layout is kept apart from the saved preferences so that a layout taken from a URL
// can be shown without being saved. Only `applyDetailPanelModeToLayout` and `setTimelineBarsVisible`
// take `persist: false`, because only their settings can come from a URL. Each setter saves before
// it changes the displayed layout, so that a subscriber of this store that calls a setter in response does not
// have its newer choice overwritten by the older one.
export const useDisplayedLayoutStore = create<DisplayedLayoutStore>()((set, get) => ({
  ...getDisplayedLayout({}),
  overriddenLayout: {},

  setSpanNameColumnWidth: (width: number) => {
    // The limit depends on settings that another tab may have changed.
    refreshSavedPrefs();
    const { detailPanelMode, sidePanelWidth, timelineBarsVisible } = get();
    const maxWidth = getMaxNameColumnWidth({ detailPanelMode, sidePanelWidth, timelineBarsVisible });
    const spanNameColumnWidth = Math.min(Math.max(width, SPAN_NAME_COLUMN_WIDTH_MIN), maxWidth);
    useSavedLayoutPrefsStore.setState({ spanNameColumnWidth });
    set({ spanNameColumnWidth, inlineWidths: { ...get().inlineWidths, spanNameColumnWidth } });
  },

  setSidePanelWidth: (width: number) => {
    refreshSavedPrefs();
    const { timelineBarsVisible, spanNameColumnWidth } = get();
    const availableWidth = timelineBarsVisible
      ? 1 - spanNameColumnWidth - MIN_TIMELINE_COLUMN_WIDTH
      : 1 - spanNameColumnWidth;
    const maxWidth = Math.max(SIDE_PANEL_WIDTH_MIN, Math.min(SIDE_PANEL_WIDTH_MAX, availableWidth));
    const sidePanelWidth = Math.min(Math.max(width, SIDE_PANEL_WIDTH_MIN), maxWidth);
    useSavedLayoutPrefsStore.setState({ sidePanelWidth });
    set({ sidePanelWidth, inlineWidths: { ...get().inlineWidths, sidePanelWidth } });
  },

  applyDetailPanelModeToLayout: (mode: SpanDetailPanelMode, options: LayoutUpdateOptions = {}) => {
    if (options.persist !== false) refreshSavedPrefs();
    let { spanNameColumnWidth, sidePanelWidth, timelineBarsVisible } = get();
    if (mode === 'sidepanel') {
      const maxWidth = getMaxNameColumnWidth({
        detailPanelMode: mode,
        sidePanelWidth,
        timelineBarsVisible,
      });
      spanNameColumnWidth = Math.min(spanNameColumnWidth, maxWidth);
    }
    if (options.persist !== false) {
      useSavedLayoutPrefsStore.setState({ detailPanelMode: mode });
    }
    set({
      detailPanelMode: mode,
      spanNameColumnWidth,
      ...(mode === 'inline' && { inlineWidths: { spanNameColumnWidth, sidePanelWidth } }),
    });
  },

  setTimelineBarsVisible: (visible: boolean, options: LayoutUpdateOptions = {}) => {
    if (options.persist !== false) {
      useSavedLayoutPrefsStore.setState({ timelineBarsVisible: visible });
    }
    set({ timelineBarsVisible: visible });
  },

  toggleCollapseGaps: () => {
    const collapseGapsEnabled = !get().collapseGapsEnabled;
    useSavedLayoutPrefsStore.setState({ collapseGapsEnabled });
    set({ collapseGapsEnabled });
  },
}));

void useSavedLayoutPrefsStore.persist.rehydrate();

export { normalizeLayoutPrefs };
