// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import { TNil } from '../../types';
import { IOtelSpan, IOtelTrace } from '../../types/otel';

/**
 * `Accessors` is necessary because `ScrollManager` needs to be created by
 * `TracePage` so it can be passed into the keyboard shortcut manager. But,
 * `ScrollManager` needs to know about the state of `ListView` and `Positions`,
 * which are very low-level. And, storing their state info in redux or
 * `TracePage#state` would be inefficient because the state info only rarely
 * needs to be accessed (when a keyboard shortcut is triggered). `Accessors`
 * allows that state info to be accessed in a loosely coupled fashion on an
 * as-needed basis.
 */
export type Accessors = {
  getViewRange: () => [number, number];
  getSearchedSpanIDs: () => Set<string> | TNil;
  getCollapsedSpanIDs: () => ReadonlySet<string> | TNil;
  getFilteredOutSpanIDs: () => ReadonlySet<string>;
  getViewHeight: () => number;
  getBottomRowIndexVisible: () => number;
  getTopRowIndexVisible: () => number;
  getRowPosition: (rowIndex: number) => { height: number; y: number };
  // Returns undefined when the row does not exist, which happens when the filter hides every span.
  mapRowIndexToSpanIndex: (rowIndex: number) => number | undefined;
  mapSpanIndexToRowIndex: (spanIndex: number) => number;
};

interface IScroller {
  scrollTo: (y: number) => void;
  scrollBy: (yDelta: number, appendToLast?: boolean) => void;
}

/**
 * Returns `{ hasCollapsedAncestor: true, ... }` if one of the parents of `span` is
 * collapsed.
 *
 * @param {IOtelSpan} span The Span to check for.
 * @param {ReadonlySet<string>} collapsedSubtreeSpanIDs The set of Spans whose children have no
 *                                              rows, either because it is
 *                                              collapsed or has a collapsed parent.
 * @param {ReadonlySet<string>} filteredOutSpanIDs The filtered-out spans. A filtered-out
 *                                        span has no row, so its collapse state
 *                                        has no effect on its lifted descendants.
 * @returns {{ hasCollapsedAncestor: boolean, parentIDs: Set<string> }}
 */
function walkToCollapsedAncestor(
  span: IOtelSpan,
  collapsedSubtreeSpanIDs: ReadonlySet<string>,
  filteredOutSpanIDs: ReadonlySet<string>
) {
  const parentIDs = new Set<string>();
  let current: IOtelSpan | undefined = span.parentSpan;

  while (current) {
    if (!filteredOutSpanIDs.has(current.spanID)) {
      parentIDs.add(current.spanID);
      if (collapsedSubtreeSpanIDs.has(current.spanID)) {
        return { hasCollapsedAncestor: true, parentIDs };
      }
    }
    current = current.parentSpan;
  }
  return { parentIDs, hasCollapsedAncestor: false };
}

/**
 * ScrollManager is intended for scrolling the TracePage. Has two modes, paging
 * and scrolling to the previous or next visible span.
 */
export default class ScrollManager {
  _trace: IOtelTrace | TNil;
  _scroller: IScroller | TNil;
  _accessors: Accessors | TNil;

  constructor(trace: IOtelTrace | TNil, scroller: IScroller) {
    this._trace = trace;
    this._scroller = scroller;
    this._accessors = undefined;
  }

  _scrollPast(rowIndex: number, direction: 1 | -1) {
    const xrs = this._accessors;
    /* istanbul ignore next */
    if (!xrs) {
      throw new Error('Accessors not set');
    }
    const isUp = direction < 0;
    const position = xrs.getRowPosition(rowIndex);
    if (!position) {
      console.warn('Invalid row index');
      return;
    }
    let { y } = position;
    const vh = xrs.getViewHeight();
    if (!isUp) {
      y += position.height;
      // scrollTop is based on the top of the window
      y -= vh;
    }
    y += direction * 0.5 * vh;
    this._scroller?.scrollTo(y);
  }

