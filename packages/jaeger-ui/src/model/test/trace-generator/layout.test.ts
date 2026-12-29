// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import { layOutSpans } from './layout.ts';

const TRACE_START_TIME = 1000000;

const timesOf = (spans: Parameters<typeof layOutSpans>[0]) =>
  layOutSpans(spans, TRACE_START_TIME).map(span => ({
    name: span.name,
    start: span.startTime! - TRACE_START_TIME,
    duration: span.duration,
  }));

describe('layOutSpans', () => {
  it('runs the children one after another with equal gaps before, between and after them', () => {
    expect(
      timesOf([
        { spanID: 'parent', name: 'parent', duration: 100 },
        { spanID: 'first', name: 'first', parentSpanID: 'parent', duration: 20 },
        { spanID: 'second', name: 'second', parentSpanID: 'parent', duration: 30 },
        { spanID: 'grandchild', name: 'grandchild', parentSpanID: 'second', duration: 10 },
      ])
    ).toEqual([
      { name: 'parent', start: 0, duration: 100 },
      { name: 'first', start: 16, duration: 20 },
      { name: 'second', start: 52, duration: 30 },
      { name: 'grandchild', start: 62, duration: 10 },
    ]);
  });

  it('makes a span without a duration 1.1 times as long as its children together', () => {
    expect(
      timesOf([
        { spanID: 'parent', name: 'parent' },
        { spanID: 'first', name: 'first', parentSpanID: 'parent', duration: 100 },
        { spanID: 'second', name: 'second', parentSpanID: 'parent' },
        { spanID: 'grandchild', name: 'grandchild', parentSpanID: 'second', duration: 200 },
      ])
    ).toEqual([
      { name: 'parent', start: 0, duration: 352 },
      { name: 'first', start: 10, duration: 100 },
      { name: 'second', start: 120, duration: 220 },
      { name: 'grandchild', start: 130, duration: 200 },
    ]);
  });

  it('keeps a span at its start offset and leaves it out of the spacing of its siblings', () => {
    expect(
      timesOf([
        { spanID: 'root', name: 'root', startOffset: 7, duration: 100 },
        { spanID: 'placed', name: 'placed', parentSpanID: 'root', duration: 40 },
        { spanID: 'offset', name: 'offset', parentSpanID: 'root', startOffset: 5, duration: 10 },
        { spanID: 'child', name: 'child', parentSpanID: 'offset', duration: 4 },
      ])
    ).toEqual([
      { name: 'root', start: 7, duration: 100 },
      { name: 'placed', start: 37, duration: 40 },
      { name: 'offset', start: 12, duration: 10 },
      { name: 'child', start: 15, duration: 4 },
    ]);
  });

  it('makes a span without a duration long enough for a child that has a start offset', () => {
    expect(
      timesOf([
        { spanID: 'parent', name: 'parent' },
        { spanID: 'offset', name: 'offset', parentSpanID: 'parent', startOffset: 50, duration: 25 },
      ])
    ).toEqual([
      { name: 'parent', start: 0, duration: 75 },
      { name: 'offset', start: 50, duration: 25 },
    ]);
  });

  it('removes the start offset from the span spec', () => {
    const [span] = layOutSpans([{ spanID: 'root', name: 'root', startOffset: 7, duration: 1 }], 0);
    expect(span).toEqual({ spanID: 'root', name: 'root', startTime: 7, duration: 1 });
  });

  it('fails when the children of a span take longer than its duration', () => {
    expect(() =>
      layOutSpans(
        [
          { spanID: 'parent', name: 'parent', duration: 10 },
          { spanID: 'child', name: 'child', parentSpanID: 'parent', duration: 11 },
        ],
        0
      )
    ).toThrow('the children of "parent" take 11us, longer than its 10us');
  });

  it('fails when a span names a parent that does not precede it', () => {
    expect(() =>
      layOutSpans(
        [
          { spanID: 'child', name: 'child', parentSpanID: 'parent', duration: 1 },
          { spanID: 'parent', name: 'parent', duration: 10 },
        ],
        0
      )
    ).toThrow('the parent of "child" is not a span that was added before it');
  });

  it('fails when a span names itself as its parent', () => {
    expect(() =>
      layOutSpans([{ spanID: 'loop', name: 'loop', parentSpanID: 'loop', duration: 1 }], 0)
    ).toThrow('the parent of "loop" is not a span that was added before it');
  });

  it('fails when the duration that it computes for a span is not a safe integer', () => {
    expect(() =>
      layOutSpans(
        [
          { spanID: 'parent', name: 'parent' },
          { spanID: 'child', name: 'child', parentSpanID: 'parent', duration: Number.MAX_SAFE_INTEGER },
        ],
        0
      )
    ).toThrow(/^the duration of "parent" is \d+us, which is not a safe integer$/);
  });

  it('lays out a chain of 80,000 spans', () => {
    const spanCount = 80000;
    const chain = Array.from({ length: spanCount }, (_, index) => ({
      spanID: String(index),
      name: 'span',
      parentSpanID: index === 0 ? undefined : String(index - 1),
      duration: spanCount - index,
    }));
    const spans = layOutSpans(chain, 0);
    expect(spans[spanCount - 1]).toMatchObject({ startTime: 0, duration: 1 });
  });
});
