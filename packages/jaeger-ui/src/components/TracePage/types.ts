// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import { TNil } from '../../types';

interface ITimeCursorUpdate {
  cursor: number | TNil;
}

interface ITimeReframeUpdate {
  reframe: {
    anchor: number;
    shift: number;
  };
}

interface ITimeShiftEndUpdate {
  shiftEnd: number;
}

interface ITimeShiftStartUpdate {
  shiftStart: number;
}

export type TUpdateViewRangeTimeFunction = (start: number, end: number, trackSrc?: string) => void;

export type ViewRangeTimeUpdate =
  | ITimeCursorUpdate
  | ITimeReframeUpdate
  | ITimeShiftEndUpdate
  | ITimeShiftStartUpdate;

export interface IViewRangeTime {
  current: [number, number];
  cursor?: number | TNil;
  reframe?: {
    anchor: number;
    shift: number;
  };
  shiftEnd?: number;
  shiftStart?: number;
}

export interface IViewRange {
  time: IViewRangeTime;
}

/**
 * Reports a view's search matches to the page, which shows the count in the header. The matches are
 * span IDs, or vertex keys in the graph view. `hiddenCount` is the number of text matches that the
 * span filter hides; views that do not filter omit it.
 */
export type TOnSearchResults = (matches: Set<string> | TNil, hiddenCount?: number) => void;

export enum ETraceViewType {
  TraceTimelineViewer = 'TraceTimelineViewer',
  TraceGraph = 'TraceGraph',
  TraceStatistics = 'TraceStatistics',
  TraceSpansView = 'TraceSpansView',
  TraceFlamegraph = 'TraceFlamegraph',
  TraceLogs = 'TraceLogs',
  GenAITimelineViewer = 'GenAITimelineViewer',
}

export function viewTypeShowsMinimap(viewType: ETraceViewType): boolean {
  return viewType === ETraceViewType.TraceTimelineViewer || viewType === ETraceViewType.GenAITimelineViewer;
}

export function viewTypeIsNavigable(viewType: ETraceViewType): boolean {
  return viewType === ETraceViewType.TraceTimelineViewer || viewType === ETraceViewType.GenAITimelineViewer;
}
