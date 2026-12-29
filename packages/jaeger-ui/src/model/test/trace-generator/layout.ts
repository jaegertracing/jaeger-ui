// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import type { ISpanSpec } from '../trace-contract-spec';
import type { ISpanInput } from './builder.ts';

/** A span without a duration lasts this many times as long as its children together. */
const ENCLOSING_SPAN_DURATION_FACTOR = 1.1;

/**
 * Gives every span a start time and a duration, so that the timeline shows a waterfall. A span
 * with a `startOffset` stays at that offset, and the layout does not check that it ends inside
 * its parent. The other children of a span run one after another inside it, in the order in
 * which they were added, and the time that the parent does not spend in them is split evenly
 * into the gaps before, between and after them. The layout fails when they take longer than the
 * duration of the parent. A span without a duration gets `ENCLOSING_SPAN_DURATION_FACTOR` times
 * the total duration of its children that have no `startOffset`, or longer when a child with a
 * `startOffset` ends later.
 *
 * `spans` has every parent before its children. The layout uses no recursion, because a trace
 * can be a chain of 80,000 spans.
 */
export function layOutSpans(
  spans: readonly (ISpanInput & Pick<ISpanSpec, 'spanID'>)[],
  traceStartTime: number
): ISpanSpec[] {
  const indexBySpanID = new Map<string, number>();
  const parentIndexes = spans.map((span, index) => {
    const parentIndex = span.parentSpanID === undefined ? -1 : indexBySpanID.get(span.parentSpanID);
    indexBySpanID.set(span.spanID, index);
    if (parentIndex === undefined) {
      throw new Error(`the parent of "${span.name}" is not a span that was added before it`);
    }
    return parentIndex;
  });

  const durations = spans.map(() => 0);
  // For each span, the total duration and the number of its children that the layout places,
  // and the latest end among its children that have a start offset.
  const placedChildrenDurations = spans.map(() => 0);
  const placedChildrenCounts = spans.map(() => 0);
  const offsetChildrenEnds = spans.map(() => 0);
  for (let index = spans.length - 1; index >= 0; index--) {
    const span = spans[index];
    const placedChildrenDuration = placedChildrenDurations[index];
    const duration =
      span.duration ??
      Math.max(
        Math.round(placedChildrenDuration * ENCLOSING_SPAN_DURATION_FACTOR),
        offsetChildrenEnds[index]
      );
    if (!Number.isSafeInteger(duration)) {
      throw new Error(`the duration of "${span.name}" is ${duration}us, which is not a safe integer`);
    }
    if (placedChildrenDuration > duration) {
      throw new Error(
        `the children of "${span.name}" take ${placedChildrenDuration}us, longer than its ${duration}us`
      );
    }
    durations[index] = duration;
    const parentIndex = parentIndexes[index];
    if (parentIndex < 0) continue;
    if (span.startOffset === undefined) {
      placedChildrenDurations[parentIndex] += duration;
      placedChildrenCounts[parentIndex] += 1;
    } else {
      offsetChildrenEnds[parentIndex] = Math.max(
        offsetChildrenEnds[parentIndex],
        span.startOffset + duration
      );
    }
  }

  const startTimes = spans.map(() => 0);
  // For each span, the gap between its placed children and the start time of the next of them.
  const gaps = spans.map(() => 0);
  const nextChildStartTimes = spans.map(() => 0);
  return spans.map(({ startOffset, ...span }, index) => {
    const parentIndex = parentIndexes[index];
    let startTime: number;
    if (parentIndex < 0) {
      startTime = traceStartTime + (startOffset ?? 0);
    } else if (startOffset !== undefined) {
      startTime = startTimes[parentIndex] + startOffset;
    } else {
      startTime = nextChildStartTimes[parentIndex];
      nextChildStartTimes[parentIndex] += durations[index] + gaps[parentIndex];
    }
    startTimes[index] = startTime;
    gaps[index] = Math.floor(
      (durations[index] - placedChildrenDurations[index]) / (placedChildrenCounts[index] + 1)
    );
    nextChildStartTimes[index] = startTime + gaps[index];
    return { ...span, startTime, duration: durations[index] };
  });
}
