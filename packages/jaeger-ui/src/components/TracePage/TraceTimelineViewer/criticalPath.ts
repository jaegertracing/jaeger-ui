// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { CriticalPathSection } from '../../../types/critical_path';
import { IOtelSpan, IOtelTrace } from '../../../types/otel';
import { TreeMode } from '../spanFilter';

function mergeChildrenCriticalPath(
  trace: IOtelTrace,
  spanID: string,
  criticalPath: CriticalPathSection[]
): CriticalPathSection[] {
  if (!criticalPath) {
    return [];
  }
  // Define an array to store the IDs of the span and its descendants (if the span is collapsed)
  const allRequiredSpanIds = new Set<string>([spanID]);

  // Use pre-built spanMap
  const spanMap = trace.spanMap;

  // If the span is collapsed, recursively find all of its descendants.
  const findAllDescendants = (span: IOtelSpan) => {
    if (span.hasChildren && span.childSpans.length > 0) {
      span.childSpans.forEach(child => {
        allRequiredSpanIds.add(child.spanID);
        findAllDescendants(child);
      });
    }
  };

  // Start from the initially selected span
  const startingSpan = spanMap.get(spanID);
  if (startingSpan) {
    findAllDescendants(startingSpan);
  }

  const criticalPathSections: CriticalPathSection[] = [];
  criticalPath.forEach(each => {
    if (allRequiredSpanIds.has(each.spanID)) {
      if (criticalPathSections.length !== 0 && each.sectionEnd === criticalPathSections[0].sectionStart) {
        // Merge Critical Paths if they are consecutive
        criticalPathSections[0].sectionStart = each.sectionStart;
      } else {
        criticalPathSections.unshift({ ...each });
      }
    }
  });

  return criticalPathSections;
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
  const collectFromSubtree = (s: IOtelSpan, sections: CriticalPathSection[]) => {
    const spanSections = pathBySpanID.get(s.spanID);
    if (spanSections) {
      for (const section of spanSections) {
        sections.push({ ...section });
      }
    }
    for (const child of s.childSpans) {
      if (treeMode === 'lift' && !filteredOutSpanIDs.has(child.spanID)) continue;
      collectFromSubtree(child, sections);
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
  trace: IOtelTrace,
  span: IOtelSpan,
  criticalPath: CriticalPathSection[],
  pathBySpanID: ReturnType<typeof buildCriticalPathIndex>,
  prunedPaths: Map<string, CriticalPathSection[]>
) {
  if (isCollapsed) {
    return mergeChildrenCriticalPath(trace, span.spanID, criticalPath);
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
  const pruned = buildPrunedCriticalPaths(index, filteredOutSpanIDs, trace.spans, treeMode);

  return {
    sectionsFor(span, isCollapsed, hasFilteredOutChildren) {
      return getVisibleCriticalPathSections(
        isCollapsed,
        hasFilteredOutChildren,
        trace,
        span,
        criticalPath,
        index,
        pruned
      );
    },
  };
}
