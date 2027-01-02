// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import {
  createTimelineScale,
  createTimelineScaleForTrace,
  findCollapsibleGaps,
  getCollapsedGapLayout,
  getCollapsedGapMask,
  getCollapsedTickLabels,
  getHiddenCollapsedGaps,
  getVisibleCollapsedGaps,
  type ITimelineScale,
} from './collapsedGaps';

const span = (startTime: number, endTime: number) => ({ startTime, endTime });

// Two bursts of work, 20µs and 10µs long, separated by 980µs in which nothing runs.
const SPARSE_SPANS = [span(0, 10), span(1000, 1010), span(5, 20)];
const SPARSE_TRACE = { spans: SPARSE_SPANS, startTime: 0, endTime: 1010 };

const HOUR = 3_600_000_000;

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

describe('createTimelineScale with gaps that barely qualify', () => {
  const ms = 1000;
  // 100 one-millisecond spans; 25 of the 99 gaps between them last 101ms, the others 99ms. Only
  // the 101ms gaps are longer than the 100ms that all spans cover, but at 2% of the width each
  // they would be drawn wider than they are.
  const spans: { startTime: number; endTime: number }[] = [];
  let time = 0;
  for (let i = 0; i < 100; i++) {
    spans.push(span(time, time + ms));
    time += ms + (i % 4 === 0 ? 101 : 99) * ms;
  }
  const end = spans[spans.length - 1].endTime;

  it('keeps the timeline linear when collapsing would widen every gap', () => {
    expect(findCollapsibleGaps(spans)).toHaveLength(25);
    expect(createTimelineScaleForTrace({ spans, startTime: 0, endTime: end })).toBeNull();
  });

  it('collapses only the gaps that get narrower', () => {
    // Moving the last 50 spans an hour later turns one 99ms gap into an hour, which is narrowed;
    // the 101ms gaps still stay linear.
    const withLongGap = spans.map((s, i) => (i < 50 ? s : span(s.startTime + HOUR, s.endTime + HOUR)));
    expect(findCollapsibleGaps(withLongGap)).toHaveLength(26);
    const scale = createTimelineScaleForTrace({ spans: withLongGap, startTime: 0, endTime: end + HOUR })!;
    expect(scale.gaps).toHaveLength(1);
    expect(scale.gaps[0].duration).toBe(HOUR + 99 * ms);
    const { start, end: gapEnd } = scale.gaps[0];
    expect(scale.toDisplay(gapEnd) - scale.toDisplay(start)).toBeLessThan(gapEnd - start);
  });
});

