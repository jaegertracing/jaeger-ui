// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import cx from 'classnames';
import _isEqual from 'lodash/isEqual';

import memoizeOne from 'memoize-one';
import type { Location, NavigateFunction } from 'react-router-dom';
import { makeCriticalPathContext } from './criticalPath';
import generateRowStates, { RowState, RECORDED_TREE, VisibleTree } from './generateRowStates';
import ListView, { ListViewRef } from './ListView';
import PrunedSpanRow from './PrunedSpanRow';
import SpanBarRow from './SpanBarRow';
import DetailState from './SpanDetail/DetailState';
import SpanDetailRow from './SpanDetailRow';
import {
  createViewedBoundsFunc,
  ViewedBoundsFunctionType,
  findServerChildSpan,
  isErrorSpan,
  isKindClient,
  isKindProducer,
  spanContainsErredSpan,
} from './utils';
import { Accessors } from '../ScrollManager';
import { parseUiFind, TExtractUiFindFromStateReturn } from '../../common/UiFindInput';
import getLinks from '../../../model/link-patterns';
import colorGenerator from '../../../utils/color-generator';
import { TNil } from '../../../types';
import { CriticalPathSection } from '../../../types/critical_path';
import { IOtelSpan, IOtelTrace, IAttributes, IEvent } from '../../../types/otel';
import TTraceTimeline from '../../../types/TTraceTimeline';
import { getSelectedSpanID, useDisplayedLayoutStore, useTraceTimelineStore } from './store';
import {
  trackChildrenToggle,
  trackDetailLogItemToggle,
  trackDetailLogsToggle,
  trackDetailProcessToggle,
  trackDetailTagsToggle,
  trackDetailToggle,
} from './store.track';

import './VirtualizedTraceView.css';
import updateUiFind from '../../../utils/update-ui-find';
import { PEER_SERVICE } from '../../../constants/tag-keys';
import withRouteProps from '../../../utils/withRouteProps';
import { evaluateSpanFilter, TreeMode } from '../spanFilter';

type RowStateData = {
  rows: RowState[];
  tree: VisibleTree;
  spanIndexToRowIndex: Map<number, number>;
};

type TVirtualizedTraceViewOwnProps = {
  currentViewRangeTime: [number, number];
  findMatchesIDs: Set<string> | TNil;
  nameColumnWidth: number;
  scrollToFirstVisibleSpan: () => void;
  registerAccessors: (accesors: Accessors) => void;
  trace: IOtelTrace;
  filterTrace: IOtelTrace | TNil;
  criticalPath: CriticalPathSection[];
  spanPillsEnabled: boolean;
  useOtelTerms: boolean;
  // Changes when content above the list moves it; see ListView.
  listTopOffsetKey?: unknown;
};

type TDispatchProps = {
  childrenToggle: (spanID: string) => void;
  clearShouldScrollToFirstUiFindMatch: () => void;
  detailLogItemToggle: (spanID: string, log: IEvent) => void;
  detailLogsToggle: (spanID: string) => void;
  detailWarningsToggle: (spanID: string) => void;
  detailReferencesToggle: (spanID: string) => void;
  detailSpanFieldsToggle: (spanID: string) => void;
  detailScopeToggle: (spanID: string) => void;
  detailProcessToggle: (spanID: string) => void;
  detailTagsToggle: (spanID: string) => void;
  detailToggle: (spanID: string) => void;
  setTrace: (trace: IOtelTrace | TNil, findMatchesIDs: ReadonlySet<string> | TNil) => void;
  focusUiFindMatches: (
    trace: IOtelTrace,
    matches: string | ReadonlySet<string> | TNil,
    allowCollapse?: boolean
  ) => void;
};

type RouteProps = {
  location: Location;
  navigate: NavigateFunction;
};

type TDerivedStateProps = {
  selectedSpanID: string | null;
  filteredOutSpanIDs: ReadonlySet<string>;
  treeMode: TreeMode;
};

