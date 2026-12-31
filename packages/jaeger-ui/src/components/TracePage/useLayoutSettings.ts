// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useLayoutEffect, useMemo } from 'react';
import { useNavigate, type Location } from 'react-router-dom';

import type { SpanDetailPanelMode } from '../../types/config';
import {
  normalizeLayoutPrefs,
  setDetailPanelMode as applyDetailPanelMode,
  useDisplayedLayoutStore,
  useSavedLayoutPrefsStore,
  useTraceTimelineStore,
} from './TraceTimelineViewer/store';
import { parseLayoutSettingsFromUrl, stringifyLayoutSettings, type LayoutOverrides } from './url';

type ResolvedSetting<T> = {
  value: T;
  source: 'url' | 'heuristic' | 'localstorage';
  isOverridden: boolean;
};

function resolveSetting<T>(
  url: T | null,
  heuristic: T | null | undefined,
  savedDefault: T
): ResolvedSetting<T> {
  const value = url ?? heuristic ?? savedDefault;
  return {
    value,
    source: url != null ? 'url' : heuristic != null ? 'heuristic' : 'localstorage',
    isOverridden: value !== savedDefault,
  };
}

export function useLayoutSettings(
  location: Location,
  enableSidePanel: boolean,
  heuristics: Partial<LayoutOverrides> = {}
) {
  const navigate = useNavigate();
  const savedTimelineBarsVisible = useSavedLayoutPrefsStore(state => state.timelineBarsVisible);
  const savedDetailPanelMode = useSavedLayoutPrefsStore(state => state.detailPanelMode);
  const savedDefault = useMemo(
    () =>
      normalizeLayoutPrefs({
        timelineBarsVisible: savedTimelineBarsVisible,
        detailPanelMode: savedDetailPanelMode,
      }),
    [savedTimelineBarsVisible, savedDetailPanelMode]
  );
  const urlSettings = parseLayoutSettingsFromUrl(location.search ?? '');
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

  const overriddenMode = detailPanelMode.source === 'localstorage' ? undefined : detailPanelMode.value;
  const overriddenVisibility =
    timelineBarsVisible.source === 'localstorage' ? undefined : timelineBarsVisible.value;
  // Tells the store which settings to leave alone when another tab changes the saved preferences.
  useLayoutEffect(() => {
    if (overriddenMode === undefined && overriddenVisibility === undefined) return;
    useDisplayedLayoutStore.setState({
      overriddenLayout: { detailPanelMode: overriddenMode, timelineBarsVisible: overriddenVisibility },
    });
    return () => useDisplayedLayoutStore.setState({ overriddenLayout: {} });
  }, [overriddenMode, overriddenVisibility]);

  const temporarySidePanel = detailPanelMode.value === 'sidepanel' && detailPanelMode.isOverridden;
  useLayoutEffect(() => {
    if (!temporarySidePanel) return;
    return () => {
      const saved = useSavedLayoutPrefsStore.getState();
      const savedMode = normalizeLayoutPrefs({ detailPanelMode: saved.detailPanelMode }).detailPanelMode;
      // A side panel that became the saved mode stays.
      if (savedMode === 'inline') {
        const { inlineWidths } = useDisplayedLayoutStore.getState();
        useDisplayedLayoutStore.setState({ detailPanelMode: 'inline', ...inlineWidths });
      }
    };
  }, [temporarySidePanel]);

  useLayoutEffect(() => {
    const layout = useDisplayedLayoutStore.getState();
    if (layout.timelineBarsVisible !== timelineBarsVisible.value) {
      layout.setTimelineBarsVisible(timelineBarsVisible.value, { persist: false });
    }
    // A refresh may already show the side panel, which has room for the details of one span only.
    const { detailStates } = useTraceTimelineStore.getState();
    if (
      layout.detailPanelMode !== detailPanelMode.value ||
      (detailPanelMode.value === 'sidepanel' && detailStates.size > 1)
    ) {
      applyDetailPanelMode(detailPanelMode.value, { persist: false });
    }
  }, [timelineBarsVisible.value, detailPanelMode.value]);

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
      if (!temporarySidePanel) {
        // Leaving a side panel that the user chose keeps the widths that it narrowed.
        const { spanNameColumnWidth, sidePanelWidth } = useDisplayedLayoutStore.getState();
        useDisplayedLayoutStore.setState({ inlineWidths: { spanNameColumnWidth, sidePanelWidth } });
      }
      useSavedLayoutPrefsStore.setState({ detailPanelMode: mode });
      updateUrl({ detailPanelMode: mode });
    },
    [temporarySidePanel, updateUrl]
  );

  return { timelineBarsVisible, detailPanelMode, setTimelineBarsVisible, setDetailPanelMode };
}
