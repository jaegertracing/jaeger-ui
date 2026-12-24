// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { formatDurationTickLabel } from '../../../utils/date';
import { Microseconds } from '../../../types/units';

// The share of the timeline width that one collapsed gap takes.
const COLLAPSED_GAP_WIDTH = 0.02;
// Collapsed gaps together never take more than this share of the timeline width.
const MAX_TOTAL_COLLAPSED_WIDTH = 0.5;
// A gap drawn narrower than this share of the visible width gets no marker, so a trace with
// thousands of gaps still draws at most 500 markers in each row. Zooming in widens the gaps.
const MIN_MARKER_WIDTH = 0.002;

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
  // Outside the gaps the scale is linear with this one slope: the trace fraction that one unit of
  // the timeline width covers.
  spanFractionPerWidth: number;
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

  // A gap that is not longer than the width it would be drawn at would widen when collapsed and
  // squeeze the spans, so it stays linear. Leaving gaps out changes the width of the others, so
  // the search repeats until every gap left gets narrower. The gaps left are always the longest
  // ones, so the search only needs their count: it walks the lengths, sorted once from the
  // longest, with the sum of the longest `count` of them, rather than scanning every gap per pass.
  const lengths = gaps.map(gap => gap.end - gap.start).sort((a, b) => b - a);
  const sums = [0];
  lengths.forEach((length, i) => sums.push(sums[i] + length));
  // The width, in trace fractions, of the timeline once the longest `count` gaps are collapsed;
  // each gap takes `gapWidth` of it.
  const widths = (count: number, hidden: number) => {
    const gapWidth = Math.min(COLLAPSED_GAP_WIDTH, MAX_TOTAL_COLLAPSED_WIDTH / count);
    const total = (1 - hidden / duration) / (1 - count * gapWidth);
    return { total, collapsed: gapWidth * total };
  };
  let count = gaps.length;
  for (;;) {
    const minLength = widths(count, sums[count]).collapsed * duration;
    // The number of gaps among the longest `count` that are longer than `minLength`.
    let lo = 0;
    let hi = count;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (lengths[mid] > minLength) lo = mid + 1;
      else hi = mid;
    }
    if (lo === count) break;
    if (!lo) return null;
    count = lo;
  }
  // Every gap as long as the shortest one left is among the longest `count`, so this keeps them
  // in timeline order.
  const shortest = lengths[count - 1];
  const kept = count === gaps.length ? gaps : gaps.filter(gap => gap.end - gap.start >= shortest);
  const { total, collapsed } = widths(
    count,
    kept.reduce((sum, gap) => sum + (gap.end - gap.start), 0)
  );

  const xs = [0];
  const ys = [0];
  const gapFractions: ITimelineScale['gaps'][number][] = [];
  let shift = 0;
  kept.forEach(gap => {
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
    spanFractionPerWidth: total,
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

// The index of the first gap that ends after `fraction`, or the number of gaps when none does.
// The gaps are sorted and never overlap, so their ends are sorted too.
function firstGapEndingAfter(gaps: ITimelineScale['gaps'], fraction: number): number {
  let lo = 0;
  let hi = gaps.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (gaps[mid].end > fraction) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

// Calls `visit` with where each gap that overlaps the view is drawn, as fractions of the view
// width, and with the duration of the part of it that the view shows.
function visitVisibleGaps(
  scale: ITimelineScale | null | undefined,
  viewStart: number,
  viewEnd: number,
  visit: (left: number, width: number, duration: number) => void
) {
  if (!scale) return;
  const displayStart = scale.toDisplay(viewStart);
  const displayWindow = scale.toDisplay(viewEnd) - displayStart;
  // A click without a drag can leave a view with no width, which has no room for a marker.
  if (!(displayWindow > 0)) return;
  // Only the gaps that overlap the view are visited, so a narrow zoom does not scan them all.
  for (let i = firstGapEndingAfter(scale.gaps, viewStart); i < scale.gaps.length; i++) {
    const gap = scale.gaps[i];
    if (gap.start >= viewEnd) break;
    const gapLeft = (scale.toDisplay(gap.start) - displayStart) / displayWindow;
    const gapRight = (scale.toDisplay(gap.end) - displayStart) / displayWindow;
    const left = Math.max(gapLeft, 0);
    const right = Math.min(gapRight, 1);
    if (right > left) {
      // A gap is drawn at an even rate, so a view that shows part of it reports only that part.
      visit(left, right - left, gap.duration * ((right - left) / (gapRight - gapLeft)));
    }
  }
}

/**
 * Lays out the collapsed gaps that are visible in the zoomed view range. Each marker covers only
 * its own gap, never the spans between gaps, and gaps too narrow to see get no marker.
 */
export function getCollapsedGapLayout(
  scale: ITimelineScale | null | undefined,
  viewStart: number,
  viewEnd: number
): ICollapsedGapLayout[] {
  const layout: ICollapsedGapLayout[] = [];
  visitVisibleGaps(scale, viewStart, viewEnd, (left, width, duration) => {
    if (width >= MIN_MARKER_WIDTH) layout.push({ left, width, duration });
  });
  return layout;
}

/** The collapsed gaps in a view that are too narrow to get a marker. */
export interface IHiddenGaps {
  count: number;
  // The time that they skip, in microseconds.
  duration: number;
}

/**
 * Counts the collapsed gaps in the view that get no marker because they are drawn too narrow, so
 * that the header can say the timeline is still collapsed there.
 */
export function getHiddenCollapsedGaps(
  scale: ITimelineScale | null | undefined,
  viewStart: number,
  viewEnd: number
): IHiddenGaps {
  const hidden = { count: 0, duration: 0 };
  visitVisibleGaps(scale, viewStart, viewEnd, (left, width, duration) => {
    if (width < MIN_MARKER_WIDTH) {
      hidden.count++;
      hidden.duration += duration;
    }
  });
  return hidden;
}

// A mask that shows nothing, for a view with no gap to draw.
const EMPTY_GAP_MASK = 'linear-gradient(transparent, transparent)';

const percent = (fraction: number) => `${+(fraction * 100).toFixed(4)}%`;

/**
 * Builds a CSS mask image that is opaque over the laid-out gaps and transparent elsewhere. Every
 * row draws its gaps as one element with this mask, rather than one element per gap.
 */
export function getCollapsedGapMask(layout: ReadonlyArray<ICollapsedGapLayout>): string {
  if (!layout.length) return EMPTY_GAP_MASK;
  const stops = layout.map(({ left, width }) => {
    const l = percent(left);
    const r = percent(left + width);
    return `transparent ${l}, #000 ${l}, #000 ${r}, transparent ${r}`;
  });
  return `linear-gradient(to right, ${stops.join(', ')})`;
}

/**
 * Labels evenly spaced ticks on the collapsed timeline. A tick before the first collapsed gap is
 * labelled with its offset from the trace start, as on the linear timeline. A tick after a gap is
 * labelled with its offset from the end of that gap, e.g. "+20.8ms", because the time since the
 * trace start, e.g. "2h45m0.015s", is mostly the skipped time. A tick inside a gap has no label;
 * the gap's own label says what it skipped. A tick on the end of a gap is labelled "+0".
 *
 * @param duration - The trace duration, in microseconds.
 * @returns One label per tick, or null when there is no scale and the ticks are linear.
 */
export function getCollapsedTickLabels(
  scale: ITimelineScale | null | undefined,
  viewStart: number,
  viewEnd: number,
  duration: number,
  numTicks: number
): string[] | null {
  if (!scale || numTicks < 2) return null;
  const displayStart = scale.toDisplay(viewStart);
  const displayWindow = scale.toDisplay(viewEnd) - displayStart;
  const ticks = Array.from({ length: numTicks }, (_, i) => {
    const fraction = scale.fromDisplay(displayStart + (i / (numTicks - 1)) * displayWindow);
    // The first gap that ends after the tick may contain it; the gap before that one is the last
    // that ends at or before the tick, which is the one the tick follows.
    const next = firstGapEndingAfter(scale.gaps, fraction);
    const inGap = next < scale.gaps.length && scale.gaps[next].start < fraction;
    const afterGap = next > 0;
    const segmentStart = afterGap ? scale.gaps[next - 1].end : 0;
    return { inGap, afterGap, offset: (fraction - segmentStart) * duration };
  });

  // Outside the gaps neighboring ticks are always this far apart in time, even when they fall in
  // different segments, so every label is rounded to the resolution that this spacing needs.
  const tickDistance = (displayWindow / (numTicks - 1)) * scale.spanFractionPerWidth * duration;

  return ticks.map(({ inGap, afterGap, offset }) => {
    if (inGap) return '';
    const label = formatDurationTickLabel(Math.max(offset, 0) as Microseconds, tickDistance);
    if (!afterGap) return label;
    // A tick on the end of a gap reads "+0" rather than "+0μs".
    return /^0\D*$/.test(label) ? '+0' : `+${label}`;
  });
}
