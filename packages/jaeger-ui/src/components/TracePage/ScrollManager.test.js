// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

vi.mock('./scroll-page');

import { scrollBy, scrollTo } from './scroll-page';
import ScrollManager from './ScrollManager';
import generateRowStates from './TraceTimelineViewer/generateRowStates';
import { specToTrace } from '../../model/test/materializer-otlp';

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

const toRows = spans => spans.map((span, spanIndex) => ({ span, spanIndex, isDetail: false }));

function getAccessors() {
  return {
    getViewRange: jest.fn(() => [0, 1]),
    getSearchMatchIDs: jest.fn(),
    getViewHeight: jest.fn(() => SPAN_HEIGHT * 2),
    getBottomRowIndexVisible: jest.fn(),
    getTopRowIndexVisible: jest.fn(),
    getRowPosition: jest.fn(),
    getRows: jest.fn(),
    getScrollTop: jest.fn(() => 0),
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
    accessors.getRows.mockReturnValue(toRows(trace.spans));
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
      accessors.getRows.mockReturnValue(
        toRows(trace.spans).filter(row => !spanIndexesWithoutRow.has(row.spanIndex))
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
      accessors.getRows.mockReturnValue([]);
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
      accessors.getRowPosition.mockReturnValue({ y: -1, height: 6 });
      manager._scrollToVisibleSpan(-1);
      expect(scrollPastMock).toHaveBeenLastCalledWith(5, -1);
      manager._scrollToVisibleSpan(1);
      expect(scrollPastMock).toHaveBeenLastCalledWith(5, 1);
    });

    it('centers a partially visible search match at either end of the list', () => {
      const last = trace.spans.length - 1;
      accessors.getTopRowIndexVisible.mockReturnValue(0);
      accessors.getBottomRowIndexVisible.mockReturnValue(last);
      accessors.getSearchMatchIDs.mockReturnValue(new Set([trace.spans[0].spanID, trace.spans[last].spanID]));
      accessors.getRowPosition.mockImplementation(index => ({ y: index === 0 ? -1 : 3, height: 2 }));
      manager.scrollToPrevVisibleSpan();
      manager.scrollToNextVisibleSpan();
      expect(scrollPastMock.mock.calls).toEqual([
        [0, -1],
        [last, 1],
      ]);
    });

    it('does not jump back to the final span bar when its inline details are clipped', () => {
      const rows = toRows(trace.spans);
      rows.push({ ...rows.at(-1), isDetail: true });
      accessors.getRows.mockReturnValue(rows);
      accessors.getBottomRowIndexVisible.mockReturnValue(rows.length - 1);
      accessors.getRowPosition.mockReturnValue({ y: 3, height: 10 });

      manager.scrollToNextVisibleSpan();

      expect(scrollPastMock).not.toHaveBeenCalled();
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
      expect(accessors.getRowPosition).not.toHaveBeenCalled();
    });

    it('skips spans that the filter hides', () => {
      accessors.getTopRowIndexVisible.mockReturnValue(trace.spans.length - 1);
      accessors.getBottomRowIndexVisible.mockReturnValue(0);
      removeRowsOf(1, 2, 3);
      manager._scrollToVisibleSpan(1);
      expect(scrollPastMock).toHaveBeenLastCalledWith(1, 1);
      expect(accessors.getRows()[1].span).toBe(trace.spans[4]);
    });

    it('falls back to the first span with a row when the filter hides the boundary span', () => {
      accessors.getTopRowIndexVisible.mockReturnValue(5);
      accessors.getBottomRowIndexVisible.mockReturnValue(5);
      removeRowsOf(0, 1);
      accessors.getSearchMatchIDs = () => new Set([trace.spans[7].spanID]);
      manager._scrollToVisibleSpan(-1);
      expect(scrollPastMock).toHaveBeenLastCalledWith(0, -1);
      expect(accessors.getRows()[0].span).toBe(trace.spans[2]);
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
      removeRowsOf(1, 2);
      accessors.getSearchMatchIDs = () => new Set([trace.spans[4].spanID]);

      manager._scrollToVisibleSpan(1, 2);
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
        accessors.getTopRowIndexVisible.mockReturnValue(1);
        accessors.getBottomRowIndexVisible.mockReturnValue(0);
      });

      it('skips spans that have no row because their parent is collapsed', () => {
        manager.scrollToNextVisibleSpan();
        expect(scrollPastMock).toHaveBeenLastCalledWith(1, 1);
        manager.scrollToPrevVisibleSpan();
        expect(scrollPastMock).toHaveBeenLastCalledWith(0, -1);
      });
    });

    it('walks focused rows in display order and skips placeholders in search', () => {
      const focusedTrace = specToTrace({
        traceID: '0123456789abcdef0123456789abcdef',
        serviceName: 'frontend',
        spans: [
          { spanID: 'root', name: 'root', startTime: 1000, duration: 100 },
          { spanID: 'focus', name: 'focus', parentSpanID: 'root', startTime: 1001, duration: 50 },
          { spanID: 'parent', name: 'parent', parentSpanID: 'focus', startTime: 1002, duration: 40 },
          { spanID: 'pruned', name: 'pruned', parentSpanID: 'parent', startTime: 1003, duration: 1 },
          { spanID: 'shown', name: 'shown', parentSpanID: 'parent', startTime: 1004, duration: 1 },
          { spanID: 'last', name: 'last', parentSpanID: 'focus', startTime: 1006, duration: 1 },
          { spanID: 'outside', name: 'outside', parentSpanID: 'root', startTime: 1090, duration: 1 },
        ],
      });
      manager.setTrace(focusedTrace);
      const filteredOut = new Set([focusedTrace.spans[3].spanID]);
      const { rows } = generateRowStates(
        focusedTrace.spans.slice(1, -1),
        new Set([focusedTrace.spans[0].spanID]),
        filteredOut,
        new Map(),
        'inline'
      );
      expect(rows.map(row => ('isPrunedPlaceholder' in row ? 'placeholder' : row.span.name))).toEqual([
        'focus',
        'parent',
        'shown',
        'placeholder',
        'last',
      ]);
      let boundary = 0;
      accessors.getRows.mockReturnValue(rows);
      accessors.getBottomRowIndexVisible.mockImplementation(() => boundary);
      accessors.getTopRowIndexVisible.mockImplementation(() => boundary);
      scrollPastMock.mockImplementation(index => {
        boundary = index;
      });

      for (let i = 1; i < rows.length; i++) manager.scrollToNextVisibleSpan();
      for (let i = 1; i < rows.length; i++) manager.scrollToPrevVisibleSpan();
      expect(scrollPastMock.mock.calls).toEqual([
        [1, 1],
        [2, 1],
        [3, 1],
        [4, 1],
        [3, -1],
        [2, -1],
        [1, -1],
        [0, -1],
      ]);

      scrollPastMock.mockClear();
      accessors.getSearchMatchIDs.mockReturnValue(
        new Set([rows[1].span.spanID, rows[4].span.spanID, focusedTrace.spans.at(-1).spanID])
      );
      manager.scrollToFirstVisibleSpan();
      manager.scrollToNextVisibleSpan();
      manager.scrollToPrevVisibleSpan();
      expect(scrollPastMock.mock.calls).toEqual([
        [1, 1],
        [4, 1],
        [1, -1],
      ]);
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
