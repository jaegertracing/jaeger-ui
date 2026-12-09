// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { create } from 'zustand';
import DetailState from './SpanDetail/DetailState';
import { useDisplayedLayoutStore } from './store.layout';
import { TNil } from '../../../types';
import { IOtelTrace, IEvent } from '../../../types/otel';
import { EMPTY_SPAN_FILTER, ISpanFilter } from '../spanFilter';
import {
  applyDetailSubsectionToggle,
  calculateFocusedFindRowStates,
  CollapseTarget,
  shouldDisableCollapse,
  trimFocusedDetailStatesForSidePanel,
} from './timeline-utils';

type TraceTimelineInteractionStore = {
  traceID: string | null;
  traceSpans: IOtelTrace['spans'] | null;
  childrenHiddenIDs: Set<string>;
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
  expandAll: () => void;
  expandOne: (spans: ReadonlyArray<CollapseTarget>) => void;
  collapseAll: (spans: ReadonlyArray<CollapseTarget>) => void;
  collapseOne: (spans: ReadonlyArray<CollapseTarget>) => void;
  detailToggle: (spanID: string) => void;
  detailTagsToggle: (spanID: string) => void;
  detailProcessToggle: (spanID: string) => void;
  detailSpanFieldsToggle: (spanID: string) => void;
  detailScopeToggle: (spanID: string) => void;
  detailLogsToggle: (spanID: string) => void;
  detailLogItemToggle: (spanID: string, logItem: IEvent) => void;
  detailWarningsToggle: (spanID: string) => void;
  detailReferencesToggle: (spanID: string) => void;
  clearShouldScrollToFirstUiFindMatch: () => void;
  focusUiFindMatches: (
    trace: IOtelTrace,
    matches: string | ReadonlySet<string> | TNil,
    allowCollapse?: boolean
  ) => void;
};

const emptyEphemeralFields = () => ({
  childrenHiddenIDs: new Set<string>(),
  detailStates: new Map<string, DetailState>(),
  shouldScrollToFirstUiFindMatch: false,
});

export const useTraceTimelineStore = create<TraceTimelineInteractionStore>()((set, get) => ({
  traceID: null,
  traceSpans: null,
  ...emptyEphemeralFields(),
  spanFilter: EMPTY_SPAN_FILTER,

  setSpanFilter: (filter: ISpanFilter) => set({ spanFilter: filter }),
  setTrace: (trace: IOtelTrace, matches?: string | ReadonlySet<string> | TNil) => {
    const { traceID: currentTraceID, traceSpans } = get();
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
    const childrenHiddenIDs = new Set(get().childrenHiddenIDs);
    if (childrenHiddenIDs.has(spanID)) {
      childrenHiddenIDs.delete(spanID);
    } else {
      childrenHiddenIDs.add(spanID);
    }
    set({ childrenHiddenIDs });
  },

  expandAll: () => {
    set({ childrenHiddenIDs: new Set<string>() });
  },

  expandOne: (spans: ReadonlyArray<CollapseTarget>) => {
    const current = get().childrenHiddenIDs;
    if (current.size === 0) return;
    let prevExpandedDepth = -1;
    let expandNextCollapsedSpan = true;
    let expanded = false;
    const childrenHiddenIDs = spans.reduce((res, s) => {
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
    if (expanded) set({ childrenHiddenIDs });
  },

  collapseAll: (spans: ReadonlyArray<CollapseTarget>) => {
    const { childrenHiddenIDs: current } = get();
    if (shouldDisableCollapse(spans, current)) return;
    const childrenHiddenIDs = spans.reduce((res, s) => {
      if (s.hasChildren) res.add(s.spanID);
      return res;
    }, new Set<string>());
    set({ childrenHiddenIDs });
  },

  collapseOne: (spans: ReadonlyArray<CollapseTarget>) => {
    const { childrenHiddenIDs: current } = get();
    if (shouldDisableCollapse(spans, current)) return;
    let nearestCollapsedAncestor: CollapseTarget | undefined;
    const childrenHiddenIDs = spans.reduce((res, curSpan) => {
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
      childrenHiddenIDs.add(nearestCollapsedAncestor.spanID);
    }
    set({ childrenHiddenIDs });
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

  detailLogsToggle: (spanID: string) => {
    const detailPanelMode = useDisplayedLayoutStore.getState().detailPanelMode;
    const { detailStates } = get();
    set({ detailStates: applyDetailSubsectionToggle(detailStates, detailPanelMode, spanID, 'logs') });
  },

  detailWarningsToggle: (spanID: string) => {
    const detailPanelMode = useDisplayedLayoutStore.getState().detailPanelMode;
    const { detailStates } = get();
    set({ detailStates: applyDetailSubsectionToggle(detailStates, detailPanelMode, spanID, 'warnings') });
  },

  detailReferencesToggle: (spanID: string) => {
    const detailPanelMode = useDisplayedLayoutStore.getState().detailPanelMode;
    const { detailStates } = get();
    set({
      detailStates: applyDetailSubsectionToggle(detailStates, detailPanelMode, spanID, 'references'),
    });
  },

  detailLogItemToggle: (spanID: string, logItem: IEvent) => {
    const detailPanelMode = useDisplayedLayoutStore.getState().detailPanelMode;
    const { detailStates } = get();
    const old = detailStates.get(spanID) ?? DetailState.forDetailPanelMode(detailPanelMode);
    const detailState = old.toggleLogItem(logItem);
    const next = new Map(detailStates);
    next.set(spanID, detailState);
    set({ detailStates: next });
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
    let focused = calculateFocusedFindRowStates(matches, trace.spans, allowCollapse);
    focused = trimFocusedDetailStatesForSidePanel(focused, detailPanelMode);
    set(focused);
  },
}));