  _scrollToVisibleSpan(direction: 1 | -1, startRow?: number) {
    const xrs = this._accessors;
    /* istanbul ignore next */
    if (!xrs) {
      throw new Error('Accessors not set');
    }
    if (!this._trace) {
      return;
    }
    const { duration, spans, startTime: traceStartTime } = this._trace;
    const isUp = direction < 0;
    let boundaryRow: number;
    if (startRow != null) {
      boundaryRow = startRow;
    } else if (isUp) {
      boundaryRow = xrs.getTopRowIndexVisible();
    } else {
      boundaryRow = xrs.getBottomRowIndexVisible();
    }
    const spanIndex = xrs.mapRowIndexToSpanIndex(boundaryRow);
    if (spanIndex == null) {
      return;
    }
    if ((spanIndex === 0 && isUp) || (spanIndex === spans.length - 1 && !isUp)) {
      return;
    }
    // fullViewSpanIndex is one row inside the view window unless already at the top or bottom
    let fullViewSpanIndex = spanIndex;
    if (startRow != null) {
      fullViewSpanIndex = spanIndex - direction;
    } else if (spanIndex !== 0 && spanIndex !== spans.length - 1) {
      fullViewSpanIndex -= direction;
    }
    const [viewStart, viewEnd] = xrs.getViewRange();
    const checkVisibility = viewStart !== 0 || viewEnd !== 1;
    // use NaN as fallback to make flow happy
    const startTime = checkVisibility ? traceStartTime + duration * viewStart : NaN;
    const endTime = checkVisibility ? traceStartTime + duration * viewEnd : NaN;
    const findMatches = xrs.getSearchedSpanIDs();
    // A search whose every match the filter hides has nothing to go to; the fallback below would
    // land on a span without a row.
    if (findMatches && findMatches.size === 0) return;
    const filteredOutSpanIDs = xrs.getFilteredOutSpanIDs();
    const _collapsed = xrs.getCollapsedSpanIDs();
    const collapsedSubtreeSpanIDs = _collapsed ? new Set(_collapsed) : null;
    // A span has a row unless it is filtered out or a visible ancestor of it is collapsed. The
    // visible ancestors found on the way are added to the set too, to shorten later walks.
    const hasRow = (span: IOtelSpan): boolean => {
      if (filteredOutSpanIDs.has(span.spanID)) return false;
      if (!collapsedSubtreeSpanIDs) return true;
      const { hasCollapsedAncestor, parentIDs } = walkToCollapsedAncestor(
        span,
        collapsedSubtreeSpanIDs,
        filteredOutSpanIDs
      );
      if (hasCollapsedAncestor) parentIDs.forEach(id => collapsedSubtreeSpanIDs.add(id));
      return !hasCollapsedAncestor;
    };

    const boundary = direction < 0 ? -1 : spans.length;
    let nextSpanIndex: number | undefined;
    for (let i = fullViewSpanIndex + direction; i !== boundary; i += direction) {
      const span = spans[i];
      const { duration: spanDuration, spanID, startTime: spanStartTime } = span;
      const spanEndTime = spanStartTime + spanDuration;
      if (checkVisibility && (spanStartTime > endTime || spanEndTime < startTime)) {
        // span is not visible within the view range
        continue;
      }
      if (findMatches && !findMatches.has(spanID)) {
        // skip to search matches (when searching)
        continue;
      }
      if (!hasRow(span)) {
        continue;
      }
      nextSpanIndex = i;
      break;
    }
    if (nextSpanIndex === undefined || nextSpanIndex === boundary) {
      // might as well scroll to the top or bottom
      nextSpanIndex = boundary - direction;

      // Walk back past the spans without a row, filtered out or inside a collapsed subtree,
      // to the last span that has one.
      while (!hasRow(spans[nextSpanIndex])) {
        nextSpanIndex -= direction;
        if (nextSpanIndex === -1 || nextSpanIndex === spans.length) return;
      }
    }
    const nextRow = xrs.mapSpanIndexToRowIndex(nextSpanIndex);
    this._scrollPast(nextRow, direction);
  }

  /**
   * Sometimes the ScrollManager is created before the trace is loaded. This
   * setter allows the trace to be set asynchronously.
   */
  setTrace(trace: IOtelTrace | TNil) {
    this._trace = trace;
  }

  /**
   * `setAccessors` is bound in the ctor, so it can be passed as a prop to
   * children components.
   */
  setAccessors = (accessors: Accessors) => {
    this._accessors = accessors;
  };

  /**
   * Scrolls around one page down (0.95x). It is bounds in the ctor, so it can
   * be used as a keyboard shortcut handler.
   */
  scrollPageDown = () => {
    if (!this._scroller || !this._accessors) {
      return;
    }
    this._scroller.scrollBy(0.95 * this._accessors.getViewHeight(), true);
  };

  /**
   * Scrolls around one page up (0.95x). It is bounds in the ctor, so it can
   * be used as a keyboard shortcut handler.
   */
  scrollPageUp = () => {
    if (!this._scroller || !this._accessors) {
      return;
    }
    this._scroller.scrollBy(-0.95 * this._accessors.getViewHeight(), true);
  };

  /**
   * Scrolls to the next visible span, ignoring spans that do not match the
   * text filter, if there is one. It is bounds in the ctor, so it can
   * be used as a keyboard shortcut handler.
   */
  scrollToNextVisibleSpan = () => {
    this._scrollToVisibleSpan(1);
  };

  /**
   * Scrolls to the previous visible span, ignoring spans that do not match the
   * text filter, if there is one. It is bounds in the ctor, so it can
   * be used as a keyboard shortcut handler.
   */
  scrollToPrevVisibleSpan = () => {
    this._scrollToVisibleSpan(-1);
  };

  scrollToFirstVisibleSpan = () => {
    this._scrollToVisibleSpan(1, 0);
  };

  destroy() {
    this._trace = undefined;
    this._scroller = undefined;
    this._accessors = undefined;
  }
}
