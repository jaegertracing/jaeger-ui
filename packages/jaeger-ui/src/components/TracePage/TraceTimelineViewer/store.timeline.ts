// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { create } from 'zustand';
import DetailState, { SpanDetailTabKey } from './SpanDetail/DetailState';
import { useDisplayedLayoutStore } from './store.layout';
import { TNil } from '../../../types';
import { IOtelSpan, IOtelTrace, IEvent } from '../../../types/otel';
import { EMPTY_SPAN_FILTER, evaluateSpanFilter, ISpanFilter } from '../spanFilter';
import {
  applyDetailSubsectionToggle,
  calculateFocusedFindRowStates,
  CollapseTarget,
  getSubtree,
  shouldDisableCollapse,
  trimFocusedDetailStatesForSidePanel,
  updateDetailState,
} from './timeline-utils';

type TraceTimelineInteractionStore = {
  traceID: string | null;
  traceSpans: IOtelTrace['spans'] | null;
  collapsedSpanIDs: ReadonlySet<string>;
  focusedSubtreeSpanID: string | null;
  setFocusedSubtreeSpanID: (spanID: string | null) => void;
  toggleSubtreeCollapse: (span: IOtelSpan) => void;
  detailStates: Map<string, DetailState>;
  shouldScrollToFirstUiFindMatch: boolean;
  // The active span filter (RFC 0009). Consumers evaluate it over the trace they render.
  spanFilter: ISpanFilter;
  setSpanFilter: (filter: ISpanFilter) => void;
  // Resets ephemeral fields when a different trace is opened and optionally focuses the find
  // matches, given as the search text or as the set of matching span IDs the filter leaves visible.
  // A reload of the same trace does neither, so that it keeps the user's collapses and scroll
  // position, at the cost that a match arriving under a collapsed parent has no row.
  setTrace: (trace: IOtelTrace, matches?: string | ReadonlySet<string> | TNil) => void;
  // Forgets the current trace when the trace page unmounts, so that re-opening the same trace is an
  // open and not a reload.
  clearTrace: () => void;
  childrenToggle: (spanID: string) => void;
  expandAll: (spans?: ReadonlyArray<CollapseTarget>) => void;
  expandOne: (spans: ReadonlyArray<CollapseTarget>) => void;
  collapseAll: (spans: ReadonlyArray<CollapseTarget>) => void;
  collapseOne: (spans: ReadonlyArray<CollapseTarget>) => void;
  detailToggle: (spanID: string) => void;
  detailTagsToggle: (spanID: string) => void;
  detailProcessToggle: (spanID: string) => void;
  detailSpanFieldsToggle: (spanID: string) => void;
  detailScopeToggle: (spanID: string) => void;
  detailLogItemToggle: (spanID: string, logItem: IEvent) => void;
  detailWarningsToggle: (spanID: string) => void;
  detailTabSelect: (spanID: string, tabKey: SpanDetailTabKey) => void;
  clearShouldScrollToFirstUiFindMatch: () => void;
  focusUiFindMatches: (
    trace: IOtelTrace,
    matches: string | ReadonlySet<string> | TNil,
    allowCollapse?: boolean
  ) => void;
};

const emptyEphemeralFields = () => ({
  collapsedSpanIDs: new Set<string>(),
  focusedSubtreeSpanID: null,
  detailStates: new Map<string, DetailState>(),
  shouldScrollToFirstUiFindMatch: false,
});

