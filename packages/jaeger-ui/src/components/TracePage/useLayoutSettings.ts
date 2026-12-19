// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useLayoutEffect, useMemo } from 'react';
import { useNavigate, type Location } from 'react-router-dom';

import type { SpanDetailPanelMode } from '../../types/config';
import getConfig from '../../utils/config/get-config';
import {
  clampWidthsForAttributeColumns,
  getEffectiveAttributeColumnWidths,
  normalizeLayoutPrefs,
  sanitizeAttributeColumns,
  setDetailPanelMode as applyDetailPanelMode,
  useDisplayedLayoutStore,
  useSavedLayoutPrefsStore,
} from './TraceTimelineViewer/store';
import { parseLayoutSettingsFromUrl, stringifyLayoutSettings, type LayoutOverrides } from './url';

const EMPTY_ATTRIBUTE_COLUMNS: string[] = [];

function areStringArraysEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((val, index) => val === b[index]);
}

type ResolvedSetting<T> = {
  value: T;
  source: 'url' | 'heuristic' | 'localstorage';
  isOverridden: boolean;
};

function resolveSetting<T>(
  url: T | null,
  heuristic: T | null | undefined,
  savedDefault: T,
  isEqual: (a: T, b: T) => boolean = (a, b) => a === b
): ResolvedSetting<T> {
  const value = url ?? heuristic ?? savedDefault;
  return {
    value,
    source: url != null ? 'url' : heuristic != null ? 'heuristic' : 'localstorage',
    isOverridden: !isEqual(value, savedDefault),
  };
}

