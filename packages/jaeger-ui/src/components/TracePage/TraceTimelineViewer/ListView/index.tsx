// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';

const { useRef, useReducer, useCallback, useImperativeHandle, forwardRef } = React;

import Positions from './Positions';
import { TNil } from '../../../../types';

type TWrapperProps = {
  style: React.CSSProperties;
  ref: (elm: HTMLDivElement | null) => void;
  onScroll?: () => void;
};

/**
 * @typedef
 */
type TListViewProps = {
  /**
   * Number of elements in the list.
   */
  dataLength: number;
  /**
   * Convert item index (number) to the key (string). ListView uses both indexes
   * and keys to handle the addtion of new rows.
   */
  getIndexFromKey: (key: string) => number;
  /**
   * Convert item key (string) to the index (number). ListView uses both indexes
   * and keys to handle the addtion of new rows.
   */
  getKeyFromIndex: (index: number) => string;
  /**
   * Number of items to draw and add to the DOM, initially.
   */
  initialDraw?: number;
  /**
   * The parent provides fallback height measurements when there is not a
   * rendered element to measure.
   */
  itemHeightGetter: (index: number, key: string) => number;
  /**
   * Function that renders an item; rendered items are added directly to the
   * DOM, they are not wrapped in list item wrapper HTMLElement.
   */
  // itemRenderer(itemKey, style, i, attrs)
  itemRenderer: (
    itemKey: string,
    style: Record<string, string | number>,
    index: number,
    attributes: Record<string, string>
  ) => React.ReactNode;
  /**
   * `className` for the HTMLElement that holds the items.
   */
  itemsWrapperClassName?: string;
  /**
   * When adding new items to the DOM, this is the number of items to add above
   * and below the current view. E.g. if list is 100 items and is srcolled
   * halfway down (so items [46, 55] are in view), then when a new range of
   * items is rendered, it will render items `46 - viewBuffer` to
   * `55 + viewBuffer`.
   */
  viewBuffer: number;
  /**
   * The minimum number of items offscreen in either direction; e.g. at least
   * `viewBuffer` number of items must be off screen above and below the
   * current view, or more items will be rendered.
   */
  viewBufferMin: number;
  /**
   * When `true`, expect `_wrapperElm` to have `overflow: visible` and to,
   * essentially, be tall to the point the entire page will will end up
   * scrolling as a result of the ListView. Similar to react-virtualized
   * window scroller.
   *
   * - Ref: https://bvaughn.github.io/react-virtualized/#/components/WindowScroller
   * - Ref:https://github.com/bvaughn/react-virtualized/blob/497e2a1942529560681d65a9ef9f5e9c9c9a49ba/docs/WindowScroller.md
   */
  windowScroller?: boolean;
  /**
   * Content above the list, such as the page header, can move it without a scroll or resize.
   * When this value changes, the list measures its document offset again.
   */
  topOffsetKey?: unknown;
};

const DEFAULT_INITIAL_DRAW = 300;

export interface ListViewRef {
  getViewHeight: () => number;
  getBottomVisibleIndex: () => number;
  getTopVisibleIndex: () => number;
  getRowPosition: (index: number) => { height: number; y: number };
  getDrawnRange: () => { start: number; end: number };
  getDrawnItemCount: () => number;
  forceUpdate: () => void;
}

/**
 * Virtualized list view component, for the most part, only renders the window
 * of items that are in-view with some buffer before and after. Listens for
 * scroll events and updates which items are rendered. See react-virtualized
 * for a suite of components with similar, but generalized, functinality.
 * https://github.com/bvaughn/react-virtualized
 */
