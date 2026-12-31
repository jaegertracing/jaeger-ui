// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

vi.mock('./scroll-page');

import { scrollBy, scrollTo } from './scroll-page';
import ScrollManager from './ScrollManager';

const SPAN_HEIGHT = 2;

function getTrace() {
  const spans = [];
  const spanMap = new Map();
  const trace = {
    spans,
    duration: 2000,
    startTime: 1000,
    spanMap,
    rootSpans: [],
  };
  for (let i = 0; i < 10; i++) {
    const span = { duration: 1, startTime: 1000, spanID: (i + 1).toString() };
    spans.push(span);
    spanMap.set((i + 1).toString(), span);
  }
  return trace;
}

function getAccessors() {
  return {
    getViewRange: jest.fn(() => [0, 1]),
    getSearchMatchIDs: jest.fn(),
    getViewHeight: jest.fn(() => SPAN_HEIGHT * 2),
    getBottomRowIndexVisible: jest.fn(),
    getTopRowIndexVisible: jest.fn(),
    getRowPosition: jest.fn(),
    mapRowIndexToSpanIndex: jest.fn(n => n),
    mapSpanIndexToRowIndex: jest.fn(n => n),
  };
}

describe('ScrollManager', () => {
  let trace;
  let accessors;
  let manager;

  beforeEach(() => {
    scrollBy.mockReset();
    scrollTo.mockReset();
    trace = getTrace();
    accessors = getAccessors();
    manager = new ScrollManager(trace, { scrollBy, scrollTo });
    manager.setAccessors(accessors);
  });

  it('saves the accessors', () => {
    const n = Math.random();
    manager.setAccessors(n);
    expect(manager._accessors).toBe(n);
  });

  describe('_scrollPast()', () => {
    it('throws if accessors is not set', () => {
      manager.setAccessors(null);
      expect(() => manager._scrollPast(0, 1)).toThrow('Accessors not set');
    });

    it('is a noop if an invalid rowPosition is returned by the accessors', () => {
      const oldWarn = console.warn;

      console.warn = () => {};
      manager._scrollPast(null, null);
      expect(accessors.getRowPosition.mock.calls.length).toBe(1);
      expect(accessors.getViewHeight.mock.calls.length).toBe(0);
      expect(scrollTo.mock.calls.length).toBe(0);

      console.warn = oldWarn;
    });

    it('scrolls up with direction is `-1`', () => {
      const y = 10;
      const expectTo = y - 0.5 * accessors.getViewHeight();
      accessors.getRowPosition.mockReturnValue({ y, height: SPAN_HEIGHT });
      manager._scrollPast(NaN, -1);
      expect(scrollTo.mock.calls).toEqual([[expectTo]]);
    });

    it('scrolls down with direction `1`', () => {
      const y = 10;
      const vh = accessors.getViewHeight();
      const expectTo = y + SPAN_HEIGHT - 0.5 * vh;
      accessors.getRowPosition.mockReturnValue({ y, height: SPAN_HEIGHT });
      manager._scrollPast(NaN, 1);
      expect(scrollTo.mock.calls).toEqual([[expectTo]]);
    });
  });

  describe('_scrollToVisibleSpan()', () => {
    // Leaves the spans at the given indexes without a row, as the filter or a collapsed ancestor does.
    function removeRowsOf(...spanIndexes) {
      const spanIndexesWithoutRow = new Set(spanIndexes);
      accessors.mapSpanIndexToRowIndex.mockImplementation(i =>
        spanIndexesWithoutRow.has(i) ? undefined : i
      );
    }

    let scrollPastMock;

    beforeEach(() => {
      scrollPastMock = jest.fn();
      manager._scrollPast = scrollPastMock;
    });
    it('throws if accessors is not set', () => {
      manager.setAccessors(null);
      expect(() => manager._scrollToVisibleSpan(1)).toThrow('Accessors not set');
    });
    it('exits if the trace is not set', () => {
      manager.setTrace(null);
      manager._scrollToVisibleSpan(1);
      expect(scrollPastMock.mock.calls.length).toBe(0);
    });

    it('does nothing when no span has a row', () => {
      accessors.mapRowIndexToSpanIndex.mockReturnValue(undefined);
      manager._scrollToVisibleSpan(1, 0);
      manager._scrollToVisibleSpan(-1);
      expect(scrollPastMock).not.toHaveBeenCalled();
    });

    it('does nothing if already at the boundary', () => {
      accessors.getTopRowIndexVisible.mockReturnValue(0);
      accessors.getBottomRowIndexVisible.mockReturnValue(trace.spans.length - 1);
      manager._scrollToVisibleSpan(-1);
      expect(scrollPastMock.mock.calls.length).toBe(0);
      manager._scrollToVisibleSpan(1);
      expect(scrollPastMock.mock.calls.length).toBe(0);
    });

    it('centers the current top or bottom span', () => {
      accessors.getTopRowIndexVisible.mockReturnValue(5);
      accessors.getBottomRowIndexVisible.mockReturnValue(5);
      manager._scrollToVisibleSpan(-1);
      expect(scrollPastMock).toHaveBeenLastCalledWith(5, -1);
      manager._scrollToVisibleSpan(1);
      expect(scrollPastMock).toHaveBeenLastCalledWith(5, 1);
    });

    it('skips spans that are out of view', () => {
      trace.spans[4].startTime = trace.startTime + trace.duration * 0.5;
      accessors.getViewRange = () => [0.4, 0.6];
      accessors.getTopRowIndexVisible.mockReturnValue(trace.spans.length - 1);
      accessors.getBottomRowIndexVisible.mockReturnValue(0);
      manager._scrollToVisibleSpan(1);
      expect(scrollPastMock).toHaveBeenLastCalledWith(4, 1);
      manager._scrollToVisibleSpan(-1);
      expect(scrollPastMock).toHaveBeenLastCalledWith(4, -1);
    });

    it('skips spans that do not match the text search', () => {
      accessors.getTopRowIndexVisible.mockReturnValue(trace.spans.length - 1);
      accessors.getBottomRowIndexVisible.mockReturnValue(0);
      accessors.getSearchMatchIDs = () => new Set([trace.spans[4].spanID]);
      manager._scrollToVisibleSpan(1);
      expect(scrollPastMock).toHaveBeenLastCalledWith(4, 1);
      manager._scrollToVisibleSpan(-1);
      expect(scrollPastMock).toHaveBeenLastCalledWith(4, -1);
    });

    it('does nothing when the search has matches but the filter hides them all', () => {
      accessors.getSearchMatchIDs = () => new Set();
      manager._scrollToVisibleSpan(1, 0);
      expect(manager._scrollPast).not.toHaveBeenCalled();
      expect(accessors.mapSpanIndexToRowIndex).not.toHaveBeenCalled();
    });

    it('skips spans that the filter hides', () => {
      accessors.getTopRowIndexVisible.mockReturnValue(trace.spans.length - 1);
      accessors.getBottomRowIndexVisible.mockReturnValue(0);
      removeRowsOf(1, 2, 3);
      manager._scrollToVisibleSpan(1);
      expect(scrollPastMock).toHaveBeenLastCalledWith(4, 1);
    });

    it('falls back to the first span with a row when the filter hides the boundary span', () => {
      accessors.getTopRowIndexVisible.mockReturnValue(5);
      accessors.getBottomRowIndexVisible.mockReturnValue(5);
      removeRowsOf(0, 1);
      accessors.getSearchMatchIDs = () => new Set([trace.spans[7].spanID]);
      manager._scrollToVisibleSpan(-1);
      expect(scrollPastMock).toHaveBeenLastCalledWith(2, -1);
    });

    it('falls back to the last span with a row when the filter hides the trailing spans', () => {
      const n = trace.spans.length;
      accessors.getTopRowIndexVisible.mockReturnValue(5);
      accessors.getBottomRowIndexVisible.mockReturnValue(5);
      removeRowsOf(n - 1, n - 2);
      accessors.getSearchMatchIDs = () => new Set([trace.spans[0].spanID]);
      manager._scrollToVisibleSpan(1);
      expect(scrollPastMock).toHaveBeenLastCalledWith(n - 3, 1);
    });

    it('does nothing when the filter hides every span', () => {
      accessors.getTopRowIndexVisible.mockReturnValue(5);
      accessors.getBottomRowIndexVisible.mockReturnValue(5);
      removeRowsOf(...trace.spans.keys());
      manager._scrollToVisibleSpan(-1);
      manager._scrollToVisibleSpan(1);
      expect(scrollPastMock).not.toHaveBeenCalled();
    });

    it('scrolls to boundary when scrolling away from closest spanID in findMatches', () => {
      const closetFindMatchesSpanID = 4;
      accessors.getTopRowIndexVisible.mockReturnValue(closetFindMatchesSpanID - 1);
      accessors.getBottomRowIndexVisible.mockReturnValue(closetFindMatchesSpanID + 1);
      accessors.getSearchMatchIDs = () => new Set([trace.spans[closetFindMatchesSpanID].spanID]);

      manager._scrollToVisibleSpan(1);
      expect(scrollPastMock).toHaveBeenLastCalledWith(trace.spans.length - 1, 1);

      manager._scrollToVisibleSpan(-1);
      expect(scrollPastMock).toHaveBeenLastCalledWith(0, -1);
    });

    it('scrolls to last visible row when boundary is under a collapsed parent', () => {
      const parentOfLastRowWithCollapsedChildrenIndex = trace.spans.length - 2;

      accessors.getBottomRowIndexVisible.mockReturnValue(0);
      removeRowsOf(trace.spans.length - 1);
      accessors.getSearchMatchIDs = () => new Set([trace.spans[0].spanID]);

      manager._scrollToVisibleSpan(1);
      expect(scrollPastMock).toHaveBeenLastCalledWith(parentOfLastRowWithCollapsedChildrenIndex, 1);
    });

    it('scrolls to index 0 when scrolling down and index 0 is the only match', () => {
      accessors.getTopRowIndexVisible.mockReturnValue(5);
      accessors.getBottomRowIndexVisible.mockReturnValue(5);
      accessors.getSearchMatchIDs = () => new Set([trace.spans[0].spanID]);

      manager._scrollToVisibleSpan(1, 0);
      expect(scrollPastMock).toHaveBeenLastCalledWith(0, 1);
    });

    it('scrolls to correct span when startRow is provided and mapping is not 1:1', () => {
      // Mock non-1:1 mapping: row 2 maps to span 4, and span 4 maps to row 2
      accessors.mapRowIndexToSpanIndex.mockImplementation(r => (r === 2 ? 4 : r));
      accessors.mapSpanIndexToRowIndex.mockImplementation(s => (s === 4 ? 2 : s));
      accessors.getSearchMatchIDs = () => new Set([trace.spans[4].spanID]);

      manager._scrollToVisibleSpan(1, 2);
      expect(accessors.mapRowIndexToSpanIndex).toHaveBeenCalledWith(2);
      expect(scrollPastMock).toHaveBeenLastCalledWith(2, 1);
    });

    it('scrolls to index 0 when scrolling up and index 0 is the only match', () => {
      accessors.getTopRowIndexVisible.mockReturnValue(1);
      accessors.getBottomRowIndexVisible.mockReturnValue(1);
      accessors.getSearchMatchIDs = () => new Set([trace.spans[0].spanID]);

      manager._scrollToVisibleSpan(-1);
      expect(scrollPastMock).toHaveBeenLastCalledWith(0, -1);
    });

    describe('scrollToNextVisibleSpan() and scrollToPrevVisibleSpan()', () => {
      beforeEach(() => {
        // spans 0 and 4 are top-level and collapsed, so the other spans, their descendants, have no rows
        removeRowsOf(1, 2, 3, 5, 6, 7, 8, 9);
        // set which spans are "in-view"
        accessors.getTopRowIndexVisible.mockReturnValue(trace.spans.length - 1);
        accessors.getBottomRowIndexVisible.mockReturnValue(0);
      });

      it('skips spans that have no row because their parent is collapsed', () => {
        manager.scrollToNextVisibleSpan();
        expect(scrollPastMock).toHaveBeenLastCalledWith(4, 1);
        manager.scrollToPrevVisibleSpan();
        expect(scrollPastMock).toHaveBeenLastCalledWith(4, -1);
      });
    });

    describe('scrollToFirstVisibleSpan', () => {
      beforeEach(() => {
        jest.spyOn(manager, '_scrollToVisibleSpan').mockImplementationOnce();
      });

      it('calls _scrollToVisibleSpan searching downwards from first span', () => {
        manager.scrollToFirstVisibleSpan();
        expect(manager._scrollToVisibleSpan).toHaveBeenCalledWith(1, 0);
      });
    });
  });

  describe('search match stepping', () => {
    let scrollPastMock;

    const matchIDs = (...spanIndexes) => new Set(spanIndexes.map(i => trace.spans[i].spanID));

    beforeEach(() => {
      scrollPastMock = jest.fn();
      manager._scrollPast = scrollPastMock;
    });

    it('throws if accessors are not set', () => {
      manager.setAccessors(null);
      expect(() => manager.scrollToNextSearchMatch()).toThrow('Accessors not set');
    });

    it('moves to the next match one at a time and wraps around at the end', () => {
      accessors.getSearchMatchIDs = () => matchIDs(2, 5);

      expect(manager.scrollToNextSearchMatch(null)).toBe(trace.spans[2].spanID);
      expect(scrollPastMock).toHaveBeenLastCalledWith(2, 1);

      expect(manager.scrollToNextSearchMatch(trace.spans[2].spanID)).toBe(trace.spans[5].spanID);
      expect(scrollPastMock).toHaveBeenLastCalledWith(5, 1);

      expect(manager.scrollToNextSearchMatch(trace.spans[5].spanID)).toBe(trace.spans[2].spanID);
      expect(scrollPastMock).toHaveBeenLastCalledWith(2, 1);
      expect(scrollPastMock).toHaveBeenCalledTimes(3);
    });

    it('moves to the previous match one at a time and wraps around at the start', () => {
      accessors.getSearchMatchIDs = () => matchIDs(2, 5);

      expect(manager.scrollToPrevSearchMatch(null)).toBe(trace.spans[5].spanID);
      expect(scrollPastMock).toHaveBeenLastCalledWith(5, -1);

      expect(manager.scrollToPrevSearchMatch(trace.spans[5].spanID)).toBe(trace.spans[2].spanID);
      expect(scrollPastMock).toHaveBeenLastCalledWith(2, -1);

      expect(manager.scrollToPrevSearchMatch(trace.spans[2].spanID)).toBe(trace.spans[5].spanID);
      expect(scrollPastMock).toHaveBeenLastCalledWith(5, -1);
      expect(scrollPastMock).toHaveBeenCalledTimes(3);
    });

    it('continues in the same direction when the current match has no row', () => {
      accessors.getSearchMatchIDs = () => matchIDs(1, 2, 5);
      accessors.mapSpanIndexToRowIndex.mockImplementation(i => (i === 2 ? undefined : i));

      expect(manager.scrollToNextSearchMatch(trace.spans[2].spanID)).toBe(trace.spans[5].spanID);
      expect(scrollPastMock).toHaveBeenLastCalledWith(5, 1);
      expect(manager.scrollToPrevSearchMatch(trace.spans[2].spanID)).toBe(trace.spans[1].spanID);
      expect(scrollPastMock).toHaveBeenLastCalledWith(1, -1);
      expect(manager.scrollToNextSearchMatch(trace.spans[5].spanID)).toBe(trace.spans[1].spanID);
      expect(manager.scrollToPrevSearchMatch(trace.spans[1].spanID)).toBe(trace.spans[5].spanID);
    });

    it('starts at the first or last match when the current span is not a match', () => {
      accessors.getSearchMatchIDs = () => matchIDs(1, 2, 5);

      expect(manager.scrollToNextSearchMatch(trace.spans[0].spanID)).toBe(trace.spans[1].spanID);
      expect(scrollPastMock).toHaveBeenLastCalledWith(1, 1);
      expect(manager.scrollToPrevSearchMatch(trace.spans[0].spanID)).toBe(trace.spans[5].spanID);
      expect(scrollPastMock).toHaveBeenLastCalledWith(5, -1);
    });

    it('skips matches without a row because of a filter or a collapsed parent', () => {
      accessors.getSearchMatchIDs = () => matchIDs(1, 2, 5);
      accessors.mapSpanIndexToRowIndex.mockImplementation(i => (i === 2 ? undefined : i));

      expect(manager.scrollToNextSearchMatch(trace.spans[1].spanID)).toBe(trace.spans[5].spanID);
      expect(scrollPastMock).toHaveBeenLastCalledWith(5, 1);
      expect(manager.scrollToPrevSearchMatch(trace.spans[5].spanID)).toBe(trace.spans[1].spanID);
      expect(scrollPastMock).toHaveBeenLastCalledWith(1, -1);
    });

    it('maps the span index to its row index before scrolling', () => {
      accessors.getSearchMatchIDs = () => matchIDs(4);
      accessors.mapSpanIndexToRowIndex.mockImplementation(i => (i === 4 ? 7 : i));

      expect(manager.scrollToNextSearchMatch()).toBe(trace.spans[4].spanID);
      expect(scrollPastMock).toHaveBeenLastCalledWith(7, 1);
    });

    it('keeps a match whose row index is zero', () => {
      accessors.getSearchMatchIDs = () => matchIDs(0);

      expect(manager.scrollToNextSearchMatch()).toBe(trace.spans[0].spanID);
      expect(manager.scrollToPrevSearchMatch()).toBe(trace.spans[0].spanID);
      expect(scrollPastMock).toHaveBeenNthCalledWith(1, 0, 1);
      expect(scrollPastMock).toHaveBeenNthCalledWith(2, 0, -1);
    });

    it('wraps to the only visible match when hidden matches bracket it', () => {
      accessors.getSearchMatchIDs = () => matchIDs(0, 2, 4);
      accessors.mapSpanIndexToRowIndex.mockImplementation(i => (i === 2 ? 2 : undefined));

      expect(manager.scrollToNextSearchMatch(trace.spans[0].spanID)).toBe(trace.spans[2].spanID);
      expect(manager.scrollToNextSearchMatch(trace.spans[2].spanID)).toBe(trace.spans[2].spanID);
      expect(manager.scrollToPrevSearchMatch(trace.spans[4].spanID)).toBe(trace.spans[2].spanID);
      expect(scrollPastMock).toHaveBeenNthCalledWith(1, 2, 1);
      expect(scrollPastMock).toHaveBeenNthCalledWith(2, 2, 1);
      expect(scrollPastMock).toHaveBeenNthCalledWith(3, 2, -1);
    });

    it('does nothing when there is no search or no match has a row', () => {
      expect(manager.scrollToNextSearchMatch()).toBeNull();
      expect(manager.scrollToPrevSearchMatch()).toBeNull();

      accessors.getSearchMatchIDs = () => new Set();
      expect(manager.scrollToNextSearchMatch()).toBeNull();

      accessors.getSearchMatchIDs = () => matchIDs(2);
      accessors.mapSpanIndexToRowIndex.mockReturnValue(undefined);
      expect(manager.scrollToNextSearchMatch()).toBeNull();
      expect(manager.scrollToPrevSearchMatch()).toBeNull();
      expect(scrollPastMock).not.toHaveBeenCalled();
    });

    it('does nothing without a trace', () => {
      manager.setTrace(null);
      accessors.getSearchMatchIDs = () => matchIDs(2);
      expect(manager.scrollToNextSearchMatch()).toBeNull();
      expect(scrollPastMock).not.toHaveBeenCalled();
    });
  });

  describe('scrollPageDown() and scrollPageUp()', () => {
    it('scrolls by +/~ viewHeight when invoked', () => {
      manager.scrollPageDown();
      expect(scrollBy).toHaveBeenLastCalledWith(0.95 * accessors.getViewHeight(), true);
      manager.scrollPageUp();
      expect(scrollBy).toHaveBeenLastCalledWith(-0.95 * accessors.getViewHeight(), true);
    });

    it('is a no-op if _accessors or _scroller is not defined', () => {
      manager._accessors = null;
      manager.scrollPageDown();
      manager.scrollPageUp();
      expect(scrollBy.mock.calls.length).toBe(0);
      manager._accessors = accessors;
      manager._scroller = null;
      manager.scrollPageDown();
      manager.scrollPageUp();
      expect(scrollBy.mock.calls.length).toBe(0);
    });
  });

  describe('destroy()', () => {
    it('disposes', () => {
      expect(manager._trace).toBeDefined();
      expect(manager._accessors).toBeDefined();
      expect(manager._scroller).toBeDefined();
      manager.destroy();
      expect(manager._trace).not.toBeDefined();
      expect(manager._accessors).not.toBeDefined();
      expect(manager._scroller).not.toBeDefined();
    });
  });
});
