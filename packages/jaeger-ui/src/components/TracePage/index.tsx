// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, InputRef } from 'antd';
import { useNormalizeTraceId } from './useNormalizeTraceId';
import { useNavigate } from 'react-router-dom';
import type { Location } from 'react-router-dom';
import _clamp from 'lodash/clamp';
import _mapValues from 'lodash/mapValues';
import memoizeOne from 'memoize-one';

import ArchiveNotifier from './ArchiveNotifier';
import { useArchiveStore } from '../../stores/archive-store';
import { useEmbeddedState } from '../../stores/embedded-store';
import { useDisplayedLayoutStore, useTraceTimelineStore } from './TraceTimelineViewer/store';
import { createTimelineScaleForTrace, ITimelineScale } from './TraceTimelineViewer/collapsedGaps';
import { useLayoutSettings } from './useLayoutSettings';
import { trackFilter, trackFocusMatches, trackNextMatch, trackPrevMatch, trackRange } from './index.track';
import {
  CombokeysHandler,
  merge as mergeShortcuts,
  reset as resetShortcuts,
  ShortcutCallbacks,
} from './keyboard-shortcuts';
import { cancel as cancelScroll, scrollBy, scrollTo } from './scroll-page';
import ScrollManager from './ScrollManager';
import TraceGraph from './TraceGraph/TraceGraph';
import { trackSlimHeaderToggle } from './TracePageHeader/TracePageHeader.track';
import { useConfig } from '../../hooks/useConfig';
import TracePageHeader from './TracePageHeader';
import TraceTimelineViewer from './TraceTimelineViewer';
import { useSpanFilter } from './TraceTimelineViewer/useServiceFilter';
import { makeSpanPillActions, SpanPillActionsContext } from './TraceTimelineViewer/spanPillActions';
import { trackDetailPanelMode, trackTimelineBarsVisible } from './TraceTimelineViewer/store.track';
import {
  TUpdateViewRangeTimeFunction,
  IViewRange,
  ViewRangeTimeUpdate,
  ETraceViewType,
  TOnSearchResults,
  viewTypeIsNavigable,
  viewTypeShowsMinimap,
} from './types';
import { clauseDisabledReason, evaluateSpanFilter, GENAI_VIEW_FILTER } from './spanFilter';
import { getUrl } from './url';
import ErrorMessage from '../common/ErrorMessage';
import LoadingIndicator from '../common/LoadingIndicator';
import { parseUiFind } from '../common/UiFindInput';
import { LocationState, TNil } from '../../types';
import { reloadBackendTrace, useTrace } from '../../hooks/useTraceLoading';
import { isUploadedTrace } from '../SearchTracePage/useUploadedTraces';
import filterSpans from '../../utils/filter-spans';
import { looksLikeTraceId, toTraceIdHex } from '../../utils/trace-id';
import updateUiFind from '../../utils/update-ui-find';
import TraceStatistics from './TraceStatistics/index';
import TraceSpanView from './TraceSpanView/index';
import TraceFlamegraph from './TraceFlamegraph/index';
import TraceLogsView from './TraceLogsView/index';
import type { BackendCapabilities, TraceGraphConfig } from '../../types/config';

import './index.css';
import memoizedTraceCriticalPath from './CriticalPath/index';
import withRouteProps from '../../utils/withRouteProps';

type TOwnProps = {
  location: Location<LocationState>;
  params: { id: string };
  archiveEnabled: boolean;
  enableSidePanel: boolean;
  backendCapabilities: BackendCapabilities | TNil;
  criticalPathEnabled: boolean;
  disableJsonView: boolean;
  traceGraphConfig?: TraceGraphConfig;
  useOtelTerms: boolean;
  onReloadTrace?: () => void;
};

type TUrlProps = {
  uiFind: string | TNil;
};

type TProps = TOwnProps & TUrlProps;

// export for tests
export const VIEW_MIN_RANGE = 0.01;
const VIEW_CHANGE_BASE = 0.005;
const VIEW_CHANGE_FAST = 0.05;
const NO_SPAN_IDS: ReadonlySet<string> = new Set();
// A view's last search report, tagged with the view that sent it.
type TViewFind = {
  view: ETraceViewType | null;
  searchMatches: Set<string> | TNil;
  filteredOutSearchMatchCount: number;
};
const NO_VIEW_FIND: TViewFind = { view: null, searchMatches: null, filteredOutSearchMatchCount: 0 };
const EMPTY_TRACE = { spans: [], rootSpans: [] };