export function useLayoutSettings(
  location: Location,
  enableSidePanel: boolean,
  heuristics: Partial<LayoutOverrides> = {}
) {
  const navigate = useNavigate();
  const attributeColumnsEnabled = getConfig().traceTimeline?.attributeColumnsEnabled !== false;
  const savedTimelineBarsVisible = useSavedLayoutPrefsStore(state => state.timelineBarsVisible);
  const savedDetailPanelMode = useSavedLayoutPrefsStore(state => state.detailPanelMode);
  const savedAttributeColumns = useSavedLayoutPrefsStore(state => state.attributeColumns);
  const savedDefault = useMemo(
    () =>
      normalizeLayoutPrefs({
        timelineBarsVisible: savedTimelineBarsVisible,
        detailPanelMode: savedDetailPanelMode,
        attributeColumns: savedAttributeColumns,
      }),
    [savedTimelineBarsVisible, savedDetailPanelMode, savedAttributeColumns]
  );
  const search = location.search ?? '';
  const urlSettings = useMemo(() => parseLayoutSettingsFromUrl(search), [search]);
  const timelineBarsVisible = resolveSetting(
    urlSettings.timelineBarsVisible,
    heuristics.timelineBarsVisible,
    savedDefault.timelineBarsVisible
  );
  const detailPanelMode = resolveSetting(
    urlSettings.detailPanelMode === 'sidepanel' && !enableSidePanel ? null : urlSettings.detailPanelMode,
    heuristics.detailPanelMode === 'sidepanel' && !enableSidePanel ? null : heuristics.detailPanelMode,
    savedDefault.detailPanelMode
  );
  const attributeColumns = resolveSetting(
    attributeColumnsEnabled ? urlSettings.attributeColumns : null,
    attributeColumnsEnabled ? heuristics.attributeColumns : null,
    savedDefault.attributeColumns ?? EMPTY_ATTRIBUTE_COLUMNS,
    areStringArraysEqual
  );

  const temporarySidePanel = detailPanelMode.value === 'sidepanel' && detailPanelMode.isOverridden;
  // This effect is declared before the one that applies the mode, so that it reads the name width
  // before the side panel narrows it.
  useLayoutEffect(() => {
    if (!temporarySidePanel) return;
    const { spanNameColumnWidth } = useDisplayedLayoutStore.getState();
    const savedWidth = useSavedLayoutPrefsStore.getState().spanNameColumnWidth;
    return () => {
      const saved = useSavedLayoutPrefsStore.getState();
      const savedMode = normalizeLayoutPrefs({ detailPanelMode: saved.detailPanelMode }).detailPanelMode;
      // A side panel that became the saved mode stays, and so does a width that the user dragged.
      if (savedMode === 'inline' && saved.spanNameColumnWidth === savedWidth) {
        useDisplayedLayoutStore.setState({ detailPanelMode: 'inline', spanNameColumnWidth });
      }
    };
  }, [temporarySidePanel]);

  const temporaryAttributeColumns = attributeColumns.value.length > 0 && attributeColumns.isOverridden;
  // Restores name and side-panel widths narrowed by temporary URL/heuristic attribute columns.
  useLayoutEffect(() => {
    if (!temporaryAttributeColumns) return;
    const { spanNameColumnWidth, sidePanelWidth } = useDisplayedLayoutStore.getState();
    const initialSaved = useSavedLayoutPrefsStore.getState();
    const savedNameWidth = initialSaved.spanNameColumnWidth;
    const savedSideWidth = initialSaved.sidePanelWidth;
    return () => {
      const saved = useSavedLayoutPrefsStore.getState();
      const displayed = useDisplayedLayoutStore.getState();
      const savedCols =
        normalizeLayoutPrefs({ attributeColumns: saved.attributeColumns }).attributeColumns ??
        EMPTY_ATTRIBUTE_COLUMNS;
      const restoreName = saved.spanNameColumnWidth === savedNameWidth;
      const restoreSide = saved.sidePanelWidth === savedSideWidth;
      if (!restoreName && !restoreSide) return;

      const { totalWidth: savedAttrWidth } = getEffectiveAttributeColumnWidths({
        attributeColumns: savedCols,
        attributeColumnWidths: displayed.attributeColumnWidths,
        detailPanelMode: displayed.detailPanelMode,
        timelineBarsVisible: displayed.timelineBarsVisible,
      });
      const clamped = clampWidthsForAttributeColumns({
        spanNameColumnWidth: restoreName ? spanNameColumnWidth : displayed.spanNameColumnWidth,
        sidePanelWidth: restoreSide ? sidePanelWidth : displayed.sidePanelWidth,
        detailPanelMode: displayed.detailPanelMode,
        timelineBarsVisible: displayed.timelineBarsVisible,
        totalAttrWidth: savedAttrWidth,
      });

      const updates: { spanNameColumnWidth?: number; sidePanelWidth?: number } = {};
      if (restoreName) {
        updates.spanNameColumnWidth = clamped.spanNameColumnWidth;
      }
      if (restoreSide) {
        updates.sidePanelWidth = clamped.sidePanelWidth;
      }
      useDisplayedLayoutStore.setState(updates);
    };
  }, [temporaryAttributeColumns]);

  useLayoutEffect(() => {
    const layout = useDisplayedLayoutStore.getState();
    if (layout.timelineBarsVisible !== timelineBarsVisible.value) {
      layout.setTimelineBarsVisible(timelineBarsVisible.value, { persist: false });
    }
    if (layout.detailPanelMode !== detailPanelMode.value) {
      applyDetailPanelMode(detailPanelMode.value, { persist: false });
    }
    const currentColumns = layout.attributeColumns ?? EMPTY_ATTRIBUTE_COLUMNS;
    if (!areStringArraysEqual(currentColumns, attributeColumns.value)) {
      layout.setAttributeColumns?.(attributeColumns.value, { persist: false });
    }
  }, [timelineBarsVisible.value, detailPanelMode.value, attributeColumns.value]);

  const updateUrl = useCallback(
    (settings: Partial<LayoutOverrides>) => {
      const params = new URLSearchParams(location.search ?? '');
      Object.entries(stringifyLayoutSettings(settings)).forEach(([name, value]) => params.set(name, value));
      navigate(
        { pathname: location.pathname, search: `?${params.toString()}`, hash: location.hash },
        { replace: true, state: location.state }
      );
    },
    [location.pathname, location.search, location.hash, location.state, navigate]
  );

  // A toggle saves its setting until "Set as my default" ships (RFC 0007, PR 5).
  const setTimelineBarsVisible = useCallback(
    (visible: boolean) => {
      useSavedLayoutPrefsStore.setState({ timelineBarsVisible: visible });
      updateUrl({ timelineBarsVisible: visible });
    },
    [updateUrl]
  );

  const setDetailPanelMode = useCallback(
    (mode: SpanDetailPanelMode) => {
      useSavedLayoutPrefsStore.setState({ detailPanelMode: mode });
      updateUrl({ detailPanelMode: mode });
    },
    [updateUrl]
  );

  const setAttributeColumns = useCallback(
    (columns: readonly string[]) => {
      const normalized = sanitizeAttributeColumns(columns) ?? [];
      useSavedLayoutPrefsStore.setState({ attributeColumns: normalized });
      updateUrl({ attributeColumns: normalized });
    },
    [updateUrl]
  );

  return {
    timelineBarsVisible,
    detailPanelMode,
    attributeColumns,
    setTimelineBarsVisible,
    setDetailPanelMode,
    setAttributeColumns,
  };
}
