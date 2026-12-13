// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import { IOtelSpan, SpanKind, StatusCode } from '../../../types/otel';

export type ViewedBoundsFunctionType = (start: number, end: number) => { start: number; end: number };
/**
 * Given a range (`min`, `max`) and factoring in a zoom (`viewStart`, `viewEnd`)
 * a function is created that will find the position of a sub-range (`start`, `end`).
 * The calling the generated method will return the result as a `{ start, end }`
 * object with values ranging in [0, 1].
 *
 * @param  {number} min       The start of the outer range.
 * @param  {number} max       The end of the outer range.
 * @param  {number} viewStart The start of the zoom, on a range of [0, 1],
 *                            relative to the `min`, `max`.
 * @param  {number} viewEnd   The end of the zoom, on a range of [0, 1],
 *                            relative to the `min`, `max`.
 * @returns {(number, number) => Object} Created view bounds function
 */
export function createViewedBoundsFunc(viewRange: {
  min: number;
  max: number;
  viewStart: number;
  viewEnd: number;
}) {
  const { min, max, viewStart, viewEnd } = viewRange;
  const duration = max - min;
  const viewMin = min + viewStart * duration;
  const viewMax = max - (1 - viewEnd) * duration;
  const viewWindow = viewMax - viewMin;

  /**
   * View bounds function
   * @param  {number} start     The start of the sub-range.
   * @param  {number} end       The end of the sub-range.
   * @return {Object}           The resultant range.
   */
  return (start: number, end: number) => ({
    start: (start - viewMin) / viewWindow,
    end: (end - viewMin) / viewWindow,
  });
}

/**
 * Returns `true` if the span has an error status.
 *
 * @param  {IOtelSpan} span  The OTEL span to check.
 * @return {boolean}         True if the span has an error status.
 */
export function isErrorSpan(span: IOtelSpan): boolean {
  return span.status.code === StatusCode.ERROR;
}

/**
 * Returns the descendants of the `parentSpanIndex` span that have an error status, in the
 * order of `spans`, so the first one is the first that the timeline shows once expanded.
 *
 * @param      {IOtelSpan[]}  spans            The OTEL spans for a trace - should be
 *                                             sorted with children following parents.
 * @param      {number}       parentSpanIndex  The index of the parent span - only
 *                                             subsequent spans with depth less than
 *                                             the parent span will be checked.
 * @param      {Set<string>}  [skipIDs]        Descendants to leave out, such as the spans the
 *                                             filter hides in lift mode, whose errors the
 *                                             row reports as hidden errors.
 * @return     {IOtelSpan[]}  The descendants with an error status.
 */
export function getErredDescendants(
  spans: ReadonlyArray<IOtelSpan>,
  parentSpanIndex: number,
  skipIDs?: ReadonlySet<string>
): IOtelSpan[] {
  const { depth } = spans[parentSpanIndex];
  const erred: IOtelSpan[] = [];
  for (let i = parentSpanIndex + 1; i < spans.length && spans[i].depth > depth; i++) {
    if (isErrorSpan(spans[i]) && !skipIDs?.has(spans[i].spanID)) {
      erred.push(spans[i]);
    }
  }
  return erred;
}

/**
 * Returns the span nearest to `span`, itself included, that the filter leaves a row for. In lift
 * mode that is the nearest ancestor-or-self not filtered out; in remove mode, where a filtered-out
 * span hides its subtree too, it is the parent of the outermost filtered-out ancestor-or-self. The
 * row of a filtered-out span's nearest visible ancestor reports it in its hidden-errors badge.
 */
export function getNearestSpanWithRow(
  span: IOtelSpan,
  filteredOutIDs: ReadonlySet<string>,
  withSubtrees: boolean
): IOtelSpan {
  let target: IOtelSpan | undefined = span;
  if (withSubtrees) {
    for (let s: IOtelSpan | undefined = span; s; s = s.parentSpan) {
      if (filteredOutIDs.has(s.spanID)) target = s.parentSpan;
    }
  } else {
    while (target && filteredOutIDs.has(target.spanID)) target = target.parentSpan;
  }
  // A filtered-out root has no row; the caller's collapsed row is always an ancestor, so this
  // fallback is not reached from it.
  return target ?? span;
}

/**
 * Returns the first direct child span that is a SERVER span when `span` is a CLIENT span.
 * Returns `false` if `span` is not a CLIENT span or has no children, and `null` if none of its
 * direct children is a SERVER span.
 */
export function findServerChildSpan(span: IOtelSpan): IOtelSpan | null | false {
  if (span.kind !== SpanKind.CLIENT || span.childSpans.length === 0) {
    return false;
  }
  return span.childSpans.find(child => child.kind === SpanKind.SERVER) ?? null;
}

export const isKindClient = (span: IOtelSpan): boolean => span.kind === SpanKind.CLIENT;

export const isKindProducer = (span: IOtelSpan): boolean => span.kind === SpanKind.PRODUCER;

export { formatDuration, formatDurationCompact } from '../../../utils/date';
