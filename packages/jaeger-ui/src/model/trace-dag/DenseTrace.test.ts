// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import DenseTrace from './DenseTrace';
import { makeAttributes } from '../attributes';
import { AttributeValue, IOtelSpan, IOtelTrace, SpanKind, StatusCode } from '../../types/otel';
import { Microseconds } from '../../types/units';
import { makeOtelResource, makeOtelSpan } from '../../utils/test/makeOtelSpan';

// ---------------------------------------------------------------------------
// Minimal test-fixture builders
// ---------------------------------------------------------------------------

function us(n: number): Microseconds {
  return n as Microseconds;
}

type AttrPair = [string, AttributeValue];

function makeSpan(
  id: string,
  parentID: string | null,
  attrs: AttrPair[] = [],
  overrides: Partial<IOtelSpan> = {}
): IOtelSpan {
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
    resource: makeOtelResource('svc', {
      attributes: makeAttributes([{ key: 'service.name', value: 'svc' }]),
    }),
    attributes: makeAttributes(attrs.map(([key, value]) => ({ key, value }))),
    ...overrides,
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

// ---------------------------------------------------------------------------
// convSpans / attribute-map construction (the fixed hot path)
// ---------------------------------------------------------------------------

describe('DenseTrace — attribute map construction', () => {
  it('produces an empty attribute map when the span has no attributes', () => {
    const trace = makeTrace([makeSpan('a', null, [])]);
    const dt = new DenseTrace(trace);
    const span = dt.denseSpansMap.get('a')!;
    expect(span.attributes).toEqual({});
  });

  it('maps a single attribute correctly', () => {
    const trace = makeTrace([makeSpan('a', null, [['peer.service', 'payments']])]);
    const dt = new DenseTrace(trace);
    expect(dt.denseSpansMap.get('a')!.attributes).toEqual({ 'peer.service': 'payments' });
  });

  it('maps multiple attributes correctly', () => {
    const trace = makeTrace([
      makeSpan('a', null, [
        ['http.method', 'GET'],
        ['http.status_code', 200],
        ['peer.service', 'api'],
      ]),
    ]);
    const attrs = new DenseTrace(trace).denseSpansMap.get('a')!.attributes;
    expect(attrs['http.method']).toBe('GET');
    expect(attrs['http.status_code']).toBe(200);
    expect(attrs['peer.service']).toBe('api');
  });

  it('preserves peer.service and http.method required by denseTransforms', () => {
    const trace = makeTrace([
      makeSpan('a', null, [
        ['peer.service', 'db'],
        ['http.method', 'POST'],
      ]),
    ]);
    const attrs = new DenseTrace(trace).denseSpansMap.get('a')!.attributes;
    expect(attrs['peer.service']).toBe('db');
    expect(attrs['http.method']).toBe('POST');
  });

  it('uses last-wins semantics for duplicate keys (matches prior reduce/spread behaviour)', () => {
    // IAttributes.entries() returns the raw array including duplicates.
    // Object.fromEntries processes entries in order; the last value for a key wins —
    // the same as { ...accum, [key]: value } in the previous reduce.
    const trace = makeTrace([
      makeSpan('a', null, [
        ['peer.service', 'first'],
        ['peer.service', 'last'],
      ]),
    ]);
    const attrs = new DenseTrace(trace).denseSpansMap.get('a')!.attributes;
    expect(attrs['peer.service']).toBe('last');
  });

  it('preserves false and zero as attribute values', () => {
    const trace = makeTrace([
      makeSpan('a', null, [
        ['flag', false],
        ['count', 0],
      ]),
    ]);
    const attrs = new DenseTrace(trace).denseSpansMap.get('a')!.attributes;
    expect(attrs['flag']).toBe(false);
    expect(attrs['count']).toBe(0);
  });

  it('preserves empty string as an attribute value', () => {
    const trace = makeTrace([makeSpan('a', null, [['label', '']])]);
    expect(new DenseTrace(trace).denseSpansMap.get('a')!.attributes['label']).toBe('');
  });

  it('preserves array attribute values', () => {
    const trace = makeTrace([makeSpan('a', null, [['tags', ['x', 'y']]])]);
    expect(new DenseTrace(trace).denseSpansMap.get('a')!.attributes['tags']).toEqual(['x', 'y']);
  });

  it('stores __proto__ as an own enumerable property without polluting Object.prototype', () => {
    const trace = makeTrace([makeSpan('a', null, [['__proto__', 'danger']])]);
    const attrs = new DenseTrace(trace).denseSpansMap.get('a')!.attributes;

    // The value must be accessible as an own property.
    expect(Object.prototype.hasOwnProperty.call(attrs, '__proto__')).toBe(true);
    // Object.prototype must not have been polluted with our value.
    // (We check the own descriptor rather than property access, because
    // Object.prototype['__proto__'] is a built-in accessor that returns null.)
    const ownDesc = Object.getOwnPropertyDescriptor(Object.prototype, '__proto__');
    expect(ownDesc?.value).not.toBe('danger');
    // A fresh plain object must not have acquired the value via inheritance.
    expect(Object.getOwnPropertyDescriptor({}, '__proto__')).toBeUndefined();
  });

  it('stores constructor and prototype as plain own properties without overriding them', () => {
    const trace = makeTrace([
      makeSpan('a', null, [
        ['constructor', 'harmless'],
        ['prototype', 'harmless'],
      ]),
    ]);
    const attrs = new DenseTrace(trace).denseSpansMap.get('a')!.attributes;
    expect(Object.prototype.hasOwnProperty.call(attrs, 'constructor')).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(attrs, 'prototype')).toBe(true);
  });

  it('builds independent attribute maps for each span', () => {
    const trace = makeTrace([
      makeSpan('a', null, [['peer.service', 'alpha']]),
      makeSpan('b', 'a', [['peer.service', 'beta']]),
    ]);
    const dt = new DenseTrace(trace);
    expect(dt.denseSpansMap.get('a')!.attributes['peer.service']).toBe('alpha');
    expect(dt.denseSpansMap.get('b')!.attributes['peer.service']).toBe('beta');
    // Mutating one map must not affect the other.
    dt.denseSpansMap.get('a')!.attributes['peer.service'] = 'mutated';
    expect(dt.denseSpansMap.get('b')!.attributes['peer.service']).toBe('beta');
  });

  it('attribute map output matches the original reduce/spread for a typical OTel span', () => {
    // Build the reference output using the old algorithm so the test proves equivalence.
    const entries: Array<[string, AttributeValue]> = [
      ['http.method', 'GET'],
      ['http.url', 'https://example.com/api'],
      ['http.status_code', 200],
      ['peer.service', 'gateway'],
      ['net.peer.name', 'example.com'],
    ];
    const expected = entries.reduce(
      (acc: Record<string, AttributeValue>, [k, v]) => ({ ...acc, [k]: v }),
      {}
    );

    const trace = makeTrace([makeSpan('a', null, entries)]);
    const actual = new DenseTrace(trace).denseSpansMap.get('a')!.attributes;
    expect(actual).toEqual(expected);
  });
});