type VirtualizedTraceViewProps = TVirtualizedTraceViewOwnProps &
  TDispatchProps &
  TExtractUiFindFromStateReturn &
  TTraceTimeline &
  TDerivedStateProps &
  RouteProps;

// export for tests
export const DEFAULT_HEIGHTS = {
  bar: 28,
  detail: 161,
  detailWithLogs: 197,
};

const NUM_TICKS = 5;

function generateRowStatesFromTrace(
  trace: IOtelTrace | TNil,
  collapsedSpanIDs: ReadonlySet<string>,
  filteredOutSpanIDs: ReadonlySet<string>,
  detailStates: Map<string, DetailState | TNil>,
  detailPanelMode: 'inline' | 'sidepanel',
  treeMode: TreeMode
): RowStateData {
  if (!trace) {
    return {
      rows: [],
      tree: RECORDED_TREE,
      spanIndexToRowIndex: new Map(),
    };
  }

  const { rows, tree } = generateRowStates(
    trace.spans,
    collapsedSpanIDs,
    filteredOutSpanIDs,
    detailStates,
    detailPanelMode,
    treeMode
  );

  const spanIndexToRowIndex = new Map<number, number>();

  rows.forEach((row, rowIndex) => {
    if (!spanIndexToRowIndex.has(row.spanIndex)) {
      spanIndexToRowIndex.set(row.spanIndex, rowIndex);
    }
  });

  return {
    rows,
    tree,
    spanIndexToRowIndex,
  };
}

function getCssClasses(currentViewRange: [number, number]) {
  const [zoomStart, zoomEnd] = currentViewRange;
  return cx({
    'clipping-left': zoomStart > 0,
    'clipping-right': zoomEnd < 1,
  });
}

/** Returns the IDs of outermost visible collapsed ancestors that have a matching descendant. */
export function findCollapsedRowsHidingMatches(
  trace: IOtelTrace,
  collapsedSpanIDs: ReadonlySet<string>,
  findMatchesIDs: ReadonlySet<string> | TNil,
  tree: VisibleTree
): Set<string> {
  if (collapsedSpanIDs.size === 0 || !findMatchesIDs || findMatchesIDs.size === 0) {
    return new Set();
  }

  const markedSpanIDs = new Set<string>();
  // Maps spanID -> outermost visible collapsed ancestor (or null if none)
  const topCollapsedCache = new Map<string, IOtelSpan | null>();
  const { spanMap } = trace;

  for (const matchID of findMatchesIDs) {
    const span = spanMap.get(matchID);
    if (!span) continue;

    let curr: IOtelSpan | null = span;
    const path: IOtelSpan[] = [];
    let top: IOtelSpan | null = null;

    while (curr) {
      if (topCollapsedCache.has(curr.spanID)) {
        top = topCollapsedCache.get(curr.spanID)!;
        break;
      }
      path.push(curr);
      curr = tree.parentOf(curr);
    }

    for (let i = path.length - 1; i >= 0; i--) {
      const s = path[i];
      const parent = tree.parentOf(s);
      if (parent) {
        const parentTop = topCollapsedCache.get(parent.spanID);
        if (parentTop != null) {
          top = parentTop;
        } else if (collapsedSpanIDs.has(parent.spanID)) {
          top = parent;
        } else {
          top = null;
        }
      } else {
        top = null;
      }
      topCollapsedCache.set(s.spanID, top);
    }

    if (top != null) {
      markedSpanIDs.add(top.spanID);
    }
  }

  return markedSpanIDs;
}

