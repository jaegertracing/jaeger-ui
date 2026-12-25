// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import DenseTrace from './DenseTrace';
import denseTransforms from './denseTransforms';
import { TDenseSpan } from './types';
import { makeAttributes } from '../attributes';
import { AttributeValue, IOtelSpan, IOtelTrace, SpanKind, StatusCode } from '../../types/otel';
import { Microseconds } from '../../types/units';
import { makeOtelResource, makeOtelSpan } from '../../utils/test/makeOtelSpan';

function us(n: number): Microseconds {
  return n as Microseconds;
}

type AttrPair = [string, AttributeValue];

function makeSpan(
  id: string,
  parentID: string | null,
  attrs: AttrPair[] = [],
  overrides: Partial<IOtelSpan> & { serviceName?: string } = {}
): IOtelSpan {
  const { serviceName = 'svc', ...spanOverrides } = overrides;
  return makeOtelSpan({
    spanID: id,
    traceID: 'trace-1',
    name: `op-${id}`,
    kind: SpanKind.INTERNAL,
    startTime: us(0),
    duration: us(100),
    endTime: us(100),
    parentSpanID: parentID ?? undefined,
    status: { code: StatusCode.UNSET },
    resource: makeOtelResource(serviceName, {
      attributes: makeAttributes([{ key: 'service.name', value: serviceName }]),
    }),
    attributes: makeAttributes(attrs.map(([key, value]) => ({ key, value }))),
    ...spanOverrides,
  });
}

function makeTrace(spans: IOtelSpan[]): IOtelTrace {
  return {
    traceID: 'trace-1',
    spans,
    duration: us(100),
    startTime: us(0),
    endTime: us(100),
    traceName: 'svc: op-a',
    tracePageTitle: 'svc: op-a',
    traceEmoji: '',
    services: [{ name: 'svc', numberOfSpans: spans.length }],
    spanMap: new Map(spans.map(s => [s.spanID, s])),
    rootSpans: spans.filter(s => !s.parentSpanID),
    orphanSpanCount: 0,
    isGenAITrace: false,
    hasErrors: () => false,
  };
}

function denseSpanFrom(span: IOtelSpan, children: string[] = []): TDenseSpan {
  return {
    id: span.spanID,
    operation: span.name,
    parentID: span.parentSpanID,
    service: span.resource.serviceName,
    span,
    attributes: Object.fromEntries(span.attributes.entries().map(({ key, value }) => [key, value])),
    children: new Set(children),
    skipToChild: false,
  };
}

describe('denseTransforms — skipToChild', () => {
  it('keeps skipToChild from skipAnnotationSpans when skipClientSpans would assign false', () => {
    // parent(svc, SERVER) -> mid(svc, CLIENT, 0 attrs) -> leaf(downstream, SERVER)
    const parent = makeSpan('parent', null, [], { kind: SpanKind.SERVER });
    const mid = makeSpan('mid', 'parent', [], { kind: SpanKind.CLIENT });
    const leaf = makeSpan('leaf', 'mid', [], { kind: SpanKind.SERVER, serviceName: 'downstream' });

    const dt = new DenseTrace(makeTrace([parent, mid, leaf]));
    expect(dt.denseSpansMap.get('mid')!.skipToChild).toBe(true);
  });

  it('still sets skipToChild when skipClientSpans matches a CLIENT child', () => {
    const parent = makeSpan('parent', null, [], { kind: SpanKind.SERVER });
    const mid = makeSpan('mid', 'parent', [['http.method', 'GET']], { kind: SpanKind.CLIENT });
    const leaf = makeSpan('leaf', 'mid', [], { kind: SpanKind.CLIENT });

    const dt = new DenseTrace(makeTrace([parent, mid, leaf]));
    expect(dt.denseSpansMap.get('mid')!.skipToChild).toBe(true);
  });

  it('does not skip an annotated CLIENT span whose only child is a SERVER span', () => {
    const parent = makeSpan('parent', null, [], { kind: SpanKind.SERVER });
    const mid = makeSpan('mid', 'parent', [['http.method', 'GET']], { kind: SpanKind.CLIENT });
    const leaf = makeSpan('leaf', 'mid', [], { kind: SpanKind.SERVER, serviceName: 'downstream' });

    const dt = new DenseTrace(makeTrace([parent, mid, leaf]));
    expect(dt.denseSpansMap.get('mid')!.skipToChild).toBe(false);
  });

  it('skipClientSpans does not replace an existing skipToChild=true with false', () => {
    const parentSpan = makeSpan('parent', null, [], { kind: SpanKind.SERVER });
    const midSpan = makeSpan('mid', 'parent', [], { kind: SpanKind.CLIENT });
    const leafSpan = makeSpan('leaf', 'mid', [], { kind: SpanKind.SERVER, serviceName: 'downstream' });

    const parent = denseSpanFrom(parentSpan, ['mid']);
    const mid = denseSpanFrom(midSpan, ['leaf']);
    const leaf = denseSpanFrom(leafSpan);
    mid.skipToChild = true;

    const map = new Map<string, TDenseSpan>([
      ['parent', parent],
      ['mid', mid],
      ['leaf', leaf],
    ]);

    denseTransforms(mid, map);
    expect(mid.skipToChild).toBe(true);
  });
});
