// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { IoClose } from 'react-icons/io5';

import VerticalResizer from '../../../common/VerticalResizer';
import TimelineCollapser from './TimelineCollapser';
import TimelineViewingLayer from './TimelineViewingLayer';
import Ticks from '../Ticks';
import CollapsedGapMarkers from '../CollapsedGapMarkers';
import { getCollapsedTickLabels, getVisibleCollapsedGaps, type ITimelineScale } from '../collapsedGaps';
import TimelineRow from '../TimelineRow';
import type { IAttributeColumn } from '../attributeColumns';
import { TUpdateViewRangeTimeFunction, IViewRangeTime, ViewRangeTimeUpdate } from '../../types';
import { IOtelSpan } from '../../../../types/otel';
import {
  ATTRIBUTE_COLUMN_WIDTH_MAX,
  ATTRIBUTE_COLUMN_WIDTH_MIN,
  MIN_TIMELINE_COLUMN_WIDTH,
  SIDE_PANEL_WIDTH_MAX,
  SIDE_PANEL_WIDTH_MIN,
  SPAN_NAME_COLUMN_WIDTH_MIN,
} from '../store.constants';

import './TimelineHeaderRow.css';

const EMPTY_ATTRIBUTE_COLUMNS: ReadonlyArray<IAttributeColumn> = [];