const memoizedGenerateRowStates = memoizeOne(generateRowStatesFromTrace);
const memoizedCollapsedMatchRowIDs = memoizeOne(findCollapsedRowsHidingMatches);
const memoizedViewBoundsFunc = memoizeOne(createViewedBoundsFunc, _isEqual);
const memoizedGetCssClasses = memoizeOne(getCssClasses, _isEqual);
// export for tests
export const VirtualizedTraceViewImpl = React.memo(function VirtualizedTraceViewImpl(
  props: VirtualizedTraceViewProps
) {
  const { trace, findMatchesIDs } = props;
  const listViewRef = useRef<ListViewRef | TNil>(null);

  // TODO: React documents writing a ref during render as unsafe, because a render that gets
  // discarded leaves the ref holding props that never committed. Nothing in this subtree uses
  // StrictMode, startTransition or useDeferredValue today, so adopting any of them means first
  // giving the callbacks below real dependencies instead of reading through this ref.
  const propsRef = useRef(props);
  propsRef.current = props;

  const criticalPathContext = useMemo(
    () => makeCriticalPathContext(props.trace, props.criticalPath, props.filteredOutSpanIDs, props.treeMode),
    [props.trace, props.criticalPath, props.filteredOutSpanIDs, props.treeMode]
  );

  const getRowStateData = useCallback((): RowStateData => {
    const { trace, collapsedSpanIDs, filteredOutSpanIDs, detailStates, detailPanelMode, treeMode } =
      propsRef.current;
    return memoizedGenerateRowStates(
      trace,
      collapsedSpanIDs,
      filteredOutSpanIDs,
      detailStates,
      detailPanelMode,
      treeMode
    );
  }, []);

  const getCollapsedMatchRowIDs = useCallback((): Set<string> => {
    const { trace: currentTrace, collapsedSpanIDs, findMatchesIDs: matches } = propsRef.current;
    return memoizedCollapsedMatchRowIDs(currentTrace, collapsedSpanIDs, matches, getRowStateData().tree);
  }, [getRowStateData]);

  const getRowStates = useCallback((): RowState[] => getRowStateData().rows, [getRowStateData]);

  const getClippingCssClasses = useCallback((): string => {
    return memoizedGetCssClasses(propsRef.current.currentViewRangeTime);
  }, []);

  const getViewedBounds = useCallback((): ViewedBoundsFunctionType => {
    const { currentViewRangeTime, trace } = propsRef.current;
    const [zoomStart, zoomEnd] = currentViewRangeTime;
    return memoizedViewBoundsFunc({
      min: trace.startTime,
      max: trace.endTime,
      viewStart: zoomStart,
      viewEnd: zoomEnd,
    });
  }, []);

  const focusSpan = useCallback((uiFind: string) => {
    const { trace, focusUiFindMatches, location, navigate } = propsRef.current;
    if (trace) {
      updateUiFind({ location, navigate, uiFind });
      focusUiFindMatches(trace, uiFind, false);
    }
  }, []);

  const linksGetter = useCallback((span: IOtelSpan, items: IAttributes, itemIndex: number) => {
    const { trace } = propsRef.current;
    if (!trace) return [];
    return getLinks(span, items, itemIndex, trace);
  }, []);

  // Adapter for OTEL components that need links from attributes
  const linksGetterFromAttributes = useCallback(
    (span: IOtelSpan) => (attributes: IAttributes, index: number) => {
      return linksGetter(span, attributes, index);
    },
    [linksGetter]
  );

  // Adapter for OTEL event toggle to legacy log toggle
  const eventItemToggleAdapter = useCallback(
    (detailLogItemToggle: (spanID: string, log: IEvent) => void) => (spanID: string, event: IEvent) => {
      // Pass the IEvent directly.
      detailLogItemToggle(spanID, event);
    },
    []
  );

  const getViewRange = useCallback(() => propsRef.current.currentViewRangeTime, []);
  const getSearchedSpanIDs = useCallback(() => propsRef.current.findMatchesIDs, []);
  const getCollapsedSpanIDs = useCallback(() => propsRef.current.collapsedSpanIDs, []);
  const getFilteredOutSpanIDs = useCallback(() => propsRef.current.filteredOutSpanIDs, []);

  const mapRowIndexToSpanIndex = useCallback(
    (index: number) => getRowStates()[index]?.spanIndex,
    [getRowStates]
  );

  const mapSpanIndexToRowIndex = useCallback(
    (index: number) => {
      const rowIndex = getRowStateData().spanIndexToRowIndex.get(index);

      if (rowIndex == null) {
        throw new Error(`unable to find row for span index: ${index}`);
      }

      return rowIndex;
    },
    [getRowStateData]
  );

  const getAccessors = useCallback(() => {
    const lv = listViewRef.current;
    if (!lv) {
      throw new Error('ListView unavailable');
    }
    return {
      getViewRange,
      getSearchedSpanIDs,
      getCollapsedSpanIDs,
      getFilteredOutSpanIDs,
      getViewHeight: lv.getViewHeight,
      getBottomRowIndexVisible: lv.getBottomVisibleIndex,
      getTopRowIndexVisible: lv.getTopVisibleIndex,
      getRowPosition: lv.getRowPosition,
      mapRowIndexToSpanIndex,
      mapSpanIndexToRowIndex,
    };
  }, [
    getViewRange,
    getSearchedSpanIDs,
    getCollapsedSpanIDs,
    getFilteredOutSpanIDs,
    mapRowIndexToSpanIndex,
    mapSpanIndexToRowIndex,
  ]);

  const setListView = useCallback(
    (listView: ListViewRef | TNil) => {
      const isChanged = listViewRef.current !== listView;
      listViewRef.current = listView;
      if (listView && isChanged) {
        propsRef.current.registerAccessors(getAccessors());
      }
    },
    [getAccessors]
  );

  // use long form syntax to avert flow error
  // https://github.com/facebook/flow/issues/3076#issuecomment-290944051
  const getKeyFromIndex = useCallback(
    (index: number) => {
      const row = getRowStates()[index];
      if ('isPrunedPlaceholder' in row) {
        return `${row.span.spanID}--pruned`;
      }
      return `${row.span.spanID}--${row.isDetail ? 'detail' : 'bar'}`;
    },
    [getRowStates]
  );

  const getIndexFromKey = useCallback(
    (key: string) => {
      const parts = key.split('--');
      const _spanID = parts[0];
      const _type = parts[1];
      const rows = getRowStates();
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        if (row.span.spanID !== _spanID) continue;
        if (_type === 'pruned' && 'isPrunedPlaceholder' in row) return i;
        if (_type === 'detail' && row.isDetail && !('isPrunedPlaceholder' in row)) return i;
        if (_type === 'bar' && !row.isDetail && !('isPrunedPlaceholder' in row)) return i;
      }
      return -1;
    },
    [getRowStates]
  );

  const getRowHeight = useCallback(
    (index: number) => {
      const row = getRowStates()[index];
      if ('isPrunedPlaceholder' in row) {
        return DEFAULT_HEIGHTS.bar;
      }
      if (!row.isDetail) {
        return DEFAULT_HEIGHTS.bar;
      }
      if (Array.isArray(row.span.events) && row.span.events.length) {
        return DEFAULT_HEIGHTS.detailWithLogs;
      }
      return DEFAULT_HEIGHTS.detail;
    },
    [getRowStates]
  );

  const handleListResize = useCallback(() => {
    if (listViewRef.current) {
      // Force ListView to update and re-scan item heights
      listViewRef.current.forceUpdate();
    }
  }, []);

  const handleDetailMeasure = useCallback(
    (evt: { detail?: { spanID?: string } }) => {
      const spanID = evt && evt.detail && evt.detail.spanID;
      if (!listViewRef.current || !spanID) {
        handleListResize();
        return;
      }
      // Force the list to re-scan heights
      listViewRef.current.forceUpdate();
    },
    [handleListResize]
  );

  const renderPrunedSpanRow = useCallback(
    (
      parentSpan: IOtelSpan,
      prunedChildrenCount: number,
      prunedErrorCount: number,
      key: string,
      style: React.CSSProperties,
      attrs: object
    ) => {
      const { nameColumnWidth, timelineBarsVisible } = propsRef.current;
      return (
        <div className="VirtualizedTraceView--row" key={key} style={style} {...attrs}>
          <PrunedSpanRow
            parentSpan={parentSpan}
            prunedChildrenCount={prunedChildrenCount}
            prunedErrorCount={prunedErrorCount}
            nameColumnWidth={nameColumnWidth}
            timelineBarsVisible={timelineBarsVisible}
          />
        </div>
      );
    },
    []
  );

  const renderSpanBarRow = useCallback(
    (span: IOtelSpan, spanIndex: number, key: string, style: React.CSSProperties, attrs: object) => {
      const { spanID } = span;
      const { serviceName } = span.resource;
      const {
        collapsedSpanIDs,
        childrenToggle,
        detailStates,
        detailToggle,
        findMatchesIDs,
        nameColumnWidth,
        filteredOutSpanIDs,
        selectedSpanID,
        timelineBarsVisible,
        trace,
        useOtelTerms,
        spanPillsEnabled,
      } = propsRef.current;
      // to avert flow error
      if (!trace) {
        return null;
      }

      const { spans } = trace;

      const color = colorGenerator.getColorByKey(serviceName);
      const { tree } = getRowStateData();
      // A collapsed span whose children are all filtered out draws no children, so its row is not drawn
      // as collapsed either.
      const isCollapsed = collapsedSpanIDs.has(spanID) && tree.childCount(span) > 0;
      const isDetailExpanded = detailStates.has(spanID);
      const isMatchingFilter = findMatchesIDs ? findMatchesIDs.has(spanID) : false;
      const collapsedMatchRowIDs = getCollapsedMatchRowIDs();
      const hasCollapsedMatches = collapsedMatchRowIDs.has(spanID);
      const isSelected = selectedSpanID === spanID;
      const hasOwnError = isErrorSpan(span);
      // The filtered-out errors that this row's badge already reports are not reported a second time as a
      // child error; the badges of collapsed descendants have no row, so their errors still count.
      const hasChildError =
        isCollapsed && spanContainsErredSpan(spans, spanIndex, tree.filteredOutErrorIDs(span));
      const hasFilteredOutChildren =
        filteredOutSpanIDs.size > 0 && span.childSpans.some(child => filteredOutSpanIDs.has(child.spanID));
      const criticalPathSections = criticalPathContext.sectionsFor(span, isCollapsed, hasFilteredOutChildren);
      // Check for direct child "server" span if the span is a "client" span.
      let rpc = null;
      if (isCollapsed) {
        const rpcSpan = findServerChildSpan(span);
        if (rpcSpan) {
          const rpcViewBounds = getViewedBounds()(rpcSpan.startTime, rpcSpan.endTime);
          rpc = {
            color: colorGenerator.getColorByKey(rpcSpan.resource.serviceName),
            operationName: rpcSpan.name,
            serviceName: rpcSpan.resource.serviceName,
            viewEnd: rpcViewBounds.end,
            viewStart: rpcViewBounds.start,
          };
        }
      }
      const peerServiceValue = span.attributes.getValue(PEER_SERVICE);
      // Leaf, kind == client and has peer.service tag, is likely a client span that does a request
      // to an uninstrumented/external service
      let noInstrumentedServer = null;
      if (!span.hasChildren && peerServiceValue != null && (isKindClient(span) || isKindProducer(span))) {
        noInstrumentedServer = {
          serviceName: String(peerServiceValue),
          color: colorGenerator.getColorByKey(String(peerServiceValue)),
        };
      }

      // Hide the service name label when the span belongs to the same service as its visible parent,
      // to reduce visual clutter in traces with many same-service spans.
      // Keep the service name visible on roots and across visible service boundaries.
      // SpanBarRow handles exceptions for RPC, peer services, and empty operation names.
      const visibleParent = tree.parentOf(span);
      const parentServiceName = visibleParent?.resource.serviceName;
      const showServiceName = span.resource.serviceName !== parentServiceName;

      return (
        <div className="VirtualizedTraceView--row" key={key} style={style} {...attrs}>
          <SpanBarRow
            className={getClippingCssClasses()}
            color={color}
            criticalPath={criticalPathSections}
            nameColumnWidth={nameColumnWidth}
            isChildrenExpanded={!isCollapsed}
            isDetailExpanded={isDetailExpanded}
            isMatchingFilter={isMatchingFilter}
            hasCollapsedMatches={hasCollapsedMatches}
            isSelected={isSelected}
            timelineBarsVisible={timelineBarsVisible}
            numTicks={NUM_TICKS}
            onDetailToggled={detailToggle}
            onChildrenToggled={childrenToggle}
            rpc={rpc}
            noInstrumentedServer={noInstrumentedServer}
            hasOwnError={hasOwnError}
            hasChildError={hasChildError}
            getViewedBounds={getViewedBounds()}
            traceStartTime={trace.startTime}
            span={span}
            focusSpan={focusSpan}
            traceDuration={trace.duration}
            spanPillsEnabled={spanPillsEnabled}
            showServiceName={showServiceName}
            useOtelTerms={useOtelTerms}
            tree={tree}
          />
        </div>
      );
    },
    [
      getClippingCssClasses,
      getViewedBounds,
      focusSpan,
      criticalPathContext,
      getRowStateData,
      getCollapsedMatchRowIDs,
    ]
  );

  const renderSpanDetailRow = useCallback(
    (span: IOtelSpan, key: string, style: React.CSSProperties, attrs: object) => {
      const { spanID } = span;
      const { serviceName } = span.resource;
      const {
        detailLogItemToggle,
        detailLogsToggle,
        detailProcessToggle,
        detailReferencesToggle,
        detailWarningsToggle,
        detailSpanFieldsToggle,
        detailScopeToggle,
        detailStates,
        detailTagsToggle,
        detailToggle,
        nameColumnWidth,
        timelineBarsVisible,
        trace,
        currentViewRangeTime,
        useOtelTerms,
      } = propsRef.current;
      const detailState = detailStates.get(spanID);
      if (!trace || !detailState) {
        return null;
      }

      const color = colorGenerator.getColorByKey(serviceName);
      return (
        <div className="VirtualizedTraceView--row" key={key} style={{ ...style, zIndex: 1 }} {...attrs}>
          <SpanDetailRow
            color={color}
            nameColumnWidth={nameColumnWidth}
            timelineBarsVisible={timelineBarsVisible}
            onDetailToggled={detailToggle}
            detailState={detailState}
            linksGetter={linksGetterFromAttributes(span)}
            eventItemToggle={eventItemToggleAdapter(detailLogItemToggle)}
            eventsToggle={detailLogsToggle}
            resourceToggle={detailProcessToggle}
            linksToggle={detailReferencesToggle}
            warningsToggle={detailWarningsToggle}
            spanFieldsToggle={detailSpanFieldsToggle}
            scopeToggle={detailScopeToggle}
            span={span}
            attributesToggle={detailTagsToggle}
            traceStartTime={trace.startTime}
            focusSpan={focusSpan}
            currentViewRangeTime={currentViewRangeTime}
            traceDuration={trace.duration}
            useOtelTerms={useOtelTerms}
            tree={getRowStateData().tree}
          />
        </div>
      );
    },
    [linksGetterFromAttributes, eventItemToggleAdapter, focusSpan, getRowStateData]
  );

  const renderRow = useCallback(
    (key: string, style: React.CSSProperties, index: number, attrs: object) => {
      const row = getRowStates()[index];
      if ('isPrunedPlaceholder' in row) {
        return renderPrunedSpanRow(
          row.span,
          row.prunedChildrenCount,
          row.prunedErrorCount,
          key,
          style,
          attrs
        );
      }
      const { isDetail, span, spanIndex } = row;
      return isDetail
        ? renderSpanDetailRow(span, key, style, attrs)
        : renderSpanBarRow(span, spanIndex, key, style, attrs);
    },
    [getRowStates, renderPrunedSpanRow, renderSpanDetailRow, renderSpanBarRow]
  );

  const prevTraceRef = useRef<IOtelTrace | TNil | undefined>(undefined);
  // The focus on load takes the matches the filter leaves visible, the same set the count and the
  // highlighting use, so a filtered-out span is never opened or selected. It waits until the page has
  // resolved the filter for this trace, because until then the matches are those of the filter the
  // previous trace left behind, and a reload of the same trace runs this effect only once.
  const { filterTrace, setTrace } = props;
  useEffect(() => {
    if (trace !== prevTraceRef.current && (!trace || filterTrace === trace)) {
      setTrace(trace, findMatchesIDs);
      prevTraceRef.current = trace;
    }
  }, [trace, filterTrace, findMatchesIDs, setTrace]);

  useEffect(() => {
    window.addEventListener('jaeger:list-resize', handleListResize);
    window.addEventListener('jaeger:detail-measure', handleDetailMeasure as EventListener);
    return () => {
      window.removeEventListener('jaeger:list-resize', handleListResize);
      window.removeEventListener('jaeger:detail-measure', handleDetailMeasure as EventListener);
    };
  }, [handleListResize, handleDetailMeasure]);

  const { registerAccessors } = props;
  const prevRegisterAccessorsRef = useRef(registerAccessors);
  useEffect(() => {
    if (registerAccessors !== prevRegisterAccessorsRef.current) {
      prevRegisterAccessorsRef.current = registerAccessors;
      if (listViewRef.current) {
        registerAccessors(getAccessors());
      }
    }
  }, [registerAccessors, getAccessors]);

  const { shouldScrollToFirstUiFindMatch, scrollToFirstVisibleSpan, clearShouldScrollToFirstUiFindMatch } =
    props;
  useEffect(() => {
    if (shouldScrollToFirstUiFindMatch) {
      scrollToFirstVisibleSpan();
      clearShouldScrollToFirstUiFindMatch();
    }
  }, [shouldScrollToFirstUiFindMatch, scrollToFirstVisibleSpan, clearShouldScrollToFirstUiFindMatch]);

  return (
    <div className="VirtualizedTraceView--spans">
      <ListView
        ref={setListView}
        dataLength={getRowStates().length}
        itemHeightGetter={getRowHeight}
        itemRenderer={renderRow}
        viewBuffer={300}
        viewBufferMin={100}
        itemsWrapperClassName="VirtualizedTraceView--rowsWrapper"
        getKeyFromIndex={getKeyFromIndex}
        getIndexFromKey={getIndexFromKey}
        topOffsetKey={props.listTopOffsetKey}
        windowScroller
      />
    </div>
  );
});

