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
 * Reports a view's search matches to the page, which shows their count in the header; the matches
 * are span IDs, or vertex keys in the graph view. `searchMatches` holds the search matches that the
 * span filter leaves and `filteredOutSearchMatchCount` counts the ones it removes; views that do
 * not filter omit the count. When subtree focus narrows the displayed matches,
 * `filterOnlyMatches` supplies the whole-trace set for filter actions.
 */
export type TOnSearchResults = (
  searchMatches: Set<string> | TNil,
  filteredOutSearchMatchCount?: number,
  filterOnlyMatches?: Set<string> | TNil
) => void;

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