type TimelineHeaderRowProps = {
  attributeColumns?: ReadonlyArray<IAttributeColumn>;
  duration: number;
  // nameColumnWidth is the page fraction of the name column (pre-computed by the parent).
  // When timeline bars are hidden the side panel absorbs the timeline column; the name column
  // keeps its stored pixel width, so nameColumnWidth equals spanNameColumnWidth in all cases
  // except when there is no side panel and bars are hidden (then it is 1 - totalAttrWidth).
  nameColumnWidth: number;
  numTicks: number;
  onAttributeColumnWidthChange?: (key: string, width: number) => void;
  onCollapseAll: () => void;
  onCollapseOne: () => void;
  onColummWidthChange: (width: number) => void;
  onRemoveAttributeColumn?: (key: string) => void;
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

export default function TimelineHeaderRow(props: TimelineHeaderRowProps) {
  const {
    attributeColumns = EMPTY_ATTRIBUTE_COLUMNS,
    duration,
    nameColumnWidth,
    numTicks,
    onAttributeColumnWidthChange,
    onCollapseAll,
    onCollapseOne,
    onColummWidthChange,
    onRemoveAttributeColumn,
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
  const totalAttrWidth = attributeColumns.reduce((sum, col) => sum + col.width, 0);
  const tickLabels = React.useMemo(
    () => getCollapsedTickLabels(timelineScale, viewStart, viewEnd, duration, numTicks),
    [timelineScale, viewStart, viewEnd, duration, numTicks]
  );
  // One pass finds both the gaps to draw and those too narrow for a marker, and the span rows
  // reuse it for the same view.
  const { layout: collapsedGaps, hidden: hiddenGaps } = React.useMemo(
    () => getVisibleCollapsedGaps(timelineScale, viewStart, viewEnd),
    [timelineScale, viewStart, viewEnd]
  );
  const timelineColumnWidth = 1 - nameColumnWidth - totalAttrWidth - (sidePanelVisible ? sidePanelWidth : 0);
  const hasRightColumns = timelineBarsVisible || sidePanelVisible;

  const attributeColumnBounds: Array<{ col: IAttributeColumn; start: number; end: number }> = [];
  let runningOffset = nameColumnWidth;
  for (const col of attributeColumns) {
    const start = runningOffset;
    const end = start + col.width;
    attributeColumnBounds.push({ col, start, end });
    runningOffset = end;
  }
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
      {attributeColumns.map(col => (
        <TimelineRow.Cell
          key={col.key}
          className="ub-flex ub-px2 TimelineHeaderRow--attributeCell"
          width={col.width}
        >
          <span className="TimelineHeaderRow--attributeTitle" title={col.key}>
            {col.key}
          </span>
          {onRemoveAttributeColumn && (
            <button
              type="button"
              className="TimelineHeaderRow--removeColumnBtn"
              aria-label={`Remove ${col.key} column`}
              title={`Remove ${col.key} column`}
              onClick={() => onRemoveAttributeColumn(col.key)}
            >
              <IoClose />
            </button>
          )}
        </TimelineRow.Cell>
      ))}
      {timelineBarsVisible && (
        <TimelineRow.Cell className="TimelineHeaderRow--timelineCell" width={timelineColumnWidth}>
          {/* The page tears are drawn first, so that the cursor guide and the drag selection, and
              a tick label that runs into a tear, stay on top of them. */}
          <CollapsedGapMarkers gaps={collapsedGaps} hiddenGaps={hiddenGaps} showLabels />
          <TimelineViewingLayer
            boundsInvalidator={nameColumnWidth + totalAttrWidth}
            updateNextViewRangeTime={updateNextViewRangeTime}
            updateViewRangeTime={updateViewRangeTime}
            viewRangeTime={viewRangeTime}
            timelineScale={timelineScale}
          />
          <Ticks
            numTicks={numTicks}
            startTime={startTime}
            endTime={endTime}
            tickLabels={tickLabels}
            showLabels
          />
        </TimelineRow.Cell>
      )}
      {sidePanelVisible && (
        <TimelineRow.Cell className="ub-flex ub-px2 TimelineHeaderRow--sidePanelCell" width={sidePanelWidth}>
          {sidePanelTitle}
        </TimelineRow.Cell>
      )}
      {hasRightColumns && (
        <VerticalResizer
          position={nameColumnWidth}
          onChange={onColummWidthChange}
          min={SPAN_NAME_COLUMN_WIDTH_MIN}
          max={resizerMax}
        />
      )}
      {onAttributeColumnWidthChange &&
        attributeColumnBounds.map(({ col, start, end }) => {
          const otherColsWidth = totalAttrWidth - col.width;
          if (hasRightColumns) {
            const rightReserved = timelineBarsVisible
              ? MIN_TIMELINE_COLUMN_WIDTH + (sidePanelVisible ? sidePanelWidth : 0)
              : SIDE_PANEL_WIDTH_MIN;
            const maxColWidth = Math.max(
              ATTRIBUTE_COLUMN_WIDTH_MIN,
              Math.min(ATTRIBUTE_COLUMN_WIDTH_MAX, 1 - nameColumnWidth - otherColsWidth - rightReserved)
            );
            return (
              <VerticalResizer
                key={`attr-resizer-${col.key}`}
                position={end}
                min={start + ATTRIBUTE_COLUMN_WIDTH_MIN}
                max={start + maxColWidth}
                onChange={newPosition => onAttributeColumnWidthChange(col.key, newPosition - start)}
              />
            );
          }
          const maxColWidth = Math.max(
            ATTRIBUTE_COLUMN_WIDTH_MIN,
            Math.min(ATTRIBUTE_COLUMN_WIDTH_MAX, 1 - SPAN_NAME_COLUMN_WIDTH_MIN - otherColsWidth)
          );
          return (
            <VerticalResizer
              key={`attr-resizer-${col.key}`}
              position={start}
              min={end - maxColWidth}
              max={end - ATTRIBUTE_COLUMN_WIDTH_MIN}
              onChange={newPosition => onAttributeColumnWidthChange(col.key, end - newPosition)}
            />
          );
        })}
      {sidePanelVisible && timelineBarsVisible && (
        <VerticalResizer
          position={1 - sidePanelWidth}
          onChange={onSidePanelPositionChange}
          min={
            1 -
            Math.min(SIDE_PANEL_WIDTH_MAX, 1 - nameColumnWidth - totalAttrWidth - MIN_TIMELINE_COLUMN_WIDTH)
          }
          max={1 - SIDE_PANEL_WIDTH_MIN}
        />
      )}
    </TimelineRow>
  );
}