// ---------------------------------------------------------------------------
// Integration: DenseTrace correctly wires into TraceDag / denseTransforms
// ---------------------------------------------------------------------------

describe('DenseTrace — TraceDag integration', () => {
  it('populates denseSpansMap for all spans in the trace', () => {
    const trace = makeTrace([
      makeSpan('root', null),
      makeSpan('child', 'root'),
      makeSpan('grandchild', 'child'),
    ]);
    const dt = new DenseTrace(trace);
    expect(dt.denseSpansMap.size).toBe(3);
    expect(dt.denseSpansMap.has('root')).toBe(true);
    expect(dt.denseSpansMap.has('child')).toBe(true);
    expect(dt.denseSpansMap.has('grandchild')).toBe(true);
  });

  it('marks spans without a known parent as roots', () => {
    const trace = makeTrace([makeSpan('root', null), makeSpan('orphan', 'missing-parent')]);
    const dt = new DenseTrace(trace);
    expect(dt.rootIDs.has('root')).toBe(true);
    expect(dt.rootIDs.has('orphan')).toBe(true);
  });

  it('attribute-rich spans are handled correctly by denseTransforms via peer.service', () => {
    // A CLIENT leaf span whose peer.service matches the parent operation prefix
    // should have its service rewritten by fixLeafService inside denseTransforms.
    const parentSpan = makeSpan('parent', null, [['peer.service', 'payments']], {
      name: 'payments::charge',
      kind: SpanKind.SERVER,
    });
    const childSpan = makeSpan('child', 'parent', [['peer.service', 'payments']], {
      name: 'charge',
      kind: SpanKind.CLIENT,
    });
    const trace = makeTrace([parentSpan, childSpan]);
    const dt = new DenseTrace(trace);
    // denseTransforms should have rewritten child.service to 'payments' via fixLeafService.
    expect(dt.denseSpansMap.get('child')!.service).toBe('payments');
  });
});
