// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import DetailState from './SpanDetail/DetailState';
import type { SpanDetailPanelMode } from '../../../types/config';
import { useDisplayedLayoutStore, type LayoutUpdateOptions } from './store.layout';
import { useTraceTimelineStore } from './store.timeline';

export {
  ATTRIBUTE_COLUMN_WIDTH_DEFAULT,
  ATTRIBUTE_COLUMN_WIDTH_MAX,
  ATTRIBUTE_COLUMN_WIDTH_MIN,
  MIN_TIMELINE_COLUMN_WIDTH,
  SIDE_PANEL_WIDTH_MAX,
  SIDE_PANEL_WIDTH_MIN,
  SPAN_NAME_COLUMN_WIDTH_MAX,
  SPAN_NAME_COLUMN_WIDTH_MIN,
} from './store.constants';

export {
  clampWidthsForAttributeColumns,
  getEffectiveAttributeColumnWidths,
  normalizeLayoutPrefs,
  sanitizeAttributeColumns,
  useDisplayedLayoutStore,
  useSavedLayoutPrefsStore,
} from './store.layout';

export { useTraceTimelineStore } from './store.timeline';

export { calculateFocusedFindRowStates, getSelectedSpanID } from './timeline-utils';

export function setDetailPanelMode(mode: SpanDetailPanelMode, options?: LayoutUpdateOptions): void {
  if (mode === 'sidepanel') {
    const { detailStates } = useTraceTimelineStore.getState();
    if (detailStates.size > 0) {
      const firstKey = detailStates.keys().next().value as string;
      useTraceTimelineStore.setState({
        detailStates: new Map([[firstKey, DetailState.forDetailPanelMode('sidepanel')]]),
      });
    }
  }
  useDisplayedLayoutStore.getState().applyDetailPanelModeToLayout(mode, options);
}
