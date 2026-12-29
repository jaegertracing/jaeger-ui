// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { create } from 'zustand';
import { persist, type PersistStorage, type StorageValue } from 'zustand/middleware';
import type { SpanDetailPanelMode } from '../../../types/config';
import getConfig from '../../../utils/config/get-config';
import storage from '../../../utils/storage';
import {
  ATTRIBUTE_COLUMN_WIDTH_DEFAULT,
  ATTRIBUTE_COLUMN_WIDTH_MAX,
  ATTRIBUTE_COLUMN_WIDTH_MIN,
  MIN_TIMELINE_COLUMN_WIDTH,
  SIDE_PANEL_WIDTH_MAX,
  SIDE_PANEL_WIDTH_MIN,
  SPAN_NAME_COLUMN_WIDTH_MAX,
  SPAN_NAME_COLUMN_WIDTH_MIN,
} from './store.constants';

export function sanitizeAttributeColumns(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed === '__proto__' || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

function sanitizeAttributeColumnWidths(value: unknown): Record<string, number> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const widths: Record<string, number> = {};
  for (const [rawKey, rawVal] of Object.entries(value)) {
    const key = rawKey.trim();
    if (!key || key === '__proto__') continue;
    if (typeof rawVal === 'number' && Number.isFinite(rawVal)) {
      widths[key] = Math.min(Math.max(rawVal, ATTRIBUTE_COLUMN_WIDTH_MIN), ATTRIBUTE_COLUMN_WIDTH_MAX);
    }
  }
  return widths;
}

// Computes the effective page-fraction width of each active attribute column and their total width.
// If the sum of requested column widths exceeds the maximum budget left after reserving minimum space
// for the span name column, side panel (when active), and timeline (when visible), columns scale down
// proportionally so the layout never overflows 100%.
export function getEffectiveAttributeColumnWidths(opts: {
  attributeColumns: readonly string[];
  attributeColumnWidths: Record<string, number>;
  detailPanelMode: SpanDetailPanelMode;
  timelineBarsVisible: boolean;
}): { widths: Record<string, number>; totalWidth: number } {
  const { attributeColumns, attributeColumnWidths, detailPanelMode, timelineBarsVisible } = opts;
  if (attributeColumns.length === 0) {
    return { widths: {}, totalWidth: 0 };
  }
  const maxTotalWidth =
    1 -
    SPAN_NAME_COLUMN_WIDTH_MIN -
    (detailPanelMode === 'sidepanel' ? SIDE_PANEL_WIDTH_MIN : 0) -
    (timelineBarsVisible ? MIN_TIMELINE_COLUMN_WIDTH : 0);

  const rawWidths: Record<string, number> = {};
  let rawTotal = 0;
  for (const col of attributeColumns) {
    const requested = Object.hasOwn(attributeColumnWidths, col)
      ? attributeColumnWidths[col]
      : ATTRIBUTE_COLUMN_WIDTH_DEFAULT;
    const clamped = Math.min(Math.max(requested, ATTRIBUTE_COLUMN_WIDTH_MIN), ATTRIBUTE_COLUMN_WIDTH_MAX);
    rawWidths[col] = clamped;
    rawTotal += clamped;
  }

  if (rawTotal <= maxTotalWidth) {
    return { widths: rawWidths, totalWidth: rawTotal };
  }

  const scale = maxTotalWidth / rawTotal;
  const scaledWidths: Record<string, number> = {};
  for (const col of attributeColumns) {
    scaledWidths[col] = rawWidths[col] * scale;
  }
  return { widths: scaledWidths, totalWidth: maxTotalWidth };
}

function getMaxNameColumnWidth(opts: {
  detailPanelMode: string;
  timelineBarsVisible: boolean;
  sidePanelWidth: number;
  totalAttributeColumnsWidth?: number;
}): number {
  const attrWidth = opts.totalAttributeColumnsWidth ?? 0;
  if (opts.detailPanelMode !== 'sidepanel') {
    if (attrWidth === 0) {
      return SPAN_NAME_COLUMN_WIDTH_MAX;
    }
    const availableWidth = opts.timelineBarsVisible
      ? 1 - attrWidth - MIN_TIMELINE_COLUMN_WIDTH
      : 1 - attrWidth;
    return Math.max(SPAN_NAME_COLUMN_WIDTH_MIN, Math.min(SPAN_NAME_COLUMN_WIDTH_MAX, availableWidth));
  }
  const availableWidth = opts.timelineBarsVisible
    ? 1 - opts.sidePanelWidth - attrWidth - MIN_TIMELINE_COLUMN_WIDTH
    : 1 - SIDE_PANEL_WIDTH_MIN - attrWidth;
  return Math.max(SPAN_NAME_COLUMN_WIDTH_MIN, Math.min(SPAN_NAME_COLUMN_WIDTH_MAX, availableWidth));
}

