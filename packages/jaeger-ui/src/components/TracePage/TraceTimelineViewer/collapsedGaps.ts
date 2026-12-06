// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

// The share of the timeline width that one collapsed gap takes.
const COLLAPSED_GAP_WIDTH = 0.02;
// Collapsed gaps together never take more than this share of the timeline width.
const MAX_TOTAL_COLLAPSED_WIDTH = 0.5;

/** The part of a span that the gap search reads. */
interface ITimeRange {
  startTime: number;
  endTime: number;
}

/** A stretch of the trace, in absolute microseconds, during which no span was running. */
export interface ICollapsedGap {
  start: number;
  end: number;
}

/**
 * Maps between a fraction of the trace duration, as the view range uses, and a fraction of the
 * timeline width, when collapsed gaps are drawn narrower than their duration.
 */
export interface ITimelineScale {
  // The collapsed gaps as fractions of the trace duration, with their duration in microseconds.
  gaps: ReadonlyArray<{ start: number; end: number; duration: number }>;
  toDisplay: (fraction: number) => number;
  fromDisplay: (position: number) => number;
}

/**
 * Finds the gaps in which no span is running and that are longer than the time covered by all
 * spans together, so that collapsing them leaves most of the width to the spans.
 */
export function findCollapsibleGaps(spans: ReadonlyArray<ITimeRange>): ICollapsedGap[] {
  if (spans.length < 2) return [];
  const intervals = spans.map(span => [span.startTime, span.endTime]).sort((a, b) => a[0] - b[0]);

  const covered: number[][] = [];
  let [curStart, curEnd] = intervals[0];
  for (let i = 1; i < intervals.length; i++) {
    const [start, end] = intervals[i];
    if (start > curEnd) {
      covered.push([curStart, curEnd]);
      curStart = start;
      curEnd = end;
    } else if (end > curEnd) {
      curEnd = end;
    }
  }
  covered.push([curStart, curEnd]);

  const coveredTime = covered.reduce((sum, [start, end]) => sum + (end - start), 0);
  if (coveredTime <= 0) return [];

  const gaps: ICollapsedGap[] = [];
  for (let i = 1; i < covered.length; i++) {
    const start = covered[i - 1][1];
    const end = covered[i][0];
    if (end - start > coveredTime) {
      gaps.push({ start, end });
    }
  }
  return gaps;
}

// Piecewise-linear interpolation through the knots (xs[i], ys[i]); xs is ascending. Values outside
// the knots continue the first or last segment.
function interpolate(xs: number[], ys: number[], x: number): number {
  let lo = 0;
  let hi = xs.length - 1;
  if (x <= xs[0]) {
    hi = 1;
  } else if (x >= xs[hi]) {
    lo = hi - 1;
  } else {
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] <= x) lo = mid;
      else hi = mid;
    }
  }
  const dx = xs[hi] - xs[lo];
  return dx === 0 ? ys[lo] : ys[lo] + ((x - xs[lo]) * (ys[hi] - ys[lo])) / dx;
}

/**
 * Creates the scale that draws each gap at a small fixed width, or returns null when the trace has
 * no gap to collapse, in which case the timeline stays linear.
 */
export function createTimelineScale(
  traceStart: number,
  traceEnd: number,
  gaps: ReadonlyArray<ICollapsedGap>
): ITimelineScale | null {
  const duration = traceEnd - traceStart;
  if (!gaps.length || duration <= 0) return null;

  const gapWidth = Math.min(COLLAPSED_GAP_WIDTH, MAX_TOTAL_COLLAPSED_WIDTH / gaps.length);
  const hiddenFraction = gaps.reduce((sum, gap) => sum + (gap.end - gap.start), 0) / duration;
  // The width, in trace fractions, of the timeline once the gaps are collapsed; each gap takes
  // `gapWidth` of it.
  const total = (1 - hiddenFraction) / (1 - gaps.length * gapWidth);
  const collapsed = gapWidth * total;

  const xs = [0];
  const ys = [0];
  const gapFractions: ITimelineScale['gaps'][number][] = [];
  let shift = 0;
  gaps.forEach(gap => {
    const start = (gap.start - traceStart) / duration;
    const end = (gap.end - traceStart) / duration;
    gapFractions.push({ start, end, duration: gap.end - gap.start });
    xs.push(start, end);
    ys.push(start - shift, start - shift + collapsed);
    shift += end - start - collapsed;
  });
  xs.push(1);
  ys.push(1 - shift);
  const positions = ys.map(y => y / total);

  return {
    gaps: gapFractions,
    toDisplay: fraction => interpolate(xs, positions, fraction),
    fromDisplay: position => interpolate(positions, xs, position),
  };
}

export function createTimelineScaleForTrace(trace: {
  spans: ReadonlyArray<ITimeRange>;
  startTime: number;
  endTime: number;
}): ITimelineScale | null {
  return createTimelineScale(trace.startTime, trace.endTime, findCollapsibleGaps(trace.spans));
}

/** Where a collapsed gap is drawn, as fractions of the visible timeline width. */
export interface ICollapsedGapLayout {
  left: number;
  width: number;
  duration: number;
}

/** Lays out the collapsed gaps that are visible in the zoomed view range. */
export function getCollapsedGapLayout(
  scale: ITimelineScale | null | undefined,
  viewStart: number,
  viewEnd: number
): ICollapsedGapLayout[] {
  if (!scale) return [];
  const displayStart = scale.toDisplay(viewStart);
  const displayWindow = scale.toDisplay(viewEnd) - displayStart;
  const layout: ICollapsedGapLayout[] = [];
  scale.gaps.forEach(gap => {
    const left = Math.max((scale.toDisplay(gap.start) - displayStart) / displayWindow, 0);
    const right = Math.min((scale.toDisplay(gap.end) - displayStart) / displayWindow, 1);
    if (right > left) {
      layout.push({ left, width: right - left, duration: gap.duration });
    }
  });
  return layout;
}
