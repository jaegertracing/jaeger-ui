// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';

import VerticalResizer from '../../../common/VerticalResizer';
import TimelineCollapser from './TimelineCollapser';
import TimelineViewingLayer from './TimelineViewingLayer';
import Ticks from '../Ticks';
import CollapsedGapMarkers from '../CollapsedGapMarkers';
import { getCollapsedGapLayout, type ITimelineScale } from '../collapsedGaps';
import TimelineRow from '../TimelineRow';
import { TUpdateViewRangeTimeFunction, IViewRangeTime, ViewRangeTimeUpdate } from '../../types';
import { IOtelSpan } from '../../../../types/otel';
import {
  MIN_TIMELINE_COLUMN_WIDTH,
  SIDE_PANEL_WIDTH_MAX,
  SIDE_PANEL_WIDTH_MIN,
  SPAN_NAME_COLUMN_WIDTH_MIN,
} from '../store.constants';

import './TimelineHeaderRow.css';

type TimelineHeaderRowProps = {
  duration: number;
  // nameColumnWidth is the page fraction of the name column (pre-computed by the parent).
  // When timeline bars are hidden the side panel absorbs the timeline column; the name column
  // keeps its stored pixel width, so nameColumnWidth equals spanNameColumnWidth in all cases
  // except when there is no side panel and bars are hidden (then it is 1).
  nameColumnWidth: number;
  numTicks: number;
  onCollapseAll: () => void;
  onCollapseOne: () => void;
  onColummWidthChange: (width: number) => void;
  onSidePanelWidthChange: (width: number) => void;
  onExpandAll: () => void;
  onExpandOne: () => void;
  resizerMax: number;
  spanFilterNode?: React.ReactNode;
  sidePanelVisible: boolean;
  sidePanelWidth: number;
  // What the cell above the side panel shows, on one line.
  sidePanelTitle: React.ReactNode;
  timelineBarsVisible: boolean;
  // Draws collapsed gaps narrower than their duration; null keeps the timeline linear.
  timelineScale?: ITimelineScale | null;
  updateNextViewRangeTime: (update: ViewRangeTimeUpdate) => void;
  updateViewRangeTime: TUpdateViewRangeTimeFunction;
  viewRangeTime: IViewRangeTime;
  useOtelTerms: boolean;
};

// The time, relative to the trace start, of each evenly spaced tick when gaps are collapsed.
export function getTickTimes(
  scale: ITimelineScale | null,
  viewStart: number,
  viewEnd: number,
  duration: number,
  numTicks: number
): number[] | null {
  if (!scale || numTicks < 2) return null;
  const displayStart = scale.toDisplay(viewStart);
  const displayWindow = scale.toDisplay(viewEnd) - displayStart;
  return Array.from(
    { length: numTicks },
    (_, i) => scale.fromDisplay(displayStart + (i / (numTicks - 1)) * displayWindow) * duration
  );
}

export default function TimelineHeaderRow(props: TimelineHeaderRowProps) {
  const {
    duration,
    nameColumnWidth,
    numTicks,
    onCollapseAll,
    onCollapseOne,
    onColummWidthChange,
    onSidePanelWidthChange,
    onExpandAll,
    onExpandOne,
    resizerMax,
    spanFilterNode,
    sidePanelVisible,
    sidePanelWidth,
    sidePanelTitle,
    timelineBarsVisible,
    timelineScale = null,
    updateViewRangeTime,
    updateNextViewRangeTime,
    viewRangeTime,
  } = props;
  const onSidePanelPositionChange = React.useCallback(
    (newPosition: number) => onSidePanelWidthChange(1 - newPosition),
    [onSidePanelWidthChange]
  );
  const [viewStart, viewEnd] = viewRangeTime.current;
  const startTime = (viewStart * duration) as IOtelSpan['startTime'];
  const endTime = (viewEnd * duration) as IOtelSpan['endTime'];
  const tickTimes = React.useMemo(
    () => getTickTimes(timelineScale, viewStart, viewEnd, duration, numTicks),
    [timelineScale, viewStart, viewEnd, duration, numTicks]
  );
  const collapsedGaps = React.useMemo(
    () => getCollapsedGapLayout(timelineScale, viewStart, viewEnd),
    [timelineScale, viewStart, viewEnd]
  );
  const timelineColumnWidth = 1 - nameColumnWidth - (sidePanelVisible ? sidePanelWidth : 0);
  return (
    <TimelineRow className="TimelineHeaderRow">
      <TimelineRow.Cell className="ub-flex ub-px2" width={nameColumnWidth}>
        <h3 className="TimelineHeaderRow--title">
          Service &amp; {props.useOtelTerms ? 'Span Name' : 'Operation'}
        </h3>
        {spanFilterNode}
        <TimelineCollapser
          onCollapseAll={onCollapseAll}
          onExpandAll={onExpandAll}
          onCollapseOne={onCollapseOne}
          onExpandOne={onExpandOne}
        />
      </TimelineRow.Cell>
      {timelineBarsVisible && (
        <TimelineRow.Cell width={timelineColumnWidth}>
          <TimelineViewingLayer
            boundsInvalidator={nameColumnWidth}
            updateNextViewRangeTime={updateNextViewRangeTime}
            updateViewRangeTime={updateViewRangeTime}
            viewRangeTime={viewRangeTime}
            timelineScale={timelineScale}
          />
          <Ticks
            numTicks={numTicks}
            startTime={startTime}
            endTime={endTime}
            tickTimes={tickTimes}
            showLabels
          />
          <CollapsedGapMarkers gaps={collapsedGaps} showLabels />
        </TimelineRow.Cell>
      )}
      {sidePanelVisible && (
        <TimelineRow.Cell className="ub-flex ub-px2 TimelineHeaderRow--sidePanelCell" width={sidePanelWidth}>
          {sidePanelTitle}
        </TimelineRow.Cell>
      )}
      {(timelineBarsVisible || sidePanelVisible) && (
        <VerticalResizer
          position={nameColumnWidth}
          onChange={onColummWidthChange}
          min={SPAN_NAME_COLUMN_WIDTH_MIN}
          max={resizerMax}
        />
      )}
      {sidePanelVisible && timelineBarsVisible && (
        <VerticalResizer
          position={1 - sidePanelWidth}
          onChange={onSidePanelPositionChange}
          min={1 - Math.min(SIDE_PANEL_WIDTH_MAX, 1 - nameColumnWidth - MIN_TIMELINE_COLUMN_WIDTH)}
          max={1 - SIDE_PANEL_WIDTH_MIN}
        />
      )}
    </TimelineRow>
  );
}