/**
 * Functional wrapper that reads Zustand (ephemeral timeline state + layout prefs), derives uiFind
 * from the URL, creates action handlers that call the trackers before each Zustand update so
 * analytics see pre-update state, and passes everything into the class component.
 */
/* istanbul ignore next */
function VirtualizedTraceViewWrapper(
  ownProps: TVirtualizedTraceViewOwnProps & {
    location: Location;
    navigate: NavigateFunction;
    search?: string;
  }
) {
  const uiFind = parseUiFind(ownProps.search ?? ownProps.location.search ?? '');

  const spanNameColumnWidth = useDisplayedLayoutStore(s => s.spanNameColumnWidth);
  const sidePanelWidth = useDisplayedLayoutStore(s => s.sidePanelWidth);
  const detailPanelMode = useDisplayedLayoutStore(s => s.detailPanelMode);
  const timelineBarsVisible = useDisplayedLayoutStore(s => s.timelineBarsVisible);
  const traceID = useTraceTimelineStore(s => s.traceID);
  const collapsedSpanIDs = useTraceTimelineStore(s => s.collapsedSpanIDs);
  const detailStates = useTraceTimelineStore(s => s.detailStates);
  const shouldScrollToFirstUiFindMatch = useTraceTimelineStore(s => s.shouldScrollToFirstUiFindMatch);
  const spanFilter = useTraceTimelineStore(s => s.spanFilter);
  const filteredOutSpanIDs = useMemo(
    () => evaluateSpanFilter(ownProps.trace.spans, spanFilter).filteredOutSpanIDs,
    [ownProps.trace.spans, spanFilter]
  );
  const selectedSpanID = detailPanelMode === 'sidepanel' ? getSelectedSpanID(detailStates) : null;

  const zustandSetTrace = useTraceTimelineStore(s => s.setTrace);
  const zustandChildrenToggle = useTraceTimelineStore(s => s.childrenToggle);
  const zustandDetailToggle = useTraceTimelineStore(s => s.detailToggle);
  const zustandDetailTagsToggle = useTraceTimelineStore(s => s.detailTagsToggle);
  const zustandDetailProcessToggle = useTraceTimelineStore(s => s.detailProcessToggle);
  const zustandDetailLogsToggle = useTraceTimelineStore(s => s.detailLogsToggle);
  const zustandDetailLogItemToggle = useTraceTimelineStore(s => s.detailLogItemToggle);
  const detailWarningsToggle = useTraceTimelineStore(s => s.detailWarningsToggle);
  const detailReferencesToggle = useTraceTimelineStore(s => s.detailReferencesToggle);
  const detailSpanFieldsToggle = useTraceTimelineStore(s => s.detailSpanFieldsToggle);
  const detailScopeToggle = useTraceTimelineStore(s => s.detailScopeToggle);
  const clearShouldScrollToFirstUiFindMatch = useTraceTimelineStore(
    s => s.clearShouldScrollToFirstUiFindMatch
  );
  const focusUiFindMatches = useTraceTimelineStore(s => s.focusUiFindMatches);

  const setTrace = useCallback(
    (trace: IOtelTrace | TNil, findMatchesIDs: ReadonlySet<string> | TNil) => {
      if (trace) zustandSetTrace(trace, findMatchesIDs);
    },
    [zustandSetTrace]
  );

  const childrenToggle = useCallback(
    (spanID: string) => {
      trackChildrenToggle(spanID);
      zustandChildrenToggle(spanID);
    },
    [zustandChildrenToggle]
  );

  const detailToggle = useCallback(
    (spanID: string) => {
      trackDetailToggle(spanID);
      zustandDetailToggle(spanID);
    },
    [zustandDetailToggle]
  );

  const detailTagsToggle = useCallback(
    (spanID: string) => {
      trackDetailTagsToggle(spanID);
      zustandDetailTagsToggle(spanID);
    },
    [zustandDetailTagsToggle]
  );

  const detailProcessToggle = useCallback(
    (spanID: string) => {
      trackDetailProcessToggle(spanID);
      zustandDetailProcessToggle(spanID);
    },
    [zustandDetailProcessToggle]
  );

  const detailLogsToggle = useCallback(
    (spanID: string) => {
      trackDetailLogsToggle(spanID);
      zustandDetailLogsToggle(spanID);
    },
    [zustandDetailLogsToggle]
  );

  const detailLogItemToggle = useCallback(
    (spanID: string, logItem: IEvent) => {
      trackDetailLogItemToggle(spanID, logItem);
      zustandDetailLogItemToggle(spanID, logItem);
    },
    [zustandDetailLogItemToggle]
  );

  const combinedProps: VirtualizedTraceViewProps = {
    ...ownProps,
    uiFind,
    spanNameColumnWidth,
    sidePanelWidth,
    detailPanelMode,
    timelineBarsVisible,
    traceID,
    collapsedSpanIDs,
    detailStates,
    shouldScrollToFirstUiFindMatch,
    filteredOutSpanIDs,
    treeMode: spanFilter.treeMode,
    selectedSpanID,
    setTrace,
    childrenToggle,
    detailToggle,
    detailTagsToggle,
    detailProcessToggle,
    detailLogsToggle,
    detailLogItemToggle,
    detailWarningsToggle,
    detailReferencesToggle,
    detailSpanFieldsToggle,
    detailScopeToggle,
    clearShouldScrollToFirstUiFindMatch,
    focusUiFindMatches,
  };

  return <VirtualizedTraceViewImpl {...combinedProps} />;
}

export default withRouteProps(
  VirtualizedTraceViewWrapper
) as React.ComponentType<TVirtualizedTraceViewOwnProps>;
