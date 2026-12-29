// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import {
  getEffectiveAttributeColumnWidths,
  getSelectedSpanID,
  MIN_TIMELINE_COLUMN_WIDTH,
  SIDE_PANEL_WIDTH_MIN,
  SPAN_NAME_COLUMN_WIDTH_MAX,
  SPAN_NAME_COLUMN_WIDTH_MIN,
  useDisplayedLayoutStore,
  useTraceTimelineStore,
} from './store';
import {
  trackCollapseAll,
  trackCollapseOne,
  trackColumnWidth,
  trackExpandAll,
  trackExpandOne,
} from './store.track';
import SpanDetailSidePanel from './SpanDetailSidePanel';
import SpanTitle from './SpanTitle';
import TimelineHeaderRow from './TimelineHeaderRow';
import TimelineScrollbar from './TimelineScrollbar';
import { collapseTargets } from './generateRowStates';
import { evaluateSpanFilter } from '../spanFilter';
import { type IAttributeColumn, useAttributeColumnsEnabled } from './attributeColumns';
import { useSpanPillsEnabled } from './spanPills';
import useFocusSpan from './useFocusSpan';
import useTimelineSearch from './useTimelineSearch';
import VirtualizedTraceView from './VirtualizedTraceView';
import type { ITimelineScale } from './collapsedGaps';
import { merge as mergeShortcuts } from '../keyboard-shortcuts';
import { Accessors } from '../ScrollManager';
import { TOnSearchResults, TUpdateViewRangeTimeFunction, IViewRange, ViewRangeTimeUpdate } from '../types';
import { TNil } from '../../../types';
import { IOtelTrace } from '../../../types/otel';
import { CriticalPathSection } from '../../../types/critical_path';

import './index.css';

type TProps = {
  registerAccessors: (accessors: Accessors) => void;
  // The search text. The view finds its own matches and reports them through `onSearchResults`.
  uiFind: string | TNil;
  // The spans the page's span filter removes from the timeline, which the search leaves out of the matches.
  filteredOutSpanIDs: ReadonlySet<string>;
  onSearchResults: TOnSearchResults;
  scrollToFirstVisibleSpan: () => void;
  // Height of the TracePage header, which pads this view down by that much. The side panel measures
  // its own document offset, so it has to know when that padding changes.
  pageHeaderHeight: number;
  trace: IOtelTrace;
  // The trace the page's span filter is resolved for; see `useSpanFilter`.
  filterTrace: IOtelTrace | TNil;
  criticalPath: CriticalPathSection[];
  // The funnel button of the span filter, which the page owns and the column header shows.
  spanFilterNode?: React.ReactNode;
  onAttributeColumnsChange?: (columns: readonly string[]) => void;
  updateNextViewRangeTime: (update: ViewRangeTimeUpdate) => void;
  updateViewRangeTime: TUpdateViewRangeTimeFunction;
  viewRange: IViewRange;
  // The scale that draws collapsed gaps narrower, built once by the page; null keeps the timeline linear.
  timelineScale?: ITimelineScale | null;
  useOtelTerms: boolean;
};

const NUM_TICKS = 5;
const EMPTY_COLUMN_KEYS: string[] = [];
const EMPTY_COLUMN_WIDTHS: Record<string, number> = {};

/**
 * `TraceTimelineViewer` now renders the header row because it is sensitive to
 * `props.viewRange.time.cursor`. If `VirtualizedTraceView` renders it, it will
 * re-render the ListView every time the cursor is moved on the trace minimap
 * or `TimelineHeaderRow`.
 */

