// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import {
  createTimelineScale,
  createTimelineScaleForTrace,
  findCollapsibleGaps,
  getCollapsedGapLayout,
} from './collapsedGaps';

const span = (startTime: number, endTime: number) => ({ startTime, endTime });

// Two bursts of work, 20µs and 10µs long, separated by 980µs in which nothing runs.
const SPARSE_SPANS = [span(0, 10), span(1000, 1010), span(5, 20)];
const SPARSE_TRACE = { spans: SPARSE_SPANS, startTime: 0, endTime: 1010 };

describe('findCollapsibleGaps', () => {
  it('finds a gap that is longer than the time covered by all spans', () => {
    expect(findCollapsibleGaps(SPARSE_SPANS)).toEqual([{ start: 20, end: 1000 }]);
  });

  it('merges overlapping and nested spans before it looks for gaps', () => {
    const spans = [span(0, 100), span(10, 20), span(50, 120), span(1000, 1010)];
    expect(findCollapsibleGaps(spans)).toEqual([{ start: 120, end: 1000 }]);
  });

  it('keeps gaps that are not longer than the covered time', () => {
    // Covered time is 20µs and the gap is 20µs.
    expect(findCollapsibleGaps([span(0, 10), span(30, 40)])).toEqual([]);
  });

  it('finds nothing in a trace with fewer than two spans or no covered time', () => {
    expect(findCollapsibleGaps([span(0, 10)])).toEqual([]);
    expect(findCollapsibleGaps([span(0, 0), span(100, 100)])).toEqual([]);
  });
});

describe('createTimelineScale', () => {
  it('returns null when there is nothing to collapse, so the timeline stays linear', () => {
    expect(createTimelineScale(0, 100, [])).toBeNull();
    expect(
      createTimelineScaleForTrace({ spans: [span(0, 10), span(5, 100)], startTime: 0, endTime: 100 })
    ).toBeNull();
  });

  it('draws the gap at 2% of the width and shares the rest by covered time', () => {
    const scale = createTimelineScaleForTrace(SPARSE_TRACE)!;
    const gapStart = scale.toDisplay(20 / 1010);
    const gapEnd = scale.toDisplay(1000 / 1010);
    expect(scale.toDisplay(0)).toBeCloseTo(0);
    expect(scale.toDisplay(1)).toBeCloseTo(1);
    expect(gapEnd - gapStart).toBeCloseTo(0.02);
    // 20 of the 30 covered microseconds come before the gap.
    expect(gapStart).toBeCloseTo((0.98 * 20) / 30);
    expect(scale.gaps).toEqual([{ start: 20 / 1010, end: 1000 / 1010, duration: 980 }]);
  });

  it('maps back from the timeline width to the trace duration', () => {
    const scale = createTimelineScaleForTrace(SPARSE_TRACE)!;
    [0, 0.005, 0.0198, 0.5, 0.99, 0.995, 1].forEach(fraction => {
      expect(scale.fromDisplay(scale.toDisplay(fraction))).toBeCloseTo(fraction, 10);
    });
  });

  it('continues the edge segments outside the trace', () => {
    const scale = createTimelineScaleForTrace(SPARSE_TRACE)!;
    const slope = scale.toDisplay(0.01) / 0.01;
    expect(scale.toDisplay(-0.01)).toBeCloseTo(-0.01 * slope);
    expect(scale.toDisplay(1.01)).toBeGreaterThan(1);
  });

  it('keeps the collapsed gaps within half of the width when there are many', () => {
    const spans = Array.from({ length: 40 }, (_, i) => span(i * 1000, i * 1000 + 1));
    const scale = createTimelineScaleForTrace({ spans, startTime: 0, endTime: 39001 })!;
    expect(scale.gaps).toHaveLength(39);
    const collapsed = scale.gaps.reduce(
      (sum, gap) => sum + scale.toDisplay(gap.end) - scale.toDisplay(gap.start),
      0
    );
    expect(collapsed).toBeCloseTo(0.5);
  });
});

describe('getCollapsedGapLayout', () => {
  it('returns no gaps without a scale', () => {
    expect(getCollapsedGapLayout(null, 0, 1)).toEqual([]);
  });

  it('lays out the gap in the full view', () => {
    const scale = createTimelineScaleForTrace(SPARSE_TRACE)!;
    const [gap] = getCollapsedGapLayout(scale, 0, 1);
    expect(gap.left).toBeCloseTo(scale.toDisplay(20 / 1010));
    expect(gap.width).toBeCloseTo(0.02);
    expect(gap.duration).toBe(980);
  });

  it('clips the gap to a zoomed view and drops gaps outside it', () => {
    const scale = createTimelineScaleForTrace(SPARSE_TRACE)!;
    const [gap] = getCollapsedGapLayout(scale, 0.5, 1);
    expect(gap.left).toBe(0);
    expect(gap.width).toBeGreaterThan(0);
    expect(getCollapsedGapLayout(scale, 0, 0.01)).toEqual([]);
  });
});