export function clampWidthsForAttributeColumns(opts: {
  spanNameColumnWidth: number;
  sidePanelWidth: number;
  detailPanelMode: SpanDetailPanelMode;
  timelineBarsVisible: boolean;
  totalAttrWidth: number;
}): { spanNameColumnWidth: number; sidePanelWidth: number } {
  let { spanNameColumnWidth, sidePanelWidth } = opts;
  const { detailPanelMode, timelineBarsVisible, totalAttrWidth } = opts;
  if (detailPanelMode === 'sidepanel') {
    const maxSidePanel = timelineBarsVisible
      ? 1 - SPAN_NAME_COLUMN_WIDTH_MIN - totalAttrWidth - MIN_TIMELINE_COLUMN_WIDTH
      : 1 - SPAN_NAME_COLUMN_WIDTH_MIN - totalAttrWidth;
    sidePanelWidth = Math.max(SIDE_PANEL_WIDTH_MIN, Math.min(sidePanelWidth, maxSidePanel));
  }
  const maxNameWidth = getMaxNameColumnWidth({
    detailPanelMode,
    timelineBarsVisible,
    sidePanelWidth,
    totalAttributeColumnsWidth: totalAttrWidth,
  });
  spanNameColumnWidth = Math.max(SPAN_NAME_COLUMN_WIDTH_MIN, Math.min(spanNameColumnWidth, maxNameWidth));
  return { spanNameColumnWidth, sidePanelWidth };
}

// The layout settings. The displayed layout has a value for each one. The saved preferences are
// `Partial<LayoutSettings>`, in which a setting is absent until the user chooses it.
type LayoutSettings = {
  spanNameColumnWidth: number;
  sidePanelWidth: number;
  detailPanelMode: SpanDetailPanelMode;
  timelineBarsVisible: boolean;
  attributeColumns: string[];
  attributeColumnWidths: Record<string, number>;
  collapseGapsEnabled: boolean;
};

export type LayoutUpdateOptions = {
  persist?: boolean;
};

