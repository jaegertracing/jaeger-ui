// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';

import { makeCriticalPathContext } from './criticalPath';
import { IOtelSpan, IOtelTrace } from '../../../types/otel';
import { CriticalPathSection } from '../../../types/critical_path';

// root > mid > leaf, where mid is the span the filter hides.
function makeTrace(): { trace: IOtelTrace; root: IOtelSpan; mid: IOtelSpan; leaf: IOtelSpan } {
  const root = {
    spanID: 'root',
    depth: 0,
    hasChildren: true,
    childSpans: [] as IOtelSpan[],
  } as unknown as IOtelSpan;
  const mid = {
    spanID: 'mid',
    depth: 1,
    hasChildren: true,
    childSpans: [] as IOtelSpan[],
    parentSpan: root,
  } as unknown as IOtelSpan;
  const leaf = {
    spanID: 'leaf',
    depth: 2,
    hasChildren: false,
    childSpans: [] as IOtelSpan[],
    parentSpan: mid,
  } as unknown as IOtelSpan;
  (root as unknown as { childSpans: IOtelSpan[] }).childSpans = [mid];
  (mid as unknown as { childSpans: IOtelSpan[] }).childSpans = [leaf];
  const spans = [root, mid, leaf];
  const trace = { spans, spanMap: new Map(spans.map(s => [s.spanID, s])) } as unknown as IOtelTrace;
  return { trace, root, mid, leaf };
}

const section = (spanID: string, sectionStart: number, sectionEnd: number) =>
  ({ spanID, sectionStart, sectionEnd }) as unknown as CriticalPathSection;

describe('makeCriticalPathContext', () => {
  const { trace, root, mid, leaf } = makeTrace();
  const criticalPath = [section('root', 0, 10), section('mid', 10, 20), section('leaf', 20, 30)];
  const filteredOutIDs = new Set(['mid']);

  it('bubbles the whole filtered-out subtree onto the parent in remove mode', () => {
    const ctx = makeCriticalPathContext(trace, criticalPath, filteredOutIDs, 'remove');
    expect(ctx.sectionsFor(root, false, true).map(s => s.spanID)).toEqual(['root', 'mid', 'leaf']);
  });

  it('bubbles only the filtered-out spans onto the nearest visible ancestor in lift mode', () => {
    const ctx = makeCriticalPathContext(trace, criticalPath, filteredOutIDs, 'lift');
    expect(ctx.sectionsFor(root, false, true).map(s => s.spanID)).toEqual(['root', 'mid']);
    expect(ctx.sectionsFor(leaf, false, false).map(s => s.spanID)).toEqual(['leaf']);
  });

  it('leaves a span without filtered-out children with its own sections', () => {
    const ctx = makeCriticalPathContext(trace, criticalPath, filteredOutIDs, 'lift');
    expect(ctx.sectionsFor(mid, false, false).map(s => s.spanID)).toEqual(['mid']);
  });

  it('bubbles a filtered-out chain onto its nearest visible ancestor in lift mode', () => {
    const ctx = makeCriticalPathContext(trace, criticalPath, new Set(['mid', 'leaf']), 'lift');
    expect(ctx.sectionsFor(root, false, true).map(s => s.spanID)).toEqual(['root', 'mid', 'leaf']);
  });

  it('drops the sections of a filtered-out root, which has no visible ancestor to carry them', () => {
    const ctx = makeCriticalPathContext(trace, criticalPath, new Set(['root']), 'lift');
    expect(ctx.sectionsFor(mid, false, false).map(s => s.spanID)).toEqual(['mid']);
    expect(ctx.sectionsFor(leaf, false, false).map(s => s.spanID)).toEqual(['leaf']);
  });

  it('merges the whole subtree onto a collapsed row in lift mode', () => {
    const ctx = makeCriticalPathContext(trace, criticalPath, filteredOutIDs, 'lift');
    expect(
      ctx
        .sectionsFor(root, true, true)
        .map(s => s.spanID)
        .sort()
    ).toEqual(['leaf', 'mid', 'root']);
  });

  it('merges consecutive sections of a collapsed subtree and keeps the others in time order', () => {
    // As computed, the critical path runs from the end of the trace to its start.
    const path = [
      section('root', 90, 100),
      section('leaf', 70, 90),
      section('other', 60, 70),
      section('mid', 40, 60),
      section('root', 0, 40),
    ];
    const ctx = makeCriticalPathContext(trace, path, new Set());
    expect(ctx.sectionsFor(root, true, false)).toEqual([section('mid', 0, 60), section('root', 70, 100)]);
    expect(path[0]).toEqual(section('root', 90, 100));
  });

  it('collects the sections of filtered-out siblings and their children in tree order', () => {
    const makeSpan = (spanID: string, childSpans: IOtelSpan[] = []) =>
      ({ spanID, childSpans, hasChildren: childSpans.length > 0 }) as unknown as IOtelSpan;
    const a = makeSpan('a', [makeSpan('a1'), makeSpan('a2')]);
    const b = makeSpan('b', [makeSpan('b1')]);
    const hidden = makeSpan('hidden', [a, b]);
    const parent = makeSpan('parent', [hidden]);
    const spans = [parent, hidden, a, ...a.childSpans, b, ...b.childSpans];
    const path = ['b1', 'b', 'a2', 'a1', 'a', 'hidden'].map((id, i) => section(id, i * 10, i * 10 + 5));
    const ctx = makeCriticalPathContext(
      { spans } as unknown as IOtelTrace,
      path,
      new Set(['hidden']),
      'remove'
    );
    expect(ctx.sectionsFor(parent, false, true).map(s => s.spanID)).toEqual([
      'hidden',
      'a',
      'a1',
      'a2',
      'b',
      'b1',
    ]);
  });

  describe('with a chain of spans that is deeper than the call stack', () => {
    // The recursion that the walks replaced overflowed the stack at this depth in both of them.
    const DEPTH = 50000;
    const spans: IOtelSpan[] = [];
    for (let depth = 0; depth < DEPTH; depth++) {
      const span = {
        spanID: `span-${depth}`,
        depth,
        hasChildren: depth < DEPTH - 1,
        childSpans: [],
      } as unknown as IOtelSpan;
      if (depth > 0) (spans[depth - 1].childSpans as IOtelSpan[]).push(span);
      spans.push(span);
    }
    const chain = { spans, spanMap: new Map(spans.map(s => [s.spanID, s])) } as unknown as IOtelTrace;
    // Gaps between the sections keep them from being merged.
    const path = spans.map((s, i) => section(s.spanID, (DEPTH - i) * 10, (DEPTH - i) * 10 + 5));

    it('collects the sections of every span under a collapsed row', () => {
      const ctx = makeCriticalPathContext(chain, path, new Set());
      expect(ctx.sectionsFor(spans[0], true, false)).toHaveLength(DEPTH);
    });

    it('collects the sections of every filtered-out span', () => {
      const ctx = makeCriticalPathContext(chain, path, new Set([spans[1].spanID]), 'remove');
      expect(ctx.sectionsFor(spans[0], false, true)).toHaveLength(DEPTH);
    });
  });
});