export const TraceTimelineViewerImpl = (props: TProps) => {
  const {
    updateNextViewRangeTime,
    updateViewRangeTime,
    viewRange,
    pageHeaderHeight,
    trace,
    timelineScale = null,
    spanFilterNode,
    onAttributeColumnsChange,
    useOtelTerms,
    uiFind,
    filteredOutSpanIDs,
    onSearchResults,
    ...rest
  } = props;

  const searchMatchIDs = useTimelineSearch(uiFind, trace.spans, filteredOutSpanIDs, onSearchResults);

  // Layout preferences are owned by Zustand. Each handler tracks before it updates the store.
  const detailPanelMode = useDisplayedLayoutStore(s => s.detailPanelMode);
  const sidePanelWidth = useDisplayedLayoutStore(s => s.sidePanelWidth);
  const spanNameColumnWidth = useDisplayedLayoutStore(s => s.spanNameColumnWidth);
  const timelineBarsVisible = useDisplayedLayoutStore(s => s.timelineBarsVisible);
  const attributeColumns = useDisplayedLayoutStore(s => s.attributeColumns);
  const attributeColumnWidths = useDisplayedLayoutStore(s => s.attributeColumnWidths);
  const zustandSetSpanNameColumnWidth = useDisplayedLayoutStore(s => s.setSpanNameColumnWidth);
  const zustandSetSidePanelWidth = useDisplayedLayoutStore(s => s.setSidePanelWidth);
  const zustandSetAttributeColumns = useDisplayedLayoutStore(s => s.setAttributeColumns);
  const zustandSetAttributeColumnWidth = useDisplayedLayoutStore(s => s.setAttributeColumnWidth);

  const detailStates = useTraceTimelineStore(s => s.detailStates);
  const selectedSpanID = detailPanelMode === 'sidepanel' ? getSelectedSpanID(detailStates) : null;
  const zustandCollapseAll = useTraceTimelineStore(s => s.collapseAll);
  const zustandCollapseOne = useTraceTimelineStore(s => s.collapseOne);
  const zustandExpandAll = useTraceTimelineStore(s => s.expandAll);
  const zustandExpandOne = useTraceTimelineStore(s => s.expandOne);
  const spanFilter = useTraceTimelineStore(s => s.spanFilter);
  // The bulk collapse actions walk the spans that have rows, at their depth in the drawn tree, so
  // that a filtered-out span cannot absorb a level of "collapse one" or "expand one" that the user never
  // sees.
  const collapseSpans = useMemo(() => {
    const { filteredOutSpanIDs } = evaluateSpanFilter(trace.spans, spanFilter);
    return collapseTargets(trace.spans, filteredOutSpanIDs, spanFilter.treeMode);
  }, [trace.spans, spanFilter]);

  const setSpanNameColumnWidth = useCallback(
    (width: number) => {
      trackColumnWidth(width);
      zustandSetSpanNameColumnWidth(width);
    },
    [zustandSetSpanNameColumnWidth]
  );

  const setSidePanelWidth = useCallback(
    (width: number) => {
      trackColumnWidth(width);
      zustandSetSidePanelWidth(width);
    },
    [zustandSetSidePanelWidth]
  );

  const setAttributeColumnWidth = useCallback(
    (key: string, width: number) => {
      trackColumnWidth(width);
      zustandSetAttributeColumnWidth(key, width);
    },
    [zustandSetAttributeColumnWidth]
  );

  const attributeColumnsEnabled = useAttributeColumnsEnabled();
  const activeColumnKeys = attributeColumnsEnabled
    ? (attributeColumns ?? EMPTY_COLUMN_KEYS)
    : EMPTY_COLUMN_KEYS;

  const removeAttributeColumn = useCallback(
    (key: string) => {
      const next = activeColumnKeys.filter(col => col !== key);
      if (onAttributeColumnsChange) {
        onAttributeColumnsChange(next);
      } else {
        zustandSetAttributeColumns(next);
      }
    },
    [activeColumnKeys, onAttributeColumnsChange, zustandSetAttributeColumns]
  );

  // Side panel is permanently visible whenever side panel mode is active.
  const sidePanelActive = detailPanelMode === 'sidepanel';

  const collapseAll = useCallback(() => {
    trackCollapseAll();
    zustandCollapseAll(collapseSpans);
  }, [collapseSpans, zustandCollapseAll]);

  const collapseOne = useCallback(() => {
    trackCollapseOne();
    zustandCollapseOne(collapseSpans);
  }, [collapseSpans, zustandCollapseOne]);

  const expandAll = useCallback(() => {
    trackExpandAll();
    zustandExpandAll();
  }, [zustandExpandAll]);

  const expandOne = useCallback(() => {
    trackExpandOne();
    zustandExpandOne(collapseSpans);
  }, [collapseSpans, zustandExpandOne]);

  useEffect(() => {
    mergeShortcuts({
      collapseAll,
      expandAll,
      collapseOne,
      expandOne,
    });
  }, [collapseAll, expandAll, collapseOne, expandOne]);

  const spanPillsEnabled = useSpanPillsEnabled();

  const { widths: pageAttrWidths, totalWidth: totalPageAttrWidth } = useMemo(
    () =>
      getEffectiveAttributeColumnWidths({
        attributeColumns: activeColumnKeys,
        attributeColumnWidths: attributeColumnWidths ?? EMPTY_COLUMN_WIDTHS,
        detailPanelMode,
        timelineBarsVisible,
      }),
    [activeColumnKeys, attributeColumnWidths, detailPanelMode, timelineBarsVisible]
  );

  const headerAttributeColumns: ReadonlyArray<IAttributeColumn> = useMemo(
    () => activeColumnKeys.map(key => ({ key, width: pageAttrWidths[key] })),
    [activeColumnKeys, pageAttrWidths]
  );

  // When timeline bars are hidden with the side panel active, the side panel expands to absorb
  // the timeline column so the Service/Operation and custom attribute columns keep their pixel widths unchanged.
  const effectiveSidePanelWidth =
    sidePanelActive && !timelineBarsVisible ? 1 - spanNameColumnWidth - totalPageAttrWidth : sidePanelWidth;

  // Fraction of the main (non-panel) content area occupied by the name column.
  // In side panel mode the --main container is narrowed; rescaling keeps the name column at its
  // stored pixel width. When timeline bars are hidden with no side panel, the name column absorbs
  // the remaining width (= 1 - totalPageAttrWidth).
  const panelFraction = sidePanelActive ? effectiveSidePanelWidth : 0;
  const mainFraction = 1 - panelFraction;
  // Page-fraction width of the name column header cell and resizer position.
  // Equals spanNameColumnWidth when bars are visible or the side panel is active.
  // When bars are hidden with no side panel, the name column spans 1 - totalPageAttrWidth.
  const headerNameWidth =
    !timelineBarsVisible && !sidePanelActive ? 1 - totalPageAttrWidth : spanNameColumnWidth;
  const nameColumnWidth = Math.min(headerNameWidth / mainFraction, 1);
  const mainAttributeColumns: ReadonlyArray<IAttributeColumn> = useMemo(
    () => activeColumnKeys.map(key => ({ key, width: pageAttrWidths[key] / mainFraction })),
    [activeColumnKeys, pageAttrWidths, mainFraction]
  );
  let resizerMax: number;
  if (sidePanelActive && timelineBarsVisible) {
    resizerMax = mainFraction - totalPageAttrWidth - MIN_TIMELINE_COLUMN_WIDTH;
  } else if (sidePanelActive && !timelineBarsVisible) {
    resizerMax = 1 - SIDE_PANEL_WIDTH_MIN - totalPageAttrWidth;
  } else {
    resizerMax = Math.min(SPAN_NAME_COLUMN_WIDTH_MAX, 1 - totalPageAttrWidth - MIN_TIMELINE_COLUMN_WIDTH);
  }
  resizerMax = Math.max(SPAN_NAME_COLUMN_WIDTH_MIN, Math.min(resizerMax, 1));

  // The side panel shows the selected span, or the first span that the span filter shows when no
  // span is selected, which is the root span under an empty filter. A filter that hides every span
  // leaves the panel empty.
  const sidePanelSpan = useMemo(
    () =>
      selectedSpanID !== null
        ? trace.spanMap.get(selectedSpanID)
        : trace.spans.find(span => !filteredOutSpanIDs.has(span.spanID)),
    [trace, selectedSpanID, filteredOutSpanIDs]
  );
  const focusSpan = useFocusSpan(trace);
  const sidePanelTitle = sidePanelSpan && (
    <SpanTitle span={sidePanelSpan} focusSpan={focusSpan} filteredOutSpanIDs={filteredOutSpanIDs} />
  );

  // TimelineHeaderRow is position:fixed (see TimelineHeaderRow.css), so it takes no space in the
  // document flow. layoutRef is on the --sidePanelLayout div, which therefore starts at the same
  // document position as the header row: top + scrollY is both the layout area's document offset
  // and the header row's viewport top. The side panel starts one header row below that.
  const layoutRef = useRef<HTMLDivElement>(null);
  const [layoutTop, setLayoutTop] = useState<number | null>(null);

  useLayoutEffect(() => {
    if (!sidePanelActive) return;
    const measure = () => {
      /* istanbul ignore next */
      if (!layoutRef.current) return;
      const { top } = layoutRef.current.getBoundingClientRect();
      setLayoutTop(top + window.scrollY);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('resize', measure);
    };
    // pageHeaderHeight is a dependency because TracePage pads this view down by it, so a change
    // moves the layout container without resizing it. The header is taller in timeline view than in
    // the others, since only the timeline shows the minimap, and its height reaches TracePage's
    // state one commit after the view switches — too late for the measurement taken on mount.
  }, [sidePanelActive, pageHeaderHeight]);

  const headerRow = (
    <TimelineHeaderRow
      attributeColumns={headerAttributeColumns}
      duration={trace.duration}
      nameColumnWidth={headerNameWidth}
      numTicks={NUM_TICKS}
      onAttributeColumnWidthChange={setAttributeColumnWidth}
      onCollapseAll={collapseAll}
      onCollapseOne={collapseOne}
      onColummWidthChange={setSpanNameColumnWidth}
      onRemoveAttributeColumn={removeAttributeColumn}
      onSidePanelWidthChange={setSidePanelWidth}
      onExpandAll={expandAll}
      onExpandOne={expandOne}
      resizerMax={resizerMax}
      spanFilterNode={spanFilterNode}
      sidePanelVisible={sidePanelActive}
      sidePanelWidth={effectiveSidePanelWidth}
      sidePanelTitle={sidePanelTitle}
      timelineBarsVisible={timelineBarsVisible}
      timelineScale={timelineScale}
      viewRangeTime={viewRange.time}
      updateNextViewRangeTime={updateNextViewRangeTime}
      updateViewRangeTime={updateViewRangeTime}
      useOtelTerms={useOtelTerms}
    />
  );

  const virtualizedView = (
    <VirtualizedTraceView
      {...rest}
      attributeColumns={mainAttributeColumns}
      searchMatchIDs={searchMatchIDs}
      trace={trace}
      useOtelTerms={useOtelTerms}
      currentViewRangeTime={viewRange.time.current}
      nameColumnWidth={nameColumnWidth}
      // TracePage pads this view down by the page header, so a change of its height moves the list.
      timelineScale={timelineScale}
      listTopOffsetKey={pageHeaderHeight}
      spanPillsEnabled={spanPillsEnabled}
    />
  );

  const [viewStart, viewEnd] = viewRange.time.current;
  const timelineId = 'trace-timeline-viewer';
  const scrollbar = timelineBarsVisible && (
    <TimelineScrollbar
      ariaControls={timelineId}
      nameColumnWidth={nameColumnWidth}
      timelineColumnWidth={1 - nameColumnWidth}
      updateViewRangeTime={updateViewRangeTime}
      viewStart={viewStart}
      viewEnd={viewEnd}
    />
  );
  if (sidePanelActive) {
    const mainWidth = (1 - effectiveSidePanelWidth) * 100;
    // The header row height stays in CSS so that vars.css remains its only definition.
    const headerRowHeight = 'var(--timeline-header-row-height)';
    const sidePanelStyle: React.CSSProperties = {
      width: `${effectiveSidePanelWidth * 100}%`,
      ...(layoutTop !== null && {
        top: `calc(${layoutTop}px + ${headerRowHeight})`,
        height: `calc(100vh - ${layoutTop}px - ${headerRowHeight})`,
      }),
    };
    return (
      <div id={timelineId} className="TraceTimelineViewer">
        {headerRow}
        <div className="TraceTimelineViewer--sidePanelLayout" ref={layoutRef}>
          <div className="TraceTimelineViewer--main" style={{ width: `${mainWidth}%` }}>
            {virtualizedView}
            {scrollbar}
          </div>
          <div className="TraceTimelineViewer--sidePanel" style={sidePanelStyle}>
            {sidePanelSpan && (
              <SpanDetailSidePanel
                trace={trace}
                span={sidePanelSpan}
                currentViewRangeTime={viewRange.time.current}
                useOtelTerms={useOtelTerms}
              />
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div id={timelineId} className="TraceTimelineViewer">
      {headerRow}
      {virtualizedView}
      {scrollbar}
    </div>
  );
};

// Skips re-rendering when the props are shallow-equal.
export default React.memo(TraceTimelineViewerImpl);