// export for tests
export function computeAdjustedRange(
  viewStart: number,
  viewEnd: number,
  startChange: number,
  endChange: number,
  scale?: ITimelineScale | null
): [number, number] {
  if (scale) {
    // With collapsed gaps, step by a share of the drawn timeline rather than of the trace time,
    // so that one key press moves the view as far as it does on a linear timeline.
    const [start, end] = computeAdjustedRange(
      scale.toDisplay(viewStart),
      scale.toDisplay(viewEnd),
      startChange,
      endChange
    );
    // The scale's inverse can be off by a rounding error, and a view that ends a hair past the
    // trace end would count as a selection, so the timeline's own ends map to the trace's exactly.
    const toTrace = (position: number) =>
      position <= 0 ? 0 : position >= 1 ? 1 : scale.fromDisplay(position);
    return [toTrace(start), toTrace(end)];
  }
  let start = _clamp(viewStart + startChange, 0, 0.99);
  let end = _clamp(viewEnd + endChange, 0.01, 1);
  if (end - start < VIEW_MIN_RANGE) {
    if (startChange < 0 && endChange < 0) {
      end = start + VIEW_MIN_RANGE;
    } else if (startChange > 0 && endChange > 0) {
      end = start + VIEW_MIN_RANGE;
    } else {
      const center = viewStart + (viewEnd - viewStart) / 2;
      start = center - VIEW_MIN_RANGE / 2;
      end = center + VIEW_MIN_RANGE / 2;
    }
  }
  return [start, end];
}

// export for tests
export const shortcutConfig: { [name: string]: [number, number] } = {
  panLeft: [-VIEW_CHANGE_BASE, -VIEW_CHANGE_BASE],
  panLeftFast: [-VIEW_CHANGE_FAST, -VIEW_CHANGE_FAST],
  panRight: [VIEW_CHANGE_BASE, VIEW_CHANGE_BASE],
  panRightFast: [VIEW_CHANGE_FAST, VIEW_CHANGE_FAST],
  zoomIn: [VIEW_CHANGE_BASE, -VIEW_CHANGE_BASE],
  zoomInFast: [VIEW_CHANGE_FAST, -VIEW_CHANGE_FAST],
  zoomOut: [-VIEW_CHANGE_BASE, VIEW_CHANGE_BASE],
  zoomOutFast: [-VIEW_CHANGE_FAST, VIEW_CHANGE_FAST],
};

// export for tests
export function makeShortcutCallbacks(adjRange: (start: number, end: number) => void): ShortcutCallbacks {
  function getHandler([startChange, endChange]: [number, number]): CombokeysHandler {
    return function combokeyHandler(event: React.KeyboardEvent<HTMLElement>) {
      event.preventDefault();
      adjRange(startChange, endChange);
    };
  }
  return _mapValues(shortcutConfig, getHandler);
}

