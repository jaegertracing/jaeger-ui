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
} from './TraceTimelineViewer/store';
import { parseLayoutSettingsFromUrl, stringifyLayoutSettings, type UrlLayoutSettings } from './url';

interface IResolvedSetting<T> {
  value: T;
  source: 'url' | 'heuristic' | 'localstorage';
  isOverridden: boolean;
}

function resolveSetting<T>(url: T | null, heuristic: T | null | undefined, saved: T): IResolvedSetting<T> {
  const value = url ?? heuristic ?? saved;
  return {
    value,
    source: url != null ? 'url' : heuristic != null ? 'heuristic' : 'localstorage',
    isOverridden: value !== saved,
  };
}

export function useLayoutSettings(
  location: Location,
  enableSidePanel: boolean,
  heuristics: Partial<UrlLayoutSettings> = {}
) {
  const navigate = useNavigate();
  const savedTimelineBarsVisible = useSavedLayoutPrefsStore(state => state.timelineBarsVisible);
  const savedDetailPanelMode = useSavedLayoutPrefsStore(state => state.detailPanelMode);
  const displayedTimelineBarsVisible = useDisplayedLayoutStore(state => state.timelineBarsVisible);
  const displayedDetailPanelMode = useDisplayedLayoutStore(state => state.detailPanelMode);
  const defaults = useMemo(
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
    defaults.timelineBarsVisible
  );
  const detailPanelMode = resolveSetting(
    urlSettings.detailPanelMode === 'sidepanel' && !enableSidePanel ? null : urlSettings.detailPanelMode,
    heuristics.detailPanelMode === 'sidepanel' && !enableSidePanel ? null : heuristics.detailPanelMode,
    defaults.detailPanelMode
  );

  // Apply the resolved values before paint without saving them. The displayed values are
  // dependencies so that the effect runs again when rehydration resets the displayed layout.
  useLayoutEffect(() => {
    const layout = useDisplayedLayoutStore.getState();
    if (layout.timelineBarsVisible !== timelineBarsVisible.value) {
      layout.setTimelineBarsVisible(timelineBarsVisible.value, { persist: false });
    }
    if (layout.detailPanelMode !== detailPanelMode.value) {
      applyDetailPanelMode(detailPanelMode.value, { persist: false });
    }
  }, [
    timelineBarsVisible.value,
    detailPanelMode.value,
    displayedTimelineBarsVisible,
    displayedDetailPanelMode,
  ]);

  const updateUrl = useCallback(
    (settings: Partial<UrlLayoutSettings>) => {
      const params = new URLSearchParams(location.search ?? '');
      Object.entries(stringifyLayoutSettings(settings)).forEach(([name, value]) => params.set(name, value));
      navigate(
        { pathname: location.pathname, search: `?${params.toString()}`, hash: location.hash },
        { replace: true, state: location.state }
      );
    },
    [location.pathname, location.search, location.hash, location.state, navigate]
  );

  // A toggle saves its setting, as toggles did before the URL took part, and writes it to the URL.
  // The layout effect then displays the new value. Either update alone resolves to the old value
  // or the new one, so the displayed layout changes once whichever one renders first.
  // Toggles stop saving when "Set as my default" lands (RFC 0007, PR 5).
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

  return { timelineBarsVisible, detailPanelMode, setTimelineBarsVisible, setDetailPanelMode };
}