const ListView = forwardRef<ListViewRef, TListViewProps>((props, ref) => {
  const yPositionsRef = useRef(new Positions(200));
  const knownHeightsRef = useRef(new Map<string, number>());

  const startIndexDrawnRef = useRef(2 ** 20);
  const endIndexDrawnRef = useRef(-(2 ** 20));
  const drawnItemCountRef = useRef(0);
  const startIndexRef = useRef(0);
  const endIndexRef = useRef(0);
  const viewHeightRef = useRef(-1);
  const scrollTopRef = useRef(-1);
  const isScrolledOrResizedRef = useRef(false);

  const htmlTopOffsetRef = useRef(-1);
  const htmlElmRef = useRef<HTMLElement>(document.documentElement as unknown as HTMLElement);
  const wrapperElmRef = useRef<HTMLElement | TNil>(undefined);
  const itemHolderElmRef = useRef<HTMLElement | TNil>(undefined);

  const [, forceUpdate] = useReducer(x => x + 1, 0);

  const getViewHeight = useCallback(() => viewHeightRef.current, []);

  const { getKeyFromIndex, itemHeightGetter } = props;
  const _getHeight = useCallback(
    (i: number) => {
      const key = getKeyFromIndex(i);
      const known = knownHeightsRef.current.get(key);
      if (known != null && known === known) {
        return known;
      }
      return itemHeightGetter(i, key);
    },
    [getKeyFromIndex, itemHeightGetter]
  );

  const getBottomVisibleIndex = useCallback(() => {
    const bottomY = scrollTopRef.current + viewHeightRef.current;
    return yPositionsRef.current.findFloorIndex(bottomY, _getHeight);
  }, [_getHeight]);

  const getTopVisibleIndex = useCallback(
    () => yPositionsRef.current.findFloorIndex(scrollTopRef.current, _getHeight),
    [_getHeight]
  );

  const getRowPosition = useCallback(
    (index: number): { height: number; y: number } => yPositionsRef.current.getRowPosition(index, _getHeight),
    [_getHeight]
  );

  useImperativeHandle(
    ref,
    () => ({
      getViewHeight,
      getBottomVisibleIndex,
      getTopVisibleIndex,
      getRowPosition,
      getDrawnRange: () => ({ start: startIndexDrawnRef.current, end: endIndexDrawnRef.current }),
      getDrawnItemCount: () => drawnItemCountRef.current,
      forceUpdate,
    }),
    [getBottomVisibleIndex, getRowPosition, getTopVisibleIndex, getViewHeight, forceUpdate]
  );

  const _calcViewIndexes = useCallback(() => {
    const useRoot = props.windowScroller;
    if (!useRoot) {
      if (!wrapperElmRef.current) {
        viewHeightRef.current = -1;
        startIndexRef.current = 0;
        endIndexRef.current = 0;
        return;
      }
      viewHeightRef.current = wrapperElmRef.current.clientHeight;
      scrollTopRef.current = wrapperElmRef.current.scrollTop;
    } else {
      viewHeightRef.current = window.innerHeight - htmlTopOffsetRef.current;
      scrollTopRef.current = window.scrollY;
    }
    const yStart = scrollTopRef.current;
    const yEnd = scrollTopRef.current + viewHeightRef.current;
    startIndexRef.current = yPositionsRef.current.findFloorIndex(yStart, _getHeight);
    endIndexRef.current = yPositionsRef.current.findFloorIndex(yEnd, _getHeight);
  }, [props.windowScroller, _getHeight]);

  const _positionList = useCallback(() => {
    isScrolledOrResizedRef.current = false;
    if (!wrapperElmRef.current) {
      return;
    }
    _calcViewIndexes();
    const maxStart =
      props.viewBufferMin > startIndexRef.current ? 0 : startIndexRef.current - props.viewBufferMin;
    const minEnd =
      props.viewBufferMin < props.dataLength - endIndexRef.current
        ? endIndexRef.current + props.viewBufferMin
        : props.dataLength - 1;
    if (maxStart < startIndexDrawnRef.current || minEnd > endIndexDrawnRef.current) {
      forceUpdate();
    }
  }, [props.dataLength, props.viewBufferMin, _calcViewIndexes]);

  const _isViewChanged = useCallback(() => {
    if (!wrapperElmRef.current) {
      return false;
    }
    const useRoot = props.windowScroller;
    // Use the same scroll source as _calcViewIndexes: window.scrollY for windowScroller,
    // wrapperElmRef.current.scrollTop otherwise, to avoid cross-browser inconsistencies.
    const clientHeight = useRoot
      ? window.innerHeight - htmlTopOffsetRef.current
      : wrapperElmRef.current.clientHeight;
    const currentScrollTop = useRoot ? window.scrollY : wrapperElmRef.current.scrollTop;
    return clientHeight !== viewHeightRef.current || currentScrollTop !== scrollTopRef.current;
  }, [props.windowScroller]);

  const _onScroll = useCallback(() => {
    if (!isScrolledOrResizedRef.current) {
      isScrolledOrResizedRef.current = true;
      window.requestAnimationFrame(_positionList);
    }
  }, [_positionList]);

  const _scanItemHeights = useCallback(() => {
    const getIndexFromKey = props.getIndexFromKey;
    if (!itemHolderElmRef.current) {
      return;
    }
    let lowDirtyKey = null;
    let highDirtyKey = null;
    let isDirty = false;
    const nodes = itemHolderElmRef.current.childNodes;
    const max = nodes.length;
    for (let i = 0; i < max; i++) {
      const node = nodes[i] as HTMLElement;
      const itemKey = node.getAttribute('data-item-key');
      if (!itemKey) {
        console.warn('itemKey not found');
        continue;
      }
      const measureSrc: Element = node.firstElementChild || node;
      const observed = measureSrc.clientHeight;
      const known = knownHeightsRef.current.get(itemKey);
      if (observed !== known) {
        knownHeightsRef.current.set(itemKey, observed);
        if (!isDirty) {
          isDirty = true;
          lowDirtyKey = highDirtyKey = itemKey;
        } else {
          highDirtyKey = itemKey;
        }
      }
    }
    if (lowDirtyKey != null && highDirtyKey != null) {
      const imin = getIndexFromKey(lowDirtyKey);
      const imax = highDirtyKey === lowDirtyKey ? imin : getIndexFromKey(highDirtyKey);
      yPositionsRef.current.calcHeights(imax, _getHeight, imin);
      forceUpdate();
    }
  }, [props.getIndexFromKey, _getHeight]);

  const _initWrapper = useCallback(
    (elm: HTMLDivElement | null) => {
      wrapperElmRef.current = elm;
      if (!props.windowScroller && elm) {
        viewHeightRef.current = elm.clientHeight;
      }
    },
    [props.windowScroller]
  );

  const _initItemHolder = useCallback(
    (elm: HTMLDivElement | null) => {
      itemHolderElmRef.current = elm;
      _scanItemHeights();
    },
    [_scanItemHeights]
  );

  // Returns true when the wrapper's document offset changed since the last measurement.
  const _measureTopOffset = useCallback(() => {
    if (!props.windowScroller || !wrapperElmRef.current) {
      return false;
    }
    const { top } = wrapperElmRef.current.getBoundingClientRect();
    const offset = top + htmlElmRef.current.scrollTop;
    if (offset === htmlTopOffsetRef.current) {
      return false;
    }
    htmlTopOffsetRef.current = offset;
    return true;
  }, [props.windowScroller]);

  React.useLayoutEffect(() => {
    if (props.windowScroller) {
      _measureTopOffset();
      window.addEventListener('scroll', _onScroll);
      return () => {
        window.removeEventListener('scroll', _onScroll);
      };
    }
    return undefined;
  }, [props.windowScroller, _onScroll, _measureTopOffset]);

  const didMountRef = useRef(false);

  // We intentionally omit the dependency array here to run after every render,
  // mirroring the old class component's componentDidUpdate.
  // _scanItemHeights is optimized to bail out early if item heights haven't changed.
  // We skip the very first run because _initItemHolder already triggers a scan on mount.
  React.useLayoutEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    if (itemHolderElmRef.current) {
      _scanItemHeights();
    }
  });

  // The view height is derived from the top offset, so a stale value skews the visible row range.
  // Measuring forces a layout, so it only happens when the content above the list changes.
  const lastTopOffsetKeyRef = useRef(props.topOffsetKey);
  React.useLayoutEffect(() => {
    if (lastTopOffsetKeyRef.current === props.topOffsetKey) return;
    lastTopOffsetKeyRef.current = props.topOffsetKey;
    if (_measureTopOffset()) {
      _positionList();
    }
  }, [props.topOffsetKey, _measureTopOffset, _positionList]);

  const {
    dataLength,
    initialDraw = DEFAULT_INITIAL_DRAW,
    itemsWrapperClassName = '',
    itemRenderer,
    viewBuffer,
    viewBufferMin,
  } = props;
  const heightGetter = _getHeight;
  const items: React.ReactNode[] = [];
  let start;
  let end;

  yPositionsRef.current.profileData(dataLength);

  if (!wrapperElmRef.current) {
    start = 0;
    end = (initialDraw < dataLength ? initialDraw : dataLength) - 1;
  } else {
    if (_isViewChanged()) {
      _calcViewIndexes();
    }
    const maxStart = viewBufferMin > startIndexRef.current ? 0 : startIndexRef.current - viewBufferMin;
    const minEnd =
      viewBufferMin < dataLength - endIndexRef.current ? endIndexRef.current + viewBufferMin : dataLength - 1;
    if (maxStart < startIndexDrawnRef.current || minEnd > endIndexDrawnRef.current) {
      start = viewBuffer > startIndexRef.current ? 0 : startIndexRef.current - viewBuffer;
      end = endIndexRef.current + viewBuffer;
      if (end >= dataLength) {
        end = dataLength - 1;
      }
    } else {
      start = startIndexDrawnRef.current;
      end = endIndexDrawnRef.current > dataLength - 1 ? dataLength - 1 : endIndexDrawnRef.current;
    }
  }

  yPositionsRef.current.calcHeights(end, heightGetter, start || -1);

  for (let i = start; i <= end; i++) {
    const { y: top, height } = yPositionsRef.current.getRowPosition(i, heightGetter);
    const style = {
      height,
      top,
      position: 'absolute',
    };
    const itemKey = getKeyFromIndex(i);
    const attrs = { 'data-item-key': itemKey };
    items.push(itemRenderer(itemKey, style, i, attrs));
  }

  // Record what was drawn once the render commits, not while rendering: a render that React
  // discards or repeats (StrictMode, concurrent rendering) must not leave these out of step with
  // the DOM. Scroll handlers and the imperative handle only read them after a commit.
  const drawnItemCount = items.length;
  React.useLayoutEffect(() => {
    startIndexDrawnRef.current = start;
    endIndexDrawnRef.current = end;
    drawnItemCountRef.current = drawnItemCount;
  });

  const wrapperProps: TWrapperProps = {
    style: { position: 'relative' },
    ref: _initWrapper,
  };
  if (!props.windowScroller) {
    wrapperProps.onScroll = _onScroll;
    wrapperProps.style.height = '100%';
    wrapperProps.style.overflowY = 'auto';
  }
  const scrollerStyle = {
    position: 'relative' as const,
    height: yPositionsRef.current.getEstimatedHeight(),
  };

  return (
    <div {...wrapperProps}>
      <div style={scrollerStyle}>
        <div
          style={{
            position: 'absolute',
            top: 0,
            margin: 0,
            padding: 0,
          }}
          className={itemsWrapperClassName}
          ref={_initItemHolder}
        >
          {items}
        </div>
      </div>
    </div>
  );
});

export default ListView;