// export for tests
export function TracePageImpl(props: TProps) {
  const embedded = useEmbeddedState();
  const {
    archiveEnabled,
    criticalPathEnabled,
    disableJsonView,
    enableSidePanel,
    location,
    params,
    backendCapabilities,
    traceGraphConfig,
    uiFind,
    useOtelTerms,
    onReloadTrace,
  } = props;

  const id = params.id;
  const {
    data: traceData,
    isPending: traceLoading,
    isError: traceError,
    isFetching: traceFetching,
    error: traceQueryError,
  } = useTrace(id);

  // Layout settings resolve from the URL, heuristics and saved preferences.
  const {
    detailPanelMode: { value: detailPanelMode },
    timelineBarsVisible: { value: timelineBarsVisible },
    setDetailPanelMode,
    setTimelineBarsVisible,
  } = useLayoutSettings(location, enableSidePanel);
  const zustandFocusUiFindMatches = useTraceTimelineStore(s => s.focusUiFindMatches);
  const zustandClearTrace = useTraceTimelineStore(s => s.clearTrace);
  // Read the trace's own verdict rather than re-deriving it here. It is computed
  // once from each span's cached genAIKind, so re-scanning attributes is both
  // redundant and free to drift away from classifySpan as the detector evolves.
  const traceIsGenAI = traceData?.isGenAITrace ?? false;
  // The view is the one the user picked from the dropdown, or else the GenAI view for a GenAI trace
  // and the timeline for any other. It is derived rather than set in an effect, so that the first
  // render with the trace is already in the view the page settles on: a provisional timeline render
  // would resolve the filter without the view default, and a span that filter hides would lose the
  // focus the URL asked for before the view default made it visible again.
  const [pickedView, setPickedView] = useState<ETraceViewType | null>(null);
  const viewType =
    pickedView ?? (traceIsGenAI ? ETraceViewType.GenAITimelineViewer : ETraceViewType.TraceTimelineViewer);
  // The GenAI view of a GenAI trace hides the Non-GenAI spans and lifts their children while the
  // URL is silent. A trace without GenAI spans gets no default, which would hide every span.
  const viewDefault =
    viewType === ETraceViewType.GenAITimelineViewer && traceIsGenAI ? GENAI_VIEW_FILTER : null;
  const { spanFilter, filterTrace, applyFilter, spanFilterNode } = useSpanFilter(
    traceData,
    detailPanelMode,
    viewDefault
  );
  const { filteredOutSpanIDs } = useMemo(
    () => evaluateSpanFilter(traceData?.spans, spanFilter),
    [traceData?.spans, spanFilter]
  );

  const navigate = useNavigate();

  const archiveTraceState = useArchiveStore(s => (id ? (s.archives[id] ?? null) : null));
  const submitTraceToArchiveFn = useArchiveStore(s => s.submitTraceToArchive);
  const acknowledgeArchiveFn = useArchiveStore(s => s.acknowledge);

  const [headerHeight, setHeaderHeight] = useState<number | TNil>(null);
  const [slimView, setSlimView] = useState(() => Boolean(embedded?.timeline?.collapseTitle));
  const [viewRange, setViewRange] = useState<IViewRange>({ time: { current: [0, 1] } });
  const [criticalPathErrorDismissed, setCriticalPathErrorDismissed] = useState(false);

  // TraceGraph (DAG + vertex-key matching) and the timeline views (span matches the filter leaves
  // visible) own their search and report it through onSearchResults. Every other view uses the span
  // matches computed below in this component, which keeps the header count working for views
  // without search wiring (flamegraph, logs).
  const [viewFind, setViewFind] = useState(NO_VIEW_FIND);
  // One reporter per view, so that each report says which view sent it and the page counts only the
  // current view's report. On a trace without GenAI spans, the timeline and GenAI views render the
  // same TraceTimelineViewer in the same place, so a switch between them keeps the instance; the new
  // reporter is what makes it report again.
  const searchReporters = useMemo(() => {
    const reportFor =
      (view: ETraceViewType): TOnSearchResults =>
      (searchMatches, filteredOutSearchMatchCount = 0) =>
        setViewFind({ view, searchMatches, filteredOutSearchMatchCount });
    return {
      timeline: reportFor(ETraceViewType.TraceTimelineViewer),
      genAI: reportFor(ETraceViewType.GenAITimelineViewer),
      graph: reportFor(ETraceViewType.TraceGraph),
    };
  }, []);

  const searchBarRef = useRef<InputRef>(null);
  const headerElmRef = useRef<HTMLElement | TNil>(null);
  const viewRangeRef = useRef(viewRange);
  viewRangeRef.current = viewRange;
  // The one scale for collapsed gaps, shared by the timeline and by keyboard pan and zoom.
  const collapseGapsEnabled = useDisplayedLayoutStore(s => s.collapseGapsEnabled);
  const timelineScale = useMemo(
    () => (collapseGapsEnabled && traceData ? createTimelineScaleForTrace(traceData) : null),
    [collapseGapsEnabled, traceData]
  );
  const timelineScaleRef = useRef(timelineScale);
  timelineScaleRef.current = timelineScale;
  const trimmedId = id ? id.trim() : '';
  const isUploaded = Boolean(id && isUploadedTrace(id));
  const isBackendAlias =
    Boolean(trimmedId) &&
    !isUploaded &&
    (/^[0-9a-fA-F]{1,32}$/.test(trimmedId) || looksLikeTraceId(trimmedId));
  const normalizedId = id
    ? `${isUploaded ? 'uploaded' : 'backend'}:${isBackendAlias ? toTraceIdHex(id).toLowerCase() : id}`
    : '';
  const prevIdRef = useRef(normalizedId);
  const prevTraceDataRef = useRef(traceData);
  const filterSpansMemo = useRef(memoizeOne(filterSpans)).current;
  // The text matches of the views without their own search. They draw the whole trace, so the
  // filter takes none of them out.
  const pageSearchMatchIDs = useMemo(() => {
    if (!traceData || !uiFind) return null;
    if (viewType === ETraceViewType.TraceGraph || viewTypeIsNavigable(viewType)) return null;
    return filterSpansMemo(uiFind, traceData.spans);
  }, [traceData, viewType, uiFind, filterSpansMemo]);
  // The current view's report. A report is ignored once the search is cleared, so that a view's
  // last report is never counted for an empty search.
  const currentViewFind = uiFind && viewFind.view === viewType ? viewFind : NO_VIEW_FIND;
  const viewSearchMatches = currentViewFind.searchMatches;
  // The span matches the header acts on. The graph view has none: its matches are vertex keys.
  const spanSearchMatchIDs = viewTypeIsNavigable(viewType) ? viewSearchMatches : pageSearchMatchIDs;
  // The text matches the filter hides, reported beside the match count so that a match the filter
  // hides is not mistaken for no match.
  const filteredOutSearchMatchCount = viewTypeIsNavigable(viewType)
    ? currentViewFind.filteredOutSearchMatchCount
    : 0;

  const keepDisabledReason = clauseDisabledReason(
    'keep',
    spanSearchMatchIDs ?? NO_SPAN_IDS,
    traceData ?? EMPTY_TRACE,
    filteredOutSpanIDs,
    spanFilter.treeMode
  );
  const hideDisabledReason = useMemo(() => {
    if (!traceData || !spanSearchMatchIDs) return null;
    return clauseDisabledReason(
      'hide',
      spanSearchMatchIDs,
      traceData,
      filteredOutSpanIDs,
      spanFilter.treeMode
    );
  }, [traceData, spanSearchMatchIDs, filteredOutSpanIDs, spanFilter.treeMode]);

  const scrollManagerRef = useRef<ScrollManager>(new ScrollManager(traceData, { scrollBy, scrollTo }));

  const updateViewRangeTime: TUpdateViewRangeTimeFunction = useCallback(
    (start: number, end: number, trackSrc?: string) => {
      if (trackSrc) {
        trackRange(trackSrc, [start, end], viewRangeRef.current.time.current);
      }
      const current: [number, number] = [start, end];
      setViewRange(prev => ({ ...prev, time: { current } }));
    },
    []
  );

  const updateNextViewRangeTime = useCallback((update: ViewRangeTimeUpdate) => {
    setViewRange(prev => ({ ...prev, time: { ...prev.time, ...update } }));
  }, []);

  const clearSearch = useCallback(() => {
    updateUiFind({ navigate, location, trackFindFunction: trackFilter });
    searchBarRef.current?.blur();
  }, [navigate, location]);

  const focusOnSearchBar = useCallback(() => {
    searchBarRef.current?.focus();
  }, []);

  const clearSearchRef = useRef(clearSearch);
  clearSearchRef.current = clearSearch;
  const focusOnSearchBarRef = useRef(focusOnSearchBar);
  focusOnSearchBarRef.current = focusOnSearchBar;

  const adjustViewRange = useCallback(
    (startChange: number, endChange: number, trackSrc: string) => {
      const [viewStart, viewEnd] = viewRangeRef.current.time.current;
      const [start, end] = computeAdjustedRange(
        viewStart,
        viewEnd,
        startChange,
        endChange,
        timelineScaleRef.current
      );
      updateViewRangeTime(start, end, trackSrc);
    },
    [updateViewRangeTime]
  );

  // Mount: setup keyboard shortcuts, initial fetch, initial view range
  useEffect(() => {
    const sm = scrollManagerRef.current;
    const { scrollPageDown, scrollPageUp, scrollToNextVisibleSpan, scrollToPrevVisibleSpan } = sm;
    const adjViewRange = (a: number, b: number) => adjustViewRange(a, b, 'kbd');
    const shortcutCallbacks = makeShortcutCallbacks(adjViewRange);
    shortcutCallbacks.scrollPageDown = scrollPageDown;
    shortcutCallbacks.scrollPageUp = scrollPageUp;
    shortcutCallbacks.scrollToNextVisibleSpan = scrollToNextVisibleSpan;
    shortcutCallbacks.scrollToPrevVisibleSpan = scrollToPrevVisibleSpan;
    shortcutCallbacks.clearSearch = () => clearSearchRef.current();
    shortcutCallbacks.searchSpans = () => focusOnSearchBarRef.current();
    resetShortcuts();
    mergeShortcuts(shortcutCallbacks);

    return () => {
      resetShortcuts();
      cancelScroll();
      sm.destroy();
    };
  }, [adjustViewRange]);

  useEffect(() => {
    scrollManagerRef.current.setTrace(traceData);
  }, [traceData]);

  // The timeline store outlives this page. Clearing it on unmount makes opening the same trace
  // again an open, not a reload. This belongs here and not in the timeline view, because switching
  // to another view and back must keep the collapses and the selection.
  useEffect(() => zustandClearTrace, [zustandClearTrace]);

  useEffect(() => {
    const isSameCanonicalTrace =
      prevIdRef.current === normalizedId ||
      Boolean(id && traceData && prevTraceDataRef.current === traceData && traceData.traceID === id);
    prevTraceDataRef.current = traceData;
    prevIdRef.current = normalizedId;
    if (!isSameCanonicalTrace) {
      setPickedView(null);
      updateViewRangeTime(0, 1);
      clearSearch();
      setCriticalPathErrorDismissed(false);
    }
  }, [id, normalizedId, traceData, updateViewRangeTime, clearSearch]);

  const headerResizeObserverRef = useRef<ResizeObserver | TNil>(null);

  const headerRefCallback = useCallback((elm: HTMLElement | TNil) => {
    if (headerResizeObserverRef.current) {
      headerResizeObserverRef.current.disconnect();
      headerResizeObserverRef.current = null;
    }
    headerElmRef.current = elm;
    if (elm) {
      setHeaderHeight(elm.clientHeight);
      if (typeof ResizeObserver !== 'undefined') {
        const resizeObserver = new ResizeObserver(() => {
          setHeaderHeight(elm.clientHeight);
        });
        resizeObserver.observe(elm);
        headerResizeObserverRef.current = resizeObserver;
      }
    } else {
      setHeaderHeight(null);
    }
  }, []);

  const toggleSlimView = useCallback(() => {
    setSlimView(prev => {
      trackSlimHeaderToggle(!prev);
      return !prev;
    });
  }, []);

  const onUserViewChange = useCallback((newViewType: ETraceViewType) => {
    setPickedView(newViewType);
  }, []);

  const archiveTrace = useCallback(() => {
    submitTraceToArchiveFn(id);
  }, [submitTraceToArchiveFn, id]);

  const acknowledgeArchive = useCallback(() => {
    acknowledgeArchiveFn(id);
  }, [acknowledgeArchiveFn, id]);

  const focusUiFindMatches = useCallback(() => {
    if (traceData) {
      trackFocusMatches();
      zustandFocusUiFindMatches(traceData, spanSearchMatchIDs);
    }
  }, [zustandFocusUiFindMatches, traceData, spanSearchMatchIDs]);

  // Turns the search text into a keep or hide chip and clears the input, in one URL update.
  const convertSearchToClause = useCallback(
    (verb: 'keep' | 'hide') => {
      const text = uiFind?.trim();
      if (!text) return;
      applyFilter(
        { ...spanFilter, clauses: [...spanFilter.clauses, { verb, criterion: { shape: 'text', text } }] },
        { clearUiFind: true }
      );
    },
    [applyFilter, spanFilter, uiFind]
  );

  const spanPillActions = useMemo(
    () =>
      traceData
        ? makeSpanPillActions({
            trace: traceData,
            spanFilter,
            filteredOutSpanIDs,
            applyFilter,
            setUiFind: uiFind => updateUiFind({ navigate, location, trackFindFunction: trackFilter, uiFind }),
          })
        : null,
    [traceData, navigate, location, applyFilter, spanFilter, filteredOutSpanIDs]
  );

  const nextResult = useCallback(() => {
    trackNextMatch();
    scrollManagerRef.current.scrollToNextVisibleSpan();
  }, []);

  const prevResult = useCallback(() => {
    trackPrevMatch();
    scrollManagerRef.current.scrollToPrevVisibleSpan();
  }, []);

  // Each toggle tracks before it updates the layout.
  const onDetailPanelModeToggle = useCallback(() => {
    const mode = detailPanelMode === 'inline' ? 'sidepanel' : 'inline';
    trackDetailPanelMode(mode);
    setDetailPanelMode(mode);
  }, [detailPanelMode, setDetailPanelMode]);

  const onTimelineToggle = useCallback(() => {
    trackTimelineBarsVisible(!timelineBarsVisible);
    setTimelineBarsVisible(!timelineBarsVisible);
  }, [setTimelineBarsVisible, timelineBarsVisible]);

  if (traceError && !traceData) {
    return <ErrorMessage className="ub-m3" error={traceQueryError || 'Unknown error'} />;
  }
  if (traceLoading || !traceData) {
    return <LoadingIndicator className="u-mt-vast" centered label="Loading trace" />;
  }

  // spanSearchMatchIDs is null in the graph view, which counts the vertex keys it reports.
  let searchMatchCount = spanSearchMatchIDs ? spanSearchMatchIDs.size : 0;
  if (viewType === ETraceViewType.TraceGraph) {
    searchMatchCount = viewSearchMatches ? viewSearchMatches.size : 0;
  }

  const locationState = location.state;
  const isEmbedded = Boolean(embedded);
  const hasArchiveStorage = Boolean(backendCapabilities?.archiveStorage);
  const headerProps = {
    focusUiFindMatches,
    slimView,
    textFilter: uiFind,
    viewType,
    viewRange,
    canCollapse: !embedded || !embedded.timeline?.hideSummary || !embedded.timeline?.hideMinimap,
    clearSearch,
    detailPanelMode,
    enableSidePanel,
    hideMap:
      !viewTypeShowsMinimap(viewType) || Boolean(embedded?.timeline?.hideMinimap) || !timelineBarsVisible,
    hideSummary: Boolean(embedded?.timeline?.hideSummary),
    linkToStandalone: getUrl(id),
    nextResult,
    onArchiveClicked: archiveTrace,
    onReloadTrace,
    reloadingTrace: traceFetching,
    onDetailPanelModeToggle,
    onSlimViewClicked: toggleSlimView,
    onTimelineToggle,
    onTraceViewChange: onUserViewChange,
    prevResult,
    ref: searchBarRef,
    searchMatchCount,
    filteredOutSearchMatchCount,
    // The graph, statistics and flame graph views draw the whole trace, so the funnel belongs to
    // the timeline views alone.
    keepDisabledReason,
    hideDisabledReason,
    onConvertSearch: convertSearchToClause,
    spanFilterNode: viewTypeIsNavigable(viewType) ? spanFilterNode : null,
    disableJsonView,
    showArchiveButton: !isEmbedded && archiveEnabled && hasArchiveStorage,
    showStandaloneLink: isEmbedded,
    showViewOptions: !isEmbedded,
    timelineBarsVisible,
    toSearch: (locationState && locationState.fromSearch) || null,
    trace: traceData,
    updateNextViewRangeTime,
    updateViewRangeTime,
    useOtelTerms,
  };

  const sm = scrollManagerRef.current;
  let view;
  const cpResult = criticalPathEnabled
    ? memoizedTraceCriticalPath(traceData)
    : { sections: [], failed: false, errors: [] };
  const criticalPath = cpResult.sections;
  if (ETraceViewType.TraceTimelineViewer === viewType && headerHeight) {
    view = (
      <TraceTimelineViewer
        registerAccessors={sm.setAccessors}
        scrollToFirstVisibleSpan={sm.scrollToFirstVisibleSpan}
        uiFind={uiFind}
        filteredOutSpanIDs={filteredOutSpanIDs}
        onSearchResults={searchReporters.timeline}
        pageHeaderHeight={headerHeight}
        trace={traceData}
        timelineScale={timelineScale}
        filterTrace={filterTrace}
        criticalPath={criticalPath}
        spanFilterNode={spanFilterNode}
        updateNextViewRangeTime={updateNextViewRangeTime}
        updateViewRangeTime={updateViewRangeTime}
        viewRange={viewRange}
        useOtelTerms={useOtelTerms}
      />
    );
  } else if (ETraceViewType.GenAITimelineViewer === viewType && headerHeight) {
    view = (
      <TraceTimelineViewer
        registerAccessors={sm.setAccessors}
        scrollToFirstVisibleSpan={sm.scrollToFirstVisibleSpan}
        uiFind={uiFind}
        filteredOutSpanIDs={filteredOutSpanIDs}
        onSearchResults={searchReporters.genAI}
        pageHeaderHeight={headerHeight}
        trace={traceData}
        timelineScale={timelineScale}
        filterTrace={filterTrace}
        criticalPath={criticalPath}
        spanFilterNode={spanFilterNode}
        updateNextViewRangeTime={updateNextViewRangeTime}
        updateViewRangeTime={updateViewRangeTime}
        viewRange={viewRange}
        useOtelTerms={useOtelTerms}
      />
    );
  } else if (ETraceViewType.TraceGraph === viewType && headerHeight) {
    view = (
      <TraceGraph
        headerHeight={headerHeight}
        trace={traceData}
        uiFind={uiFind}
        onSearchResults={searchReporters.graph}
        traceGraphConfig={traceGraphConfig}
        useOtelTerms={useOtelTerms}
      />
    );
  } else if (ETraceViewType.TraceStatistics === viewType && headerHeight) {
    view = (
      <TraceStatistics
        trace={traceData}
        findMatchesIDs={spanSearchMatchIDs}
        uiFind={uiFind}
        useOtelTerms={useOtelTerms}
      />
    );
  } else if (ETraceViewType.TraceSpansView === viewType && headerHeight) {
    view = (
      <TraceSpanView
        key={traceData.traceID}
        trace={traceData}
        uiFindVertexKeys={spanSearchMatchIDs}
        uiFind={uiFind}
        useOtelTerms={useOtelTerms}
      />
    );
  } else if (ETraceViewType.TraceFlamegraph === viewType && headerHeight) {
    view = <TraceFlamegraph trace={traceData} />;
  } else if (ETraceViewType.TraceLogs === viewType && headerHeight) {
    view = <TraceLogsView trace={traceData} useOtelTerms={useOtelTerms} />;
  }

  return (
    <div>
      {archiveEnabled && (
        <ArchiveNotifier acknowledge={acknowledgeArchive} archivedState={archiveTraceState} />
      )}
      {cpResult.failed && !criticalPathErrorDismissed && (
        <Alert
          type="warning"
          closable
          onClose={() => setCriticalPathErrorDismissed(true)}
          message="Critical path could not be computed for this trace."
          description={cpResult.errors.join('; ')}
          style={{ margin: '8px 16px' }}
        />
      )}
      <div className="Tracepage--headerSection" ref={headerRefCallback}>
        <TracePageHeader {...headerProps} />
        {traceError && (
          <Alert
            type="warning"
            showIcon
            message="Trace reload failed. Showing the previously loaded trace."
            description={traceQueryError?.message || 'Unknown error'}
          />
        )}
      </div>
      {headerHeight ? (
        <section style={{ paddingTop: headerHeight }}>
          <SpanPillActionsContext.Provider value={spanPillActions}>{view}</SpanPillActionsContext.Provider>
        </section>
      ) : null}
    </div>
  );
}