type DisplayedLayoutStore = LayoutSettings & {
  setSpanNameColumnWidth: (width: number) => void;
  setSidePanelWidth: (width: number) => void;
  // Updates layout fields only; use `setDetailPanelMode` from `./store` to also sync detail panel state.
  // With `persist: false` the view changes without writing to localStorage.
  applyDetailPanelModeToLayout: (mode: SpanDetailPanelMode, options?: LayoutUpdateOptions) => void;
  setTimelineBarsVisible: (visible: boolean, options?: LayoutUpdateOptions) => void;
  setAttributeColumns: (columns: readonly string[], options?: LayoutUpdateOptions) => void;
  setAttributeColumnWidth: (key: string, width: number) => void;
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

  const attributeColumnsEnabled = traceTimeline?.attributeColumnsEnabled !== false;
  let attributeColumns: string[] = [];
  if (attributeColumnsEnabled) {
    if (stored.attributeColumns !== undefined) {
      attributeColumns = sanitizeAttributeColumns(stored.attributeColumns) ?? [];
    } else if (traceTimeline?.defaultAttributeColumns !== undefined) {
      attributeColumns = sanitizeAttributeColumns(traceTimeline.defaultAttributeColumns) ?? [];
    }
  }

  const attributeColumnWidths = sanitizeAttributeColumnWidths(stored.attributeColumnWidths) ?? {};
  const { totalWidth: totalAttrWidth } = getEffectiveAttributeColumnWidths({
    attributeColumns,
    attributeColumnWidths,
    detailPanelMode,
    timelineBarsVisible,
  });

  if (totalAttrWidth > 0) {
    ({ spanNameColumnWidth, sidePanelWidth } = clampWidthsForAttributeColumns({
      spanNameColumnWidth,
      sidePanelWidth,
      detailPanelMode,
      timelineBarsVisible,
      totalAttrWidth,
    }));
  }

  const collapseGapsEnabled = stored.collapseGapsEnabled ?? false;

  return {
    spanNameColumnWidth,
    sidePanelWidth,
    detailPanelMode,
    timelineBarsVisible,
    attributeColumns,
    attributeColumnWidths,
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
  const sanitizedColumns = sanitizeAttributeColumns(stored.attributeColumns);
  if (sanitizedColumns !== undefined) {
    prefs.attributeColumns = sanitizedColumns;
  }
  const sanitizedWidths = sanitizeAttributeColumnWidths(stored.attributeColumnWidths);
  if (sanitizedWidths !== undefined) {
    prefs.attributeColumnWidths = sanitizedWidths;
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

// The displayed layout is kept apart from the saved preferences so that a layout taken from a URL
// can be shown without being saved. Only `applyDetailPanelModeToLayout`, `setTimelineBarsVisible`,
// and `setAttributeColumns` take `persist: false`, because only their settings can come from a URL.
// Each setter saves before it changes the displayed layout, so that a subscriber of this store that
// calls a setter in response does not have its newer choice overwritten by the older one.
export const useDisplayedLayoutStore = create<DisplayedLayoutStore>()((set, get) => ({
  ...normalizeLayoutPrefs({}),

  setSpanNameColumnWidth: (width: number) => {
    const { detailPanelMode, sidePanelWidth, timelineBarsVisible, attributeColumns, attributeColumnWidths } =
      get();
    const { totalWidth: totalAttrWidth } = getEffectiveAttributeColumnWidths({
      attributeColumns,
      attributeColumnWidths,
      detailPanelMode,
      timelineBarsVisible,
    });
    const maxWidth = getMaxNameColumnWidth({
      detailPanelMode,
      sidePanelWidth,
      timelineBarsVisible,
      totalAttributeColumnsWidth: totalAttrWidth,
    });
    const spanNameColumnWidth = Math.min(Math.max(width, SPAN_NAME_COLUMN_WIDTH_MIN), maxWidth);
    useSavedLayoutPrefsStore.setState({ spanNameColumnWidth });
    set({ spanNameColumnWidth });
  },

  setSidePanelWidth: (width: number) => {
    const {
      timelineBarsVisible,
      spanNameColumnWidth,
      detailPanelMode,
      attributeColumns,
      attributeColumnWidths,
    } = get();
    const { totalWidth: totalAttrWidth } = getEffectiveAttributeColumnWidths({
      attributeColumns,
      attributeColumnWidths,
      detailPanelMode,
      timelineBarsVisible,
    });
    const availableWidth = timelineBarsVisible
      ? 1 - spanNameColumnWidth - totalAttrWidth - MIN_TIMELINE_COLUMN_WIDTH
      : 1 - spanNameColumnWidth - totalAttrWidth;
    const maxWidth = Math.max(SIDE_PANEL_WIDTH_MIN, Math.min(SIDE_PANEL_WIDTH_MAX, availableWidth));
    const sidePanelWidth = Math.min(Math.max(width, SIDE_PANEL_WIDTH_MIN), maxWidth);
    useSavedLayoutPrefsStore.setState({ sidePanelWidth });
    set({ sidePanelWidth });
  },

  applyDetailPanelModeToLayout: (mode: SpanDetailPanelMode, options: LayoutUpdateOptions = {}) => {
    let { spanNameColumnWidth, sidePanelWidth } = get();
    const { timelineBarsVisible, attributeColumns, attributeColumnWidths } = get();
    const { totalWidth: totalAttrWidth } = getEffectiveAttributeColumnWidths({
      attributeColumns,
      attributeColumnWidths,
      detailPanelMode: mode,
      timelineBarsVisible,
    });
    if (mode === 'sidepanel') {
      if (totalAttrWidth > 0) {
        ({ spanNameColumnWidth, sidePanelWidth } = clampWidthsForAttributeColumns({
          spanNameColumnWidth,
          sidePanelWidth,
          detailPanelMode: mode,
          timelineBarsVisible,
          totalAttrWidth,
        }));
      } else {
        const maxWidth = getMaxNameColumnWidth({
          detailPanelMode: mode,
          sidePanelWidth,
          timelineBarsVisible,
        });
        spanNameColumnWidth = Math.min(spanNameColumnWidth, maxWidth);
      }
    }
    if (options.persist !== false) {
      useSavedLayoutPrefsStore.setState({ detailPanelMode: mode });
    }
    set({ detailPanelMode: mode, spanNameColumnWidth, sidePanelWidth });
  },

  setTimelineBarsVisible: (visible: boolean, options: LayoutUpdateOptions = {}) => {
    let { spanNameColumnWidth, sidePanelWidth } = get();
    const { detailPanelMode, attributeColumns, attributeColumnWidths } = get();
    if (visible && attributeColumns.length > 0) {
      const { totalWidth: totalAttrWidth } = getEffectiveAttributeColumnWidths({
        attributeColumns,
        attributeColumnWidths,
        detailPanelMode,
        timelineBarsVisible: visible,
      });
      ({ spanNameColumnWidth, sidePanelWidth } = clampWidthsForAttributeColumns({
        spanNameColumnWidth,
        sidePanelWidth,
        detailPanelMode,
        timelineBarsVisible: visible,
        totalAttrWidth,
      }));
    }
    if (options.persist !== false) {
      useSavedLayoutPrefsStore.setState({ timelineBarsVisible: visible });
    }
    set({ timelineBarsVisible: visible, spanNameColumnWidth, sidePanelWidth });
  },

  setAttributeColumns: (columns: readonly string[], options: LayoutUpdateOptions = {}) => {
    const attributeColumns = sanitizeAttributeColumns(columns) ?? [];
    let { spanNameColumnWidth, sidePanelWidth } = get();
    const { detailPanelMode, timelineBarsVisible, attributeColumnWidths } = get();
    const { totalWidth: totalAttrWidth } = getEffectiveAttributeColumnWidths({
      attributeColumns,
      attributeColumnWidths,
      detailPanelMode,
      timelineBarsVisible,
    });
    if (totalAttrWidth > 0) {
      ({ spanNameColumnWidth, sidePanelWidth } = clampWidthsForAttributeColumns({
        spanNameColumnWidth,
        sidePanelWidth,
        detailPanelMode,
        timelineBarsVisible,
        totalAttrWidth,
      }));
    }
    if (options.persist !== false) {
      useSavedLayoutPrefsStore.setState({ attributeColumns });
    }
    set({ attributeColumns, spanNameColumnWidth, sidePanelWidth });
  },

  setAttributeColumnWidth: (key: string, width: number) => {
    const trimmedKey = key.trim();
    if (!trimmedKey || trimmedKey === '__proto__' || !Number.isFinite(width)) return;

    const {
      spanNameColumnWidth,
      sidePanelWidth,
      detailPanelMode,
      timelineBarsVisible,
      attributeColumns,
      attributeColumnWidths,
    } = get();

    const currentEffective = getEffectiveAttributeColumnWidths({
      attributeColumns,
      attributeColumnWidths,
      detailPanelMode,
      timelineBarsVisible,
    });
    const currentKeyWidth = currentEffective.widths[trimmedKey] ?? 0;
    const otherAttrWidth = currentEffective.totalWidth - currentKeyWidth;

    let reservedWidth: number;
    if (timelineBarsVisible) {
      reservedWidth =
        spanNameColumnWidth +
        otherAttrWidth +
        (detailPanelMode === 'sidepanel' ? sidePanelWidth : 0) +
        MIN_TIMELINE_COLUMN_WIDTH;
    } else if (detailPanelMode === 'sidepanel') {
      reservedWidth = spanNameColumnWidth + otherAttrWidth + SIDE_PANEL_WIDTH_MIN;
    } else {
      reservedWidth = SPAN_NAME_COLUMN_WIDTH_MIN + otherAttrWidth;
    }

    const maxWidth = Math.max(
      ATTRIBUTE_COLUMN_WIDTH_MIN,
      Math.min(ATTRIBUTE_COLUMN_WIDTH_MAX, 1 - reservedWidth)
    );
    const clampedWidth = Math.min(Math.max(width, ATTRIBUTE_COLUMN_WIDTH_MIN), maxWidth);

    const nextWidths: Record<string, number> = { ...attributeColumnWidths, [trimmedKey]: clampedWidth };
    const nextSavedWidths: Record<string, number> = {
      ...useSavedLayoutPrefsStore.getState().attributeColumnWidths,
      [trimmedKey]: clampedWidth,
    };

    // If active columns were proportionally scaled down to fit the mode budget, snapshot the
    // siblings' effective widths too so the next render does not rescale the requested width.
    const nextEffective = getEffectiveAttributeColumnWidths({
      attributeColumns,
      attributeColumnWidths: nextWidths,
      detailPanelMode,
      timelineBarsVisible,
    });
    if (
      attributeColumns.includes(trimmedKey) &&
      Math.abs((nextEffective.widths[trimmedKey] ?? clampedWidth) - clampedWidth) > 1e-9
    ) {
      for (const col of attributeColumns) {
        if (col !== trimmedKey && Object.hasOwn(currentEffective.widths, col)) {
          nextWidths[col] = currentEffective.widths[col];
          nextSavedWidths[col] = currentEffective.widths[col];
        }
      }
    }

    useSavedLayoutPrefsStore.setState({ attributeColumnWidths: nextSavedWidths });
    set({ attributeColumnWidths: nextWidths });
  },

  toggleCollapseGaps: () => {
    const collapseGapsEnabled = !get().collapseGapsEnabled;
    useSavedLayoutPrefsStore.setState({ collapseGapsEnabled });
    set({ collapseGapsEnabled });
  },
}));

// The displayed layout starts as the saved preferences resolved against the configuration defaults.
useSavedLayoutPrefsStore.persist.onFinishHydration(savedPrefs => {
  useDisplayedLayoutStore.setState(normalizeLayoutPrefs(savedPrefs));
});
void useSavedLayoutPrefsStore.persist.rehydrate();

export { normalizeLayoutPrefs };
