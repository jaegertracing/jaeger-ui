// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import { TNil } from '../../types';
import { IOtelTrace } from '../../types/otel';
import type { RowState } from './TraceTimelineViewer/generateRowStates';

/**
 * TracePage creates the scroll manager for the keyboard shortcuts. The
 * timeline supplies the rendered rows and their positions on demand.
 */
export type Accessors = {
  getViewRange: () => [number, number];
  getSearchMatchIDs: () => Set<string> | TNil;
  getViewHeight: () => number;
  getBottomRowIndexVisible: () => number;
  getTopRowIndexVisible: () => number;
  getRowPosition: (rowIndex: number) => { height: number; y: number };
  getRows: () => ReadonlyArray<RowState>;
  getScrollTop: () => number;
};

interface IScroller {
  scrollTo: (y: number) => void;
  scrollBy: (yDelta: number, appendToLast?: boolean) => void;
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
    const rows = xrs.getRows();
    const searchMatchIDs = xrs.getSearchMatchIDs();
    if (!rows.length || searchMatchIDs?.size === 0) return;

    const { duration, startTime: traceStartTime } = this._trace;
    const isUp = direction < 0;
    const boundaryRow = startRow ?? (isUp ? xrs.getTopRowIndexVisible() : xrs.getBottomRowIndexVisible());
    if (!rows[boundaryRow]) return;

    // Revisit a partially visible boundary row before moving past it.
    let firstRow = boundaryRow;
    if (startRow == null) {
      const position = xrs.getRowPosition(boundaryRow);
      const viewTop = xrs.getScrollTop();
      const viewBottom = viewTop + xrs.getViewHeight();
      const clipped = position && (isUp ? position.y < viewTop : position.y + position.height > viewBottom);
      if (!clipped) firstRow += direction;
    }
    const [viewStart, viewEnd] = xrs.getViewRange();
    const checkVisibility = viewStart !== 0 || viewEnd !== 1;
    // use NaN as fallback to make flow happy
    const startTime = checkVisibility ? traceStartTime + duration * viewStart : NaN;
    const endTime = checkVisibility ? traceStartTime + duration * viewEnd : NaN;
    const end = isUp ? -1 : rows.length;
    if (firstRow === end) return;
    for (let i = firstRow; i !== end; i += direction) {
      const row = rows[i];
      if (row.isDetail) continue;
      const { span } = row;
      const { duration: spanDuration, spanID, startTime: spanStartTime } = span;
      const spanEndTime = spanStartTime + spanDuration;
      if (checkVisibility && (spanStartTime > endTime || spanEndTime < startTime)) {
        // span is not visible within the view range
        continue;
      }
      if (searchMatchIDs && ('isPrunedPlaceholder' in row || !searchMatchIDs.has(spanID))) {
        // skip to search matches (when searching)
        continue;
      }
      this._scrollPast(i, direction);
      return;
    }
    // With no more matches ahead, scroll to the last eligible row at that end of the list.
    for (let i = end - direction; isUp ? i <= firstRow : i >= firstRow; i -= direction) {
      const row = rows[i];
      if (row.isDetail || (searchMatchIDs && 'isPrunedPlaceholder' in row)) continue;
      this._scrollPast(i, direction);
      return;
    }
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
  }
}
