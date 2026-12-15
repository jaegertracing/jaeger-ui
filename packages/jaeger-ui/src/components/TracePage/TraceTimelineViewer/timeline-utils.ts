// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import memoizeOne from 'memoize-one';

import DetailState from './SpanDetail/DetailState';
import { TNil } from '../../../types';
import { IOtelSpan } from '../../../types/otel';
import type { SpanDetailPanelMode } from '../../../types/config';
import filterSpans from '../../../utils/filter-spans';
import spanAncestorIds from '../../../utils/span-ancestor-ids';

/** A span as the bulk collapse actions see it: its depth and its child test in the drawn tree. */
export type CollapseTarget = { spanID: string; depth: number; hasChildren: boolean };

export const getSubtree = memoizeOne((root: IOtelSpan) => {
  const spans: IOtelSpan[] = [];
  const spanIDs = new Set<string>();
  const stack = [root];
  while (stack.length) {
    const span = stack.pop()!;
    spans.push(span);
    spanIDs.add(span.spanID);
    for (let i = span.childSpans.length - 1; i >= 0; i--) {
      stack.push(span.childSpans[i]);
    }
  }
  return { root, spans, spanIDs };
});

export function shouldDisableCollapse(
  allSpans: ReadonlyArray<CollapseTarget>,
  collapsedSpanIDs: ReadonlySet<string>
): boolean {
  return allSpans.filter(s => s.hasChildren).every(p => collapsedSpanIDs.has(p.spanID));
}

type FocusedFindRowStates = {
  collapsedSpanIDs: ReadonlySet<string>;
  detailStates: Map<string, DetailState>;
  shouldScrollToFirstUiFindMatch: boolean;
};

// Side-panel mode keeps at most one span in detailStates (see detailToggle / setDetailPanelMode).
export function trimFocusedDetailStatesForSidePanel(
  focused: FocusedFindRowStates,
  detailPanelMode: SpanDetailPanelMode
): FocusedFindRowStates {
  if (detailPanelMode !== 'sidepanel' || focused.detailStates.size <= 1) {
    return focused;
  }
  const firstKey = focused.detailStates.keys().next().value as string;
  return {
    ...focused,
    detailStates: new Map([[firstKey, DetailState.forDetailPanelMode('sidepanel')]]),
  };
}

/**
 * Collapses the trace to the paths that lead to the matching spans and opens their details. The
 * matches are either the search text, which is matched here, or a set of span IDs that the caller
 * matched already, such as the text matches without the spans the filter hides.
 */
export function calculateFocusedFindRowStates(
  matches: string | ReadonlySet<string> | TNil,
  spans: ReadonlyArray<IOtelSpan>,
  allowCollapse = true
): FocusedFindRowStates {
  const spansMap = new Map<string, IOtelSpan>();
  const collapsedSpanIDs: Set<string> = new Set();
  const detailStates: Map<string, DetailState> = new Map();
  let shouldScrollToFirstUiFindMatch = false;

  spans.forEach(span => {
    spansMap.set(span.spanID, span);
    if (allowCollapse && span.hasChildren) {
      collapsedSpanIDs.add(span.spanID);
    }
  });

  const matchedSpanIds = typeof matches === 'string' ? filterSpans(matches, spans) : matches;
  if (matchedSpanIds && matchedSpanIds.size) {
    matchedSpanIds.forEach(spanID => {
      const span = spansMap.get(spanID);
      if (!span) {
        return;
      }
      detailStates.set(spanID, new DetailState());
      spanAncestorIds(span).forEach(ancestorID => collapsedSpanIDs.delete(ancestorID));
    });
    if (detailStates.size > 0) {
      shouldScrollToFirstUiFindMatch = true;
    }
  }

  return { collapsedSpanIDs, detailStates, shouldScrollToFirstUiFindMatch };
}

// Returns the currently selected span ID in side-panel mode (first key of detailStates), or null.
export function getSelectedSpanID(detailStates: Map<string, DetailState | TNil>): string | null {
  return detailStates.size > 0 ? (detailStates.keys().next().value as string) : null;
}

// Updating a span selects it in side-panel mode. Inline mode can keep several span details open.
export function updateDetailState(
  detailStates: Map<string, DetailState>,
  detailPanelMode: SpanDetailPanelMode,
  spanID: string,
  update: (detailState: DetailState) => DetailState
): Map<string, DetailState> {
  const detailState = detailStates.get(spanID) ?? DetailState.forDetailPanelMode(detailPanelMode);
  const next = detailPanelMode === 'sidepanel' ? new Map<string, DetailState>() : new Map(detailStates);
  return next.set(spanID, update(detailState));
}

type SubSection = 'tags' | 'process' | 'spanFields' | 'scope' | 'warnings';

// Centralizes toggle behavior for span detail subsections.
export function applyDetailSubsectionToggle(
  detailStates: Map<string, DetailState>,
  detailPanelMode: SpanDetailPanelMode,
  spanID: string,
  subSection: SubSection
): Map<string, DetailState> {
  return updateDetailState(detailStates, detailPanelMode, spanID, detailState => {
    if (subSection === 'tags') return detailState.toggleTags();
    if (subSection === 'process') return detailState.toggleProcess();
    if (subSection === 'spanFields') return detailState.toggleSpanFields();
    if (subSection === 'scope') return detailState.toggleScope();
    return detailState.toggleWarnings();
  });
}
