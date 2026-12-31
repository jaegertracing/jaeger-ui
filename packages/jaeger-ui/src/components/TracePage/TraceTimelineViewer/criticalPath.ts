// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { CriticalPathSection } from '../../../types/critical_path';
import { IOtelSpan, IOtelTrace } from '../../../types/otel';
import { TreeMode } from '../spanFilter';

/**
 * The critical path sections of a span and all its descendants, with consecutive sections merged
 * into one. It walks the subtree and not the whole critical path, because it runs for every
 * collapsed row on every render. The walk uses no recursion, because a trace can be a chain that
 * is deeper than the call stack.
 */
function mergeChildrenCriticalPath(
  span: IOtelSpan,
  criticalPath: CriticalPathSection[],
  positionsBySpanID: ReadonlyMap<string, ReadonlyArray<number>>
): CriticalPathSection[] {
  const positions: number[] = [];
  const spansToVisit: IOtelSpan[] = [span];
  while (spansToVisit.length > 0) {
    const current = spansToVisit.pop()!;
    for (const position of positionsBySpanID.get(current.spanID) ?? []) {
      positions.push(position);
    }
    for (const child of current.childSpans) {
      spansToVisit.push(child);
    }
  }
  positions.sort((a, b) => a - b);

  // The critical path runs from the end of the trace to its start, so a section continues the
  // previous one when it ends where that one starts.
  const merged: CriticalPathSection[] = [];
  for (const position of positions) {
    const section = criticalPath[position];
    const previous = merged[merged.length - 1];
    if (previous && section.sectionEnd === previous.sectionStart) {
      previous.sectionStart = section.sectionStart;
    } else {
      merged.push({ ...section });
    }
  }
  return merged.reverse();
}

/** The positions in the critical path of the sections of each span. */
function buildPositionIndex(criticalPath: CriticalPathSection[]): ReadonlyMap<string, ReadonlyArray<number>> {
  const result = new Map<string, number[]>();
  criticalPath?.forEach((section, position) => {
    const positions = result.get(section.spanID);
    if (positions) {
      positions.push(position);
    } else {
      result.set(section.spanID, [position]);
    }
  });
  return result;
}

function buildCriticalPathIndex(criticalPath: CriticalPathSection[]) {
  const result = new Map<string, CriticalPathSection[]>();
  if (!criticalPath) return result;

  for (const section of criticalPath) {
    const sections = result.get(section.spanID);
    if (sections) {
      sections.push(section);
    } else {
      result.set(section.spanID, [section]);
    }
  }

  return result;
}

function buildPrunedCriticalPaths(
  pathBySpanID: ReturnType<typeof buildCriticalPathIndex>,
  filteredOutSpanIDs: ReadonlySet<string>,
  spans: ReadonlyArray<IOtelSpan>,
  treeMode: TreeMode
): Map<string, CriticalPathSection[]> {
  if (filteredOutSpanIDs.size === 0) return new Map();
  const result = new Map<string, CriticalPathSection[]>();

  // In lift mode a visible descendant of a filtered-out span has its own bar, so the walk stops at it
  // and only the filtered-out spans' sections bubble up to the nearest visible ancestor.
  // The walk visits a span before its children and the children in order, and uses no recursion,
  // because a filtered-out subtree can be deeper than the call stack.
  const collectFromSubtree = (subtreeRoot: IOtelSpan, sections: CriticalPathSection[]) => {
    const spansToVisit: IOtelSpan[] = [subtreeRoot];
    while (spansToVisit.length > 0) {
      const current = spansToVisit.pop()!;
      for (const section of pathBySpanID.get(current.spanID) ?? []) {
        sections.push({ ...section });
      }
      for (let i = current.childSpans.length - 1; i >= 0; i--) {
        const child = current.childSpans[i];
        if (treeMode === 'lift' && !filteredOutSpanIDs.has(child.spanID)) continue;
        spansToVisit.push(child);
      }
    }
  };

  for (const span of spans) {
    // A filtered-out parent has no bar to carry the sections, and its subtree is already collected
    // on the nearest visible ancestor, so visiting it would only repeat work.
    if (!span.hasChildren || filteredOutSpanIDs.has(span.spanID)) continue;
    const prunedSections: CriticalPathSection[] = [];
    for (const child of span.childSpans) {
      if (filteredOutSpanIDs.has(child.spanID)) {
        collectFromSubtree(child, prunedSections);
      }
    }
    if (prunedSections.length > 0) {
      result.set(span.spanID, prunedSections);
    }
  }
  return result;
}

/**
 * Critical path display invariant: a span's bar shows the critical path sections of
 * itself and all spans without a row beneath it, whether collapsed or filtered out.
 * - Collapsed: mergeChildrenCriticalPath collects the full subtree (pruning-unaware,
 *   which is correct — a collapsed subtree has no rows regardless of filter).
 * - Expanded with filtered-out direct children: own sections + filtered-out sections bubbled up
 *   via buildPrunedCriticalPaths. Only filtered-out direct children need handling because every
 *   filtered-out span has a filtered-out direct child of its nearest visible ancestor on its path, in both
 *   tree modes.
 */
function getVisibleCriticalPathSections(
  isCollapsed: boolean,
  hasFilteredOutChildren: boolean,
  span: IOtelSpan,
  criticalPath: CriticalPathSection[],
  positionsBySpanID: ReturnType<typeof buildPositionIndex>,
  pathBySpanID: ReturnType<typeof buildCriticalPathIndex>,
  prunedPaths: Map<string, CriticalPathSection[]>
) {
  if (isCollapsed) {
    return mergeChildrenCriticalPath(span, criticalPath, positionsBySpanID);
  }

  const ownSections = pathBySpanID.get(span.spanID) ?? [];

  if (hasFilteredOutChildren) {
    // Precomputed map of parent spanID → critical path sections from pruned subtrees.
    const prunedSections = prunedPaths.get(span.spanID);
    if (prunedSections && prunedSections.length > 0) {
      return [...ownSections, ...prunedSections];
    }
  }

  return ownSections;
}

export type CriticalPathContext = {
  sectionsFor(span: IOtelSpan, isCollapsed: boolean, hasFilteredOutChildren: boolean): CriticalPathSection[];
};

export function makeCriticalPathContext(
  trace: IOtelTrace,
  criticalPath: CriticalPathSection[],
  filteredOutSpanIDs: ReadonlySet<string>,
  treeMode: TreeMode = 'remove'
): CriticalPathContext {
  const index = buildCriticalPathIndex(criticalPath);
  const positions = buildPositionIndex(criticalPath);
  const pruned = buildPrunedCriticalPaths(index, filteredOutSpanIDs, trace.spans, treeMode);

  return {
    sectionsFor(span, isCollapsed, hasFilteredOutChildren) {
      return getVisibleCriticalPathSections(
        isCollapsed,
        hasFilteredOutChildren,
        span,
        criticalPath,
        positions,
        index,
        pruned
      );
    },
  };
}