describe('createTimelineScale with gaps that drop out one by one', () => {
  // 6,001 one-microsecond spans. Every other gap is a little shorter than the 6,001µs that the
  // spans cover; the others are a little longer and grow by 2µs each. Each gap that stays linear
  // widens the rest of the timeline, which makes the next shortest gap too narrow to collapse.
  const n = 6_001;
  const spans: { startTime: number; endTime: number }[] = [];
  let time = 0;
  for (let i = 0; i < n; i++) {
    spans.push(span(time, time + 1));
    time += 1 + (i % 2 ? n - 1 : n + 1 + i * 2);
  }
  const end = spans[spans.length - 1].endTime;
  const gaps = findCollapsibleGaps(spans);

  it('reads each gap a few times, not once per gap that drops out', () => {
    expect(gaps).toHaveLength(3_000);
    // The same gaps, counting how often their bounds are read.
    const counter = { reads: 0 };
    const counted = gaps.map(({ start, end: gapEnd }) => ({
      get start() {
        counter.reads++;
        return start;
      },
      get end() {
        counter.reads++;
        return gapEnd;
      },
    }));
    expect(createTimelineScale(0, end, counted)).toBeNull();
    expect(counter.reads).toBeLessThan(10 * gaps.length);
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

  it('reports only the part of a gap that a zoomed view shows', () => {
    // 20ms, 15ms and 5ms spans an hour apart, zoomed to the middle third of the first gap as drawn.
    const ms = 1000;
    const spans = [span(0, 20 * ms), span(HOUR, HOUR + 15 * ms), span(2 * HOUR, 2 * HOUR + 5 * ms)];
    const trace = { spans, startTime: 0, endTime: 2 * HOUR + 5 * ms };
    const scale = createTimelineScaleForTrace(trace)!;
    const gap = scale.gaps[0];
    const gapStart = scale.toDisplay(gap.start);
    const gapWidth = scale.toDisplay(gap.end) - gapStart;
    const viewStart = scale.fromDisplay(gapStart + gapWidth / 3);
    const viewEnd = scale.fromDisplay(gapStart + (2 * gapWidth) / 3);
    const [marker] = getCollapsedGapLayout(scale, viewStart, viewEnd);
    expect(marker.left).toBe(0);
    expect(marker.width).toBe(1);
    expect(marker.duration).toBeCloseTo(gap.duration / 3, 0);
  });
});

describe('getCollapsedGapLayout with an empty view', () => {
  it('lays out no gaps when the view has no width', () => {
    const scale = createTimelineScaleForTrace({
      spans: [span(0, 20_000), span(70_000, 80_000)],
      startTime: 0,
      endTime: 80_000,
    })!;
    const gap = scale.gaps[0];
    // On the edge of the gap and inside it.
    expect(getCollapsedGapLayout(scale, gap.start, gap.start)).toEqual([]);
    expect(getCollapsedGapLayout(scale, 0.5, 0.5)).toEqual([]);
  });
});

describe('getCollapsedGapLayout with many gaps', () => {
  it('draws each marker over its own idle gap only, never over the spans between gaps', () => {
    // 101 one-millisecond spans a second apart: 100 gaps qualify.
    const spans = Array.from({ length: 101 }, (_, i) => span(i * 1e6, i * 1e6 + 1000));
    const trace = { spans, startTime: 0, endTime: 100 * 1e6 + 1000 };
    const scale = createTimelineScaleForTrace(trace)!;
    expect(scale.gaps).toHaveLength(100);
    const layout = getCollapsedGapLayout(scale, 0, 1);
    expect(layout).toHaveLength(100);
    layout.forEach((marker, i) => {
      const gap = scale.gaps[i];
      expect(marker.left).toBeCloseTo(scale.toDisplay(gap.start));
      expect(marker.left + marker.width).toBeCloseTo(scale.toDisplay(gap.end));
      expect(marker.duration).toBeCloseTo(gap.duration);
    });
    const covered = layout.reduce((sum, marker) => sum + marker.width, 0);
    expect(covered).toBeCloseTo(0.5);
  });

  it('skips markers too thin to see, which bounds the markers in a row', () => {
    // 10,000 one-microsecond spans a second apart: 9,999 gaps qualify.
    const spans = Array.from({ length: 10_000 }, (_, i) => span(i * 1e6, i * 1e6 + 1));
    const trace = { spans, startTime: 0, endTime: 9_999 * 1e6 + 1 };
    const scale = createTimelineScaleForTrace(trace)!;
    expect(scale.gaps).toHaveLength(9_999);
    expect(getCollapsedGapLayout(scale, 0, 1)).toEqual([]);
    // Zoomed in to a hundredth of the timeline, the gaps there are wide enough to draw.
    const viewStart = scale.fromDisplay(0.5);
    const viewEnd = scale.fromDisplay(0.51);
    const layout = getCollapsedGapLayout(scale, viewStart, viewEnd);
    expect(layout.length).toBeGreaterThan(0);
    expect(layout.length).toBeLessThanOrEqual(500);
    layout.forEach(marker => expect(marker.width).toBeGreaterThanOrEqual(0.002));
  });
});

describe('gap lookups in a narrow view', () => {
  // 10,000 one-microsecond spans a second apart, zoomed in to 0.5% of the timeline at its middle.
  const spans = Array.from({ length: 10_000 }, (_, i) => span(i * 1e6, i * 1e6 + 1));
  const scale = createTimelineScaleForTrace({ spans, startTime: 0, endTime: 9_999 * 1e6 + 1 })!;
  const viewStart = scale.fromDisplay(0.5);
  const viewEnd = scale.fromDisplay(0.505);

  // The same scale, counting how many of its gaps are read.
  function countingScale() {
    const counter = { reads: 0 };
    const gaps = new Proxy(scale.gaps, {
      get(target, key, receiver) {
        if (typeof key === 'string' && /^\d+$/.test(key)) counter.reads++;
        return Reflect.get(target, key, receiver);
      },
    });
    return { scale: { ...scale, gaps }, counter };
  }

  it('lays out only the gaps near the view', () => {
    const { scale: counted, counter } = countingScale();
    expect(getCollapsedGapLayout(counted, viewStart, viewEnd)).toEqual(
      getCollapsedGapLayout(scale, viewStart, viewEnd)
    );
    expect(scale.gaps).toHaveLength(9_999);
    expect(counter.reads).toBeLessThan(200);
  });

  it('labels the ticks without scanning every gap', () => {
    const { scale: counted, counter } = countingScale();
    const duration = 9_999 * 1e6 + 1;
    expect(getCollapsedTickLabels(counted, viewStart, viewEnd, duration, 5)).toEqual(
      getCollapsedTickLabels(scale, viewStart, viewEnd, duration, 5)
    );
    expect(counter.reads).toBeLessThan(200);
  });
});

describe('getHiddenCollapsedGaps', () => {
  it('counts nothing without a scale', () => {
    expect(getHiddenCollapsedGaps(null, 0, 1)).toEqual({ count: 0, duration: 0 });
  });

  it('counts the gaps that get no marker, so markers and hidden gaps add up to all gaps', () => {
    // 10,000 one-microsecond spans a second apart: every one of the 9,999 gaps is too narrow.
    const spans = Array.from({ length: 10_000 }, (_, i) => span(i * 1e6, i * 1e6 + 1));
    const scale = createTimelineScaleForTrace({ spans, startTime: 0, endTime: 9_999 * 1e6 + 1 })!;
    expect(getHiddenCollapsedGaps(scale, 0, 1)).toEqual({ count: 9_999, duration: 9_999 * (1e6 - 1) });
    const viewStart = scale.fromDisplay(0.5);
    const viewEnd = scale.fromDisplay(0.51);
    const shown = getCollapsedGapLayout(scale, viewStart, viewEnd).length;
    const { count } = getHiddenCollapsedGaps(scale, viewStart, viewEnd);
    expect(shown).toBeGreaterThan(0);
    const visible = scale.gaps.filter(gap => gap.end > viewStart && gap.start < viewEnd).length;
    expect(shown + count).toBe(visible);
  });
});

describe('getVisibleCollapsedGaps', () => {
  // The layout worked out gap by gap through the scale, to check the faster one against.
  function layOutEachGap(scale: ITimelineScale, viewStart: number, viewEnd: number) {
    const layout: { left: number; width: number; duration: number }[] = [];
    const hidden = { count: 0, duration: 0 };
    const displayStart = scale.toDisplay(viewStart);
    const displayWindow = scale.toDisplay(viewEnd) - displayStart;
    if (!(displayWindow > 0)) return { layout, hidden };
    scale.gaps.forEach(gap => {
      const gapLeft = (scale.toDisplay(gap.start) - displayStart) / displayWindow;
      const gapRight = (scale.toDisplay(gap.end) - displayStart) / displayWindow;
      const left = Math.max(gapLeft, 0);
      const right = Math.min(gapRight, 1);
      if (gap.end <= viewStart || gap.start >= viewEnd || !(right > left)) return;
      const duration = gap.duration * ((right - left) / (gapRight - gapLeft));
      if (right - left >= 0.002) layout.push({ left, width: right - left, duration });
      else {
        hidden.count++;
        hidden.duration += duration;
      }
    });
    return { layout, hidden };
  }

  it('finds the same gaps as laying out each gap, in every kind of view', () => {
    // 2,000 one-microsecond spans a second apart, so that the gaps are drawn only when zoomed in.
    const spans = Array.from({ length: 2_000 }, (_, i) => span(i * 1e6, i * 1e6 + 1));
    const scale = createTimelineScaleForTrace({ spans, startTime: 0, endTime: 1_999 * 1e6 + 1 })!;
    const views = [
      [0, 1],
      [0.3, 0.7],
      [scale.gaps[10].start, scale.gaps[20].end],
      [(scale.gaps[10].start + scale.gaps[10].end) / 2, scale.gaps[11].end],
      [scale.fromDisplay(0.5), scale.fromDisplay(0.501)],
      [scale.fromDisplay(0.5), scale.fromDisplay(0.6)],
      [scale.gaps[5].start + 1e-9, scale.gaps[5].end - 1e-9],
      [0.5, 0.5],
    ];
    views.forEach(([viewStart, viewEnd]) => {
      const { layout, hidden } = getVisibleCollapsedGaps(scale, viewStart, viewEnd);
      const expected = layOutEachGap(scale, viewStart, viewEnd);
      expect(layout).toHaveLength(expected.layout.length);
      layout.forEach((marker, i) => {
        expect(marker.left).toBeCloseTo(expected.layout[i].left, 9);
        expect(marker.width).toBeCloseTo(expected.layout[i].width, 9);
        expect(marker.duration).toBeCloseTo(expected.layout[i].duration, 3);
      });
      expect(hidden.count).toBe(expected.hidden.count);
      expect(hidden.duration).toBeCloseTo(expected.hidden.duration, 3);
    });
  });

  it('agrees with laying out each gap when the gaps are drawn right at the marker cutoff', () => {
    // 400 spans of up to 20µs, 10ms to 10s apart. Each view is as wide as makes a gap 0.002 of
    // it, give or take a little, so rounding decides whether each gap is just wide enough for a
    // marker.
    let seed = 5;
    const random = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
    const spans: { startTime: number; endTime: number }[] = [];
    let time = 0;
    for (let i = 0; i < 400; i++) {
      const duration = 1 + Math.floor(random() * 20);
      spans.push(span(time, time + duration));
      time += duration + Math.floor(1e4 + random() * 1e7);
    }
    const end = spans[spans.length - 1].endTime;
    const scale = createTimelineScaleForTrace({ spans, startTime: 0, endTime: end })!;
    const cutoffWindow = scale.gapDisplayWidth / 0.002;
    for (let i = 0; i < 300; i++) {
      const displayStart = random() * 0.5;
      const displayEnd = displayStart + cutoffWindow * (1 + (random() - 0.5) * 1e-13);
      const viewStart = scale.fromDisplay(displayStart);
      const viewEnd = scale.fromDisplay(displayEnd);
      const { layout, hidden } = getVisibleCollapsedGaps(scale, viewStart, viewEnd);
      const expected = layOutEachGap(scale, viewStart, viewEnd);
      expect(layout).toHaveLength(expected.layout.length);
      expect(hidden.count).toBe(expected.hidden.count);
    }
  });

  it('counts the gaps of a large trace without reading each of them', () => {
    // 80,000 one-microsecond spans a second apart: 79,999 gaps, all too narrow in the full view.
    const spans = Array.from({ length: 80_000 }, (_, i) => span(i * 1e6, i * 1e6 + 1));
    const scale = createTimelineScaleForTrace({ spans, startTime: 0, endTime: 79_999 * 1e6 + 1 })!;
    // The same scale, counting how many gaps, gap edges and scale lookups are read.
    const counter = { reads: 0 };
    const counting = <T extends object>(target: T): T =>
      new Proxy(target, {
        get(t, key, receiver) {
          if (typeof key === 'string' && /^\d+$/.test(key)) counter.reads++;
          return Reflect.get(t, key, receiver);
        },
      });
    const counted: ITimelineScale = { ...scale };
    (['gaps', 'gapDisplayStarts', 'gapDisplayEnds', 'gapDurationSums'] as const).forEach(key => {
      if (Array.isArray(scale[key])) Object.assign(counted, { [key]: counting(scale[key]) });
    });
    counted.toDisplay = fraction => {
      counter.reads++;
      return scale.toDisplay(fraction);
    };
    expect(getVisibleCollapsedGaps(counted, 0, 1)).toEqual({
      layout: [],
      hidden: { count: 79_999, duration: 79_999 * (1e6 - 1) },
    });
    expect(counter.reads).toBeLessThan(100);
  });

  it('gives the header and the span rows the same layout for the same view', () => {
    const scale = createTimelineScaleForTrace(SPARSE_TRACE)!;
    const header = getVisibleCollapsedGaps(scale, 0, 1);
    expect(getCollapsedGapLayout(scale, 0, 1)).toBe(header.layout);
    expect(getHiddenCollapsedGaps(scale, 0, 1)).toBe(header.hidden);
    expect(getVisibleCollapsedGaps(scale, 0, 0.5)).not.toBe(header);
  });
});

describe('getCollapsedGapMask', () => {
  it('masks out everything when no gap is drawn', () => {
    expect(getCollapsedGapMask([])).toBe('linear-gradient(transparent, transparent)');
  });

  it('shows only the gaps, with hard edges', () => {
    const mask = getCollapsedGapMask([
      { left: 0.1, width: 0.02, duration: 1 },
      { left: 1 / 3, width: 0.1, duration: 1 },
    ]);
    expect(mask).toBe(
      'linear-gradient(to right, transparent 10%, #000 10%, #000 12%, transparent 12%, ' +
        'transparent 33.3333%, #000 33.3333%, #000 43.3333%, transparent 43.3333%)'
    );
  });
});

describe('getCollapsedTickLabels', () => {
  // A 40ms request, a callback 2h later and an email 45m after that, as in the screenshots of the PR.
  const ms = 1000;
  const hour = 3600 * 1000 * ms;
  const trace = {
    spans: [span(0, 40 * ms), span(2 * hour, 2 * hour + 25 * ms), span(2.75 * hour, 2.75 * hour + 15 * ms)],
    startTime: 0,
    endTime: 2.75 * hour + 15 * ms,
  };
  const scale = createTimelineScaleForTrace(trace)!;
  const duration = trace.endTime;

  it('returns null without a scale, so the linear labels are used', () => {
    expect(getCollapsedTickLabels(null, 0, 1, duration, 5)).toBeNull();
  });

  it('labels ticks after a gap with their offset from the end of the gap', () => {
    const labels = getCollapsedTickLabels(scale, 0, 1, duration, 5)!;
    expect(labels).toHaveLength(5);
    expect(labels[0]).toBe('0μs');
    expect(labels.slice(2).every(label => label === '' || label.startsWith('+'))).toBe(true);
    // No label repeats the skipped hours.
    expect(labels.some(label => label.includes('h'))).toBe(false);
    expect(labels[4]).toBe('+15ms');
  });

  it('leaves a tick that falls inside a gap unlabelled', () => {
    // Zoomed so that the middle tick falls inside the first gap.
    const gap = scale.gaps[0];
    const mid = scale.fromDisplay((scale.toDisplay(gap.start) + scale.toDisplay(gap.end)) / 2);
    const viewStart = scale.fromDisplay(2 * scale.toDisplay(mid) - scale.toDisplay(1));
    const labels = getCollapsedTickLabels(scale, Math.max(viewStart, 0), 1, duration, 3)!;
    expect(labels[1]).toBe('');
  });

  it('labels a view that starts after a gap relative to that gap', () => {
    const viewStart = scale.gaps[0].end;
    const labels = getCollapsedTickLabels(scale, viewStart, scale.gaps[1].start, duration, 3)!;
    expect(labels[0]).toBe('+0');
    expect(labels[2]).toBe('+25ms');
  });

  it('rounds to the spacing of the ticks even when no two of them share a segment', () => {
    // Five 10ms spans an hour apart: every tick lands in its own segment.
    const spans = [0, 1, 2, 3, 4].map(i => ({ startTime: i * HOUR, endTime: i * HOUR + 10_000 }));
    const trace = { spans, startTime: 0, endTime: 4 * HOUR + 10_000 };
    const scale = createTimelineScaleForTrace(trace);
    expect(getCollapsedTickLabels(scale, 0, 1, trace.endTime, 5)).toEqual([
      '0μs',
      '+2.5ms',
      '+5ms',
      '+7.5ms',
      '+10ms',
    ]);
  });
});
