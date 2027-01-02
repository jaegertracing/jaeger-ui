// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import DetailState from './SpanDetail/DetailState';
import type { SpanDetailPanelMode } from '../../../types/config';
import { useDisplayedLayoutStore, type LayoutUpdateOptions } from './store.layout';
import { useTraceTimelineStore } from './store.timeline';

export {
  MIN_TIMELINE_COLUMN_WIDTH,
  SIDE_PANEL_WIDTH_MAX,
  SIDE_PANEL_WIDTH_MIN,
  SPAN_NAME_COLUMN_WIDTH_MAX,
  SPAN_NAME_COLUMN_WIDTH_MIN,
} from './store.constants';

export { normalizeLayoutPrefs, useDisplayedLayoutStore, useSavedLayoutPrefsStore } from './store.layout';

export { useTraceTimelineStore } from './store.timeline';

export { calculateFocusedFindRowStates, getSelectedSpanID } from './timeline-utils';

// The side panel shows the details of one span only, whether this tab or another one switched to it.
useDisplayedLayoutStore.subscribe((layout, previous) => {
  if (layout.detailPanelMode !== 'sidepanel' || previous.detailPanelMode === 'sidepanel') return;
  const { detailStates } = useTraceTimelineStore.getState();
  if (detailStates.size > 0) {
    const firstKey = detailStates.keys().next().value as string;
    useTraceTimelineStore.setState({
      detailStates: new Map([[firstKey, DetailState.forDetailPanelMode('sidepanel')]]),
    });
  }
});

export function setDetailPanelMode(mode: SpanDetailPanelMode, options?: LayoutUpdateOptions): void {
  useDisplayedLayoutStore.getState().applyDetailPanelModeToLayout(mode, options);
}