type TracePageProps = {
  location: Location<LocationState>;
  params: { id: string };
};

export const TracePageRoute = (props: TracePageProps) => {
  const config = useConfig();
  const traceID = props.params.id;
  const { data: traceData } = useTrace(traceID);
  useNormalizeTraceId(traceID, traceData);
  // Uploads change only on the search page, which is unmounted on this route,
  // so the registry needs no subscription here. Recheck in the handler before
  // refetching to protect against a stale render.
  const isUploaded = isUploadedTrace(traceID);

  const onReloadTrace = useCallback(() => {
    if (isUploadedTrace(traceID)) return;
    void reloadBackendTrace(traceID);
  }, [traceID]);

  return (
    <TracePageImpl
      {...props}
      uiFind={parseUiFind(props.location.search ?? '')}
      onReloadTrace={isUploaded ? undefined : onReloadTrace}
      params={{ ...props.params, id: traceID }}
      archiveEnabled={Boolean(config.archiveEnabled)}
      enableSidePanel={Boolean(config.traceTimeline?.enableSidePanel)}
      backendCapabilities={config.backendCapabilities}
      criticalPathEnabled={config.criticalPathEnabled}
      disableJsonView={config.disableJsonView}
      traceGraphConfig={config.traceGraph}
      useOtelTerms={config.useOpenTelemetryTerms}
    />
  );
};

export default withRouteProps(TracePageRoute);
