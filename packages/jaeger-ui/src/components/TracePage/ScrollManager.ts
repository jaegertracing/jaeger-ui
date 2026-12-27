// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import { TNil } from '../../types';
import { IOtelTrace } from '../../types/otel';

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
  getSearchMatchIDs: () => Set<string> | TNil;
  getViewHeight: () => number;
  getBottomRowIndexVisible: () => number;
  getTopRowIndexVisible: () => number;
  getRowPosition: (rowIndex: number) => { height: number; y: number };
  // Returns undefined when the row does not exist, which happens when the filter hides every span.
  mapRowIndexToSpanIndex: (rowIndex: number) => number | undefined;
  // Returns undefined when the span has no row, because the filter or a collapsed ancestor hides it.
  mapSpanIndexToRowIndex: (spanIndex: number) => number | undefined;
};

interface IScroller {
  scrollTo: (y: number) => void;
  scrollBy: (yDelta: number, appendToLast?: boolean) => void;
}

type TSearchMatch = { spanID: string; spanIndex: number };
type TSearchMatchCache = {
  spans: IOtelTrace['spans'];
  searchMatchIDs: ReadonlySet<string>;
  matches: TSearchMatch[];
};

/**
 * ScrollManager is intended for scrolling the TracePage. Has two modes, paging
 * and scrolling to the previous or next visible span.
 */
export default class ScrollManager {
  _trace: IOtelTrace | TNil;
  _scroller: IScroller | TNil;
  _accessors: Accessors | TNil;
  _searchMatchCache: TSearchMatchCache | null;

  constructor(trace: IOtelTrace | TNil, scroller: IScroller) {
    this._trace = trace;
    this._scroller = scroller;
    this._accessors = undefined;
    this._searchMatchCache = null;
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
    const searchMatchIDs = xrs.getSearchMatchIDs();
    // A search whose every match the filter hides has nothing to go to; the fallback below would
    // land on a span without a row.
    if (searchMatchIDs && searchMatchIDs.size === 0) return;

    const boundary = direction < 0 ? -1 : spans.length;
    let nextRow: number | undefined;
    for (let i = fullViewSpanIndex + direction; i !== boundary; i += direction) {
      const span = spans[i];
      const { duration: spanDuration, spanID, startTime: spanStartTime } = span;
      const spanEndTime = spanStartTime + spanDuration;
      if (checkVisibility && (spanStartTime > endTime || spanEndTime < startTime)) {
        // span is not visible within the view range
        continue;
      }
      if (searchMatchIDs && !searchMatchIDs.has(spanID)) {
        // skip to search matches (when searching)
        continue;
      }
      nextRow = xrs.mapSpanIndexToRowIndex(i);
      if (nextRow !== undefined) {
        break;
      }
    }
    // Might as well scroll to the top or bottom, which is the span nearest to that end that has a row.
    for (let i = boundary - direction; nextRow === undefined; i -= direction) {
      if (i === -1 || i === spans.length) return;
      nextRow = xrs.mapSpanIndexToRowIndex(i);
    }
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
   * The search matches in tree order, cached for the current trace and match set. Whether a match
   * has a row is checked when stepping, because collapsing a span changes the row mapping without
   * changing the search.
   */
  _searchMatches(): ReadonlyArray<TSearchMatch> {
    const xrs = this._accessors;
    /* istanbul ignore next */
    if (!xrs) {
      throw new Error('Accessors not set');
    }
    const searchMatchIDs = xrs.getSearchMatchIDs();
    if (!this._trace || !searchMatchIDs || searchMatchIDs.size === 0) return [];
    const { spans } = this._trace;
    const cache = this._searchMatchCache;
    if (cache && cache.spans === spans && cache.searchMatchIDs === searchMatchIDs) {
      return cache.matches;
    }
    const matches: TSearchMatch[] = [];
    spans.forEach(({ spanID }, spanIndex) => {
      if (searchMatchIDs.has(spanID)) matches.push({ spanID, spanIndex });
    });
    this._searchMatchCache = { spans, searchMatchIDs, matches };
    return matches;
  }

  _scrollToSearchMatch(direction: 1 | -1, currentSpanID?: string | null): string | null {
    const xrs = this._accessors;
    /* istanbul ignore next */
    if (!xrs) {
      throw new Error('Accessors not set');
    }
    const matches = this._searchMatches();
    if (matches.length === 0) return null;
    const currentIndex = currentSpanID ? matches.findIndex(match => match.spanID === currentSpanID) : -1;
    let index =
      currentIndex === -1
        ? direction > 0
          ? 0
          : matches.length - 1
        : (currentIndex + direction + matches.length) % matches.length;
    // A match hidden by a filter or a collapsed ancestor has no row to scroll to or mark, so keep
    // moving in the same direction until a match with a row is found, wrapping at most once.
    for (let checked = 0; checked < matches.length; checked++) {
      const match = matches[index];
      const rowIndex = xrs.mapSpanIndexToRowIndex(match.spanIndex);
      if (rowIndex !== undefined) {
        this._scrollPast(rowIndex, direction);
        return match.spanID;
      }
      index = (index + direction + matches.length) % matches.length;
    }
    return null;
  }

  /**
   * Moves to the next search match with a row, wrapping from the last match to the first, and
   * returns the span ID of the new current match, or null when no match has a row.
   */
  scrollToNextSearchMatch = (currentSpanID?: string | null): string | null =>
    this._scrollToSearchMatch(1, currentSpanID);

  /**
   * Moves to the previous search match with a row, wrapping from the first match to the last, and
   * returns the span ID of the new current match, or null when no match has a row.
   */
  scrollToPrevSearchMatch = (currentSpanID?: string | null): string | null =>
    this._scrollToSearchMatch(-1, currentSpanID);

  /**
   * Scrolls to the next visible span, ignoring spans that do not match the
   * search text, if there is one. It is bounds in the ctor, so it can
   * be used as a keyboard shortcut handler.
   */
  scrollToNextVisibleSpan = () => {
    this._scrollToVisibleSpan(1);
  };

  /**
   * Scrolls to the previous visible span, ignoring spans that do not match the
   * search text, if there is one. It is bounds in the ctor, so it can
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
    this._searchMatchCache = null;
  }
}