export const useTraceTimelineStore = create<TraceTimelineInteractionStore>()((set, get) => ({
  traceID: null,
  traceSpans: null,
  ...emptyEphemeralFields(),
  spanFilter: EMPTY_SPAN_FILTER,

  setSpanFilter: (spanFilter: ISpanFilter) => {
    const { focusedSubtreeSpanID, traceSpans } = get();
    const hidesFocus =
      focusedSubtreeSpanID &&
      evaluateSpanFilter(traceSpans, spanFilter).filteredOutSpanIDs.has(focusedSubtreeSpanID);
    set({ spanFilter, focusedSubtreeSpanID: hidesFocus ? null : focusedSubtreeSpanID });
  },
  setFocusedSubtreeSpanID: focusedSubtreeSpanID => set({ focusedSubtreeSpanID }),
  toggleSubtreeCollapse: span => {
    const current = get().collapsedSpanIDs;
    const collapsedSpanIDs = new Set(current);
    const expand = current.has(span.spanID);
    for (const descendant of getSubtree(span).spans) {
      if (!descendant.hasChildren) continue;
      if (expand) collapsedSpanIDs.delete(descendant.spanID);
      else collapsedSpanIDs.add(descendant.spanID);
    }
    set({ collapsedSpanIDs });
  },
  setTrace: (trace: IOtelTrace, matches?: string | ReadonlySet<string> | TNil) => {
    const { traceID: currentTraceID, traceSpans, focusedSubtreeSpanID, spanFilter } = get();
    if (trace.traceID === currentTraceID && trace.spans === traceSpans) return;

    const detailPanelMode = useDisplayedLayoutStore.getState().detailPanelMode;

    const base: Partial<TraceTimelineInteractionStore> = {
      traceID: trace.traceID,
      traceSpans: trace.spans,
    };

    const isNewTrace = trace.traceID !== currentTraceID;

    // Across refetches of the same trace, collapse selections persist, while detail states are
    // pruned for spans that no longer exist. The span filter is not touched here at all: the page's
    // span filter hook resolves it from the URL for every trace, and it does so before the
    // timeline mounts, so a reset here would wipe what the URL asked for.
    if (isNewTrace) {
      Object.assign(base, emptyEphemeralFields());
    } else {
      const validSpanIDs = trace.spanMap;
      if (
        focusedSubtreeSpanID &&
        (!validSpanIDs.has(focusedSubtreeSpanID) ||
          evaluateSpanFilter(trace.spans, spanFilter).filteredOutSpanIDs.has(focusedSubtreeSpanID))
      ) {
        base.focusedSubtreeSpanID = null;
      }
      const currentDetailStates = get().detailStates;
      let hasDropped = false;
      for (const id of currentDetailStates.keys()) {
        if (!validSpanIDs.has(id)) {
          hasDropped = true;
          break;
        }
      }
      if (hasDropped) {
        const prunedDetailStates = new Map<string, DetailState>();
        for (const [id, state] of currentDetailStates) {
          if (validSpanIDs.has(id)) {
            prunedDetailStates.set(id, state);
          }
        }
        base.detailStates = prunedDetailStates;
      }
    }

    if (isNewTrace && matches) {
      let focused = calculateFocusedFindRowStates(matches, trace.spans);
      focused = trimFocusedDetailStatesForSidePanel(focused, detailPanelMode);
      Object.assign(base, focused);
    }

    set(base as Partial<TraceTimelineInteractionStore>);
  },

  clearTrace: () => {
    set({ traceID: null, traceSpans: null, ...emptyEphemeralFields() });
  },

  childrenToggle: (spanID: string) => {
    const collapsedSpanIDs = new Set(get().collapsedSpanIDs);
    if (collapsedSpanIDs.has(spanID)) {
      collapsedSpanIDs.delete(spanID);
    } else {
      collapsedSpanIDs.add(spanID);
    }
    set({ collapsedSpanIDs });
  },

  expandAll: spans => {
    if (!spans) {
      set({ collapsedSpanIDs: new Set<string>() });
      return;
    }
    const collapsedSpanIDs = new Set(get().collapsedSpanIDs);
    for (const span of spans) collapsedSpanIDs.delete(span.spanID);
    set({ collapsedSpanIDs });
  },

  expandOne: (spans: ReadonlyArray<CollapseTarget>) => {
    const current = get().collapsedSpanIDs;
    if (current.size === 0) return;
    let prevExpandedDepth = -1;
    let expandNextCollapsedSpan = true;
    let expanded = false;
    const collapsedSpanIDs = spans.reduce((res, s) => {
      if (s.depth <= prevExpandedDepth) {
        expandNextCollapsedSpan = true;
      }
      // A collapsed span whose children are all filtered out draws no children, so expanding it would
      // spend the click on nothing.
      if (expandNextCollapsedSpan && s.hasChildren && res.has(s.spanID)) {
        res.delete(s.spanID);
        expanded = true;
        expandNextCollapsedSpan = false;
        prevExpandedDepth = s.depth;
      }
      return res;
    }, new Set(current));
    // An unchanged set keeps its identity, so the memoized rows are not regenerated for nothing.
    if (expanded) set({ collapsedSpanIDs });
  },

  collapseAll: (spans: ReadonlyArray<CollapseTarget>) => {
    const { collapsedSpanIDs: current } = get();
    if (shouldDisableCollapse(spans, current)) return;
    // Start from the current set, so that spans outside the targets, such as those a filter hides,
    // keep their collapse state when they are shown again.
    const collapsedSpanIDs = spans.reduce((res, s) => {
      if (s.hasChildren) res.add(s.spanID);
      return res;
    }, new Set(current));
    set({ collapsedSpanIDs });
  },

  collapseOne: (spans: ReadonlyArray<CollapseTarget>) => {
    const { collapsedSpanIDs: current } = get();
    if (shouldDisableCollapse(spans, current)) return;
    let nearestCollapsedAncestor: CollapseTarget | undefined;
    const collapsedSpanIDs = spans.reduce((res, curSpan) => {
      if (nearestCollapsedAncestor && curSpan.depth <= nearestCollapsedAncestor.depth) {
        res.add(nearestCollapsedAncestor.spanID);
        if (curSpan.hasChildren) {
          nearestCollapsedAncestor = curSpan;
        }
      } else if (curSpan.hasChildren && !res.has(curSpan.spanID)) {
        nearestCollapsedAncestor = curSpan;
      }
      return res;
    }, new Set(current));
    if (nearestCollapsedAncestor) {
      collapsedSpanIDs.add(nearestCollapsedAncestor.spanID);
    }
    set({ collapsedSpanIDs });
  },

  detailToggle: (spanID: string) => {
    const detailPanelMode = useDisplayedLayoutStore.getState().detailPanelMode;
    const { detailStates: current } = get();
    if (detailPanelMode === 'sidepanel') {
      if (current.has(spanID)) {
        set({ detailStates: new Map() });
      } else {
        const detailStates = new Map<string, DetailState>();
        detailStates.set(spanID, DetailState.forDetailPanelMode('sidepanel'));
        set({ detailStates });
      }
      return;
    }
    const detailStates = new Map(current);
    if (detailStates.has(spanID)) {
      detailStates.delete(spanID);
    } else {
      detailStates.set(spanID, new DetailState());
    }
    set({ detailStates });
  },

  detailTagsToggle: (spanID: string) => {
    const detailPanelMode = useDisplayedLayoutStore.getState().detailPanelMode;
    const { detailStates } = get();
    set({ detailStates: applyDetailSubsectionToggle(detailStates, detailPanelMode, spanID, 'tags') });
  },

  detailProcessToggle: (spanID: string) => {
    const detailPanelMode = useDisplayedLayoutStore.getState().detailPanelMode;
    const { detailStates } = get();
    set({ detailStates: applyDetailSubsectionToggle(detailStates, detailPanelMode, spanID, 'process') });
  },

  detailSpanFieldsToggle: (spanID: string) => {
    const detailPanelMode = useDisplayedLayoutStore.getState().detailPanelMode;
    const { detailStates } = get();
    set({ detailStates: applyDetailSubsectionToggle(detailStates, detailPanelMode, spanID, 'spanFields') });
  },

  detailScopeToggle: (spanID: string) => {
    const detailPanelMode = useDisplayedLayoutStore.getState().detailPanelMode;
    const { detailStates } = get();
    set({ detailStates: applyDetailSubsectionToggle(detailStates, detailPanelMode, spanID, 'scope') });
  },

  detailWarningsToggle: (spanID: string) => {
    const detailPanelMode = useDisplayedLayoutStore.getState().detailPanelMode;
    const { detailStates } = get();
    set({ detailStates: applyDetailSubsectionToggle(detailStates, detailPanelMode, spanID, 'warnings') });
  },

  detailLogItemToggle: (spanID: string, logItem: IEvent) => {
    const detailPanelMode = useDisplayedLayoutStore.getState().detailPanelMode;
    const toggleLogItem = (detailState: DetailState) => detailState.toggleLogItem(logItem);
    set({ detailStates: updateDetailState(get().detailStates, detailPanelMode, spanID, toggleLogItem) });
  },

  detailTabSelect: (spanID: string, tabKey: SpanDetailTabKey) => {
    const detailPanelMode = useDisplayedLayoutStore.getState().detailPanelMode;
    const selectTab = (detailState: DetailState) => detailState.selectTab(tabKey);
    set({ detailStates: updateDetailState(get().detailStates, detailPanelMode, spanID, selectTab) });
  },

  clearShouldScrollToFirstUiFindMatch: () => {
    if (get().shouldScrollToFirstUiFindMatch) {
      set({ shouldScrollToFirstUiFindMatch: false });
    }
  },

  focusUiFindMatches: (
    trace: IOtelTrace,
    matches: string | ReadonlySet<string> | TNil,
    allowCollapse = true
  ) => {
    if (!matches || (typeof matches !== 'string' && matches.size === 0)) return;
    const detailPanelMode = useDisplayedLayoutStore.getState().detailPanelMode;
    const { traceID, focusedSubtreeSpanID, collapsedSpanIDs } = get();
    const root =
      trace.traceID === traceID && focusedSubtreeSpanID ? trace.spanMap.get(focusedSubtreeSpanID) : undefined;
    const subtree = root ? getSubtree(root) : undefined;
    let focused = calculateFocusedFindRowStates(matches, subtree?.spans ?? trace.spans, allowCollapse);
    if (subtree) {
      const nextCollapsed = new Set(focused.collapsedSpanIDs);
      for (const id of collapsedSpanIDs) {
        if (!subtree.spanIDs.has(id)) nextCollapsed.add(id);
      }
      focused = { ...focused, collapsedSpanIDs: nextCollapsed };
    }
    focused = trimFocusedDetailStatesForSidePanel(focused, detailPanelMode);
    set(focused);
  },
}));
