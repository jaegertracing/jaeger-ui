// Copyright (c) 2019 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import filterSpans from './filter-spans';
import { makeAttributes } from '../model/attributes';
import { specToTrace } from '../model/test/materializer-otlp';
import { SpanKind, StatusCode, UNKNOWN_SCOPE_NAME } from '../types/otel';

describe('filterSpans', () => {
  // span0 contains strings that end in 0 or 1
  const spanID0 = '0000000000000001';
  const span0 = specToTrace({
    traceID: '00000000000000000000000000000001',
    serviceName: 'serviceName0',
    resourceAttributes: [
      {
        key: 'processTagKey0',
        value: 'processTagValue0',
      },
      {
        key: 'processTagKey1',
        value: 'processTagValue1',
      },
      {
        key: 'processTagKey3',
        value: 'processTagValue3',
      },
    ],
    spans: [
      {
        spanID: spanID0,
        name: 'operationName0',
        attributes: [
          {
            key: 'tagKey0',
            value: 'tagValue0',
          },
          {
            key: 'tagKey1',
            value: 'tagValue1',
          },
          {
            key: 'tagKey3',
            value: 'tagValue3',
          },
        ],
        events: [
          {
            timestamp: 0,
            attributes: [
              {
                key: 'logFieldKey0',
                value: 'logFieldValue0',
              },
              {
                key: 'logFieldKey1',
                value: 'logFieldValue1',
              },
            ],
          },
        ],
      },
    ],
  }).spans[0];
  // span2 contains strings that end in 1 or 2, for overlap with span0
  // KVs in span2 have different numbers for key and value to facilitate excludesKey testing
  const spanID2 = '0000000000000002';
  const span2 = specToTrace({
    traceID: '00000000000000000000000000000002',
    serviceName: 'serviceName2',
    resourceAttributes: [
      {
        key: 'processTagKey2',
        value: 'processTagValue1',
      },
      {
        key: 'processTagKey1',
        value: 'processTagValue2',
      },
      {
        key: 'processTagKey3',
        value: 'processTag Value3',
      },
    ],
    spans: [
      {
        spanID: spanID2,
        name: 'operationName2',
        attributes: [
          {
            key: 'tagKey2',
            value: 'tagValue1',
          },
          {
            key: 'tagKey1',
            value: 'tagValue2',
          },
          {
            key: 'tagKey3',
            value: 'tag Value3',
          },
        ],
        events: [
          {
            timestamp: 0,
            attributes: [
              {
                key: 'logFieldKey2',
                value: 'logFieldValue1',
              },
              {
                key: 'logFieldKey1',
                value: 'logFieldValue2',
              },
            ],
          },
        ],
      },
    ],
  }).spans[0];

  // span3 contains no events
  const spanID3 = '0000000000000003';
  const span3 = specToTrace({
    traceID: '00000000000000000000000000000003',
    serviceName: 'serviceName3',
    spans: [{ spanID: spanID3, name: 'operationName3' }],
  }).spans[0];
  const spans = [span0, span2];

  it('should return `null` if spans is falsy', () => {
    expect(filterSpans('operationName', null)).toBe(null);
  });

  it('should return spans whose spanID exactly match a filter', () => {
    expect(filterSpans('spanID', spans)).toEqual(new Set([]));
    expect(filterSpans(spanID0, spans)).toEqual(new Set([spanID0]));
    expect(filterSpans(spanID2, spans)).toEqual(new Set([spanID2]));
  });

  it('should match spanIDs as exact opaque strings', () => {
    expect(filterSpans('spanID', spans)).toEqual(new Set([]));
    expect(filterSpans(spanID0, spans)).toEqual(new Set([spanID0]));
    expect(filterSpans(spanID2, spans)).toEqual(new Set([spanID2]));
    // Leading zeros produce a different string — no match
    expect(filterSpans(`00${spanID0}`, spans)).toEqual(new Set([]));
  });

  it('should return spans whose name matches a filter', () => {
    expect(filterSpans('operationName', spans)).toEqual(new Set([spanID0, spanID2]));
    expect(filterSpans('operationName0', spans)).toEqual(new Set([spanID0]));
    expect(filterSpans('operationName2', spans)).toEqual(new Set([spanID2]));
  });

  it('should return spans whose serviceName match a filter', () => {
    expect(filterSpans('serviceName', spans)).toEqual(new Set([spanID0, spanID2]));
    expect(filterSpans('serviceName0', spans)).toEqual(new Set([spanID0]));
    expect(filterSpans('serviceName2', spans)).toEqual(new Set([spanID2]));
  });

  it("should return spans whose attributes' kv.key match a filter", () => {
    expect(filterSpans('tagKey1', spans)).toEqual(new Set([spanID0, spanID2]));
    expect(filterSpans('tagKey0', spans)).toEqual(new Set([spanID0]));
    expect(filterSpans('tagKey2', spans)).toEqual(new Set([spanID2]));
  });

  it("should return spans whose attributes' kv.value match a filter", () => {
    expect(filterSpans('tagValue1', spans)).toEqual(new Set([spanID0, spanID2]));
    expect(filterSpans('tagValue0', spans)).toEqual(new Set([spanID0]));
    expect(filterSpans('tagValue2', spans)).toEqual(new Set([spanID2]));
    expect(filterSpans('"tag Value3"', spans)).toEqual(new Set([spanID2]));
  });

  it("should return spans whose attributes' kv.key=kv.value match a filter", () => {
    expect(filterSpans('tagKey1=tagValue1', spans)).toEqual(new Set([spanID0]));
    expect(filterSpans('tagKey0=tagValue0', spans)).toEqual(new Set([spanID0]));
    expect(filterSpans('tagKey2=tagValue1', spans)).toEqual(new Set([spanID2]));
  });

  it('should treat a quoted assignment as one filter', () => {
    expect(filterSpans('tagKey3="tag Value3"', spans)).toEqual(new Set([spanID2]));
    expect(filterSpans('tagKey1="tag Value3"', spans)).toEqual(new Set([]));
  });

  it("should exclude span whose attributes' kv.value or kv.key match a filter if the key matches an excludeKey", () => {
    expect(filterSpans('tagValue1 -tagKey2', spans)).toEqual(new Set([spanID0]));
    expect(filterSpans('tagValue1 -tagKey1', spans)).toEqual(new Set([spanID2]));
    expect(filterSpans('"tag Value3" -tagKey3', spans)).toEqual(new Set());
  });

  it('should return spans whose events have an attribute whose kv.key match a filter', () => {
    expect(filterSpans('logFieldKey1', spans)).toEqual(new Set([spanID0, spanID2]));
    expect(filterSpans('logFieldKey0', spans)).toEqual(new Set([spanID0]));
    expect(filterSpans('logFieldKey2', spans)).toEqual(new Set([spanID2]));
  });

  it('should return spans whose events have an attribute whose kv.value match a filter', () => {
    expect(filterSpans('logFieldValue1', spans)).toEqual(new Set([spanID0, spanID2]));
    expect(filterSpans('logFieldValue0', spans)).toEqual(new Set([spanID0]));
    expect(filterSpans('logFieldValue2', spans)).toEqual(new Set([spanID2]));
  });

  it('should return spans whose events have an attribute whose kv.key=kv.value match a filter', () => {
    expect(filterSpans('logFieldKey1=logFieldValue1', spans)).toEqual(new Set([spanID0]));
    expect(filterSpans('logFieldKey0=logFieldValue0', spans)).toEqual(new Set([spanID0]));
    expect(filterSpans('logFieldKey2=logFieldValue1', spans)).toEqual(new Set([spanID2]));
  });

  it('should exclude span whose events have an attribute whose kv.value or kv.key match a filter if the key matches an excludeKey', () => {
    expect(filterSpans('logFieldValue1 -logFieldKey2', spans)).toEqual(new Set([spanID0]));
    expect(filterSpans('logFieldValue1 -logFieldKey1', spans)).toEqual(new Set([spanID2]));
  });

  it("should return spans whose resource attributes' kv.key match a filter", () => {
    expect(filterSpans('processTagKey1', spans)).toEqual(new Set([spanID0, spanID2]));
    expect(filterSpans('processTagKey0', spans)).toEqual(new Set([spanID0]));
    expect(filterSpans('processTagKey2', spans)).toEqual(new Set([spanID2]));
  });

  it("should return spans whose resource attributes' kv.value match a filter", () => {
    expect(filterSpans('processTagValue1', spans)).toEqual(new Set([spanID0, spanID2]));
    expect(filterSpans('processTagValue0', spans)).toEqual(new Set([spanID0]));
    expect(filterSpans('processTagValue2', spans)).toEqual(new Set([spanID2]));
    expect(filterSpans('"processTag Value3"', spans)).toEqual(new Set([spanID2]));
  });

  it("should return spans whose resource attributes' kv.key=kv.value match a filter", () => {
    expect(filterSpans('processTagKey1=processTagValue1', spans)).toEqual(new Set([spanID0]));
    expect(filterSpans('processTagKey0=processTagValue0', spans)).toEqual(new Set([spanID0]));
    expect(filterSpans('processTagKey2=processTagValue1', spans)).toEqual(new Set([spanID2]));
  });

  it("should exclude span whose resource attributes' kv.value or kv.key match a filter if the key matches an excludeKey", () => {
    expect(filterSpans('processTagValue1 -processTagKey2', spans)).toEqual(new Set([spanID0]));
    expect(filterSpans('processTagValue1 -processTagKey1', spans)).toEqual(new Set([spanID2]));
    expect(filterSpans('"processTag Value3" -processTagKey3', spans)).toEqual(new Set());
  });

  it("span without events shouldn't break filtering", () => {
    expect(filterSpans('operationName2', [span2, span3])).toEqual(new Set([spanID2]));
  });

  // This test may false positive if other tests are failing
  it('should return an empty set if no spans match the filter', () => {
    expect(filterSpans('-processTagKey1', spans)).toEqual(new Set());
  });

  describe('object and array attribute values (OTel spans)', () => {
    const makeOtelSpan = (spanID, attrs, statusCode = StatusCode.UNSET) => ({
      spanID,
      name: 'op',
      resource: { serviceName: 'svc', attributes: makeAttributes() },
      attributes: makeAttributes(attrs),
      events: [],
      kind: SpanKind.INTERNAL,
      status: { code: statusCode },
      instrumentationScope: { name: UNKNOWN_SCOPE_NAME },
    });

    it('matches a span with an error status as if it had the attribute error=true', () => {
      const spans = [
        makeOtelSpan('error-span', [], StatusCode.ERROR),
        makeOtelSpan('ok-span', [], StatusCode.OK),
        makeOtelSpan('unset-span', []),
      ];
      expect(filterSpans('error', spans)).toEqual(new Set(['error-span']));
      expect(filterSpans('error=true', spans)).toEqual(new Set(['error-span']));
      // The status code is searchable too, so both keys are excluded to leave no match.
      expect(filterSpans('error -error -otel.status_code', spans)).toEqual(new Set([]));
    });

    describe('OTLP span fields', () => {
      const clientSpan = {
        ...makeOtelSpan('client-span', []),
        kind: SpanKind.CLIENT,
        status: { code: StatusCode.ERROR, message: 'connection refused' },
        instrumentationScope: { name: 'library', version: '1.2.3' },
        traceState: 'vendor=value',
      };
      const serverSpan = {
        ...makeOtelSpan('server-span', [], StatusCode.OK),
        kind: SpanKind.SERVER,
      };
      const unspecifiedKindSpan = {
        ...makeOtelSpan('unspecified-span', []),
        kind: SpanKind.UNSPECIFIED,
      };
      const spans = [clientSpan, serverSpan, unspecifiedKindSpan];

      it.each([
        ['otel.status_code', ['client-span', 'server-span']],
        ['w3c.tracestate', ['client-span']],
        ['w3c.tracestate=vendor=value', ['client-span']],
        ['span.kind=client', ['client-span']],
        ['span.kind=server', ['server-span']],
        ['span.kind', ['client-span', 'server-span']],
        ['otel.status_code=ERROR', ['client-span']],
        ['otel.status_code=OK', ['server-span']],
        ['otel.status_description', ['client-span']],
        ['refused', ['client-span']],
        ['otel.scope.name=library', ['client-span']],
        ['otel.scope.version=1.2.3', ['client-span']],
        ['otel.scope', ['client-span']],
        ['unknown', []],
        ['unspecified', []],
        ['client -span.kind', []],
      ])('finds the spans for %s', (search, expected) => {
        expect(filterSpans(search, spans)).toEqual(new Set(expected));
      });
    });

    it('matches text inside an object attribute value', () => {
      const span = makeOtelSpan('obj-span', [
        { key: 'gen_ai.message', value: { role: 'user', content: 'hello world' } },
      ]);
      expect(filterSpans('hello', [span])).toEqual(new Set(['obj-span']));
      expect(filterSpans('user', [span])).toEqual(new Set(['obj-span']));
      expect(filterSpans('notfound', [span])).toEqual(new Set([]));
    });

    it('matches text inside an array attribute value', () => {
      const span = makeOtelSpan('arr-span', [
        { key: 'http.request.header.accept', value: ['application/json', 'text/html'] },
      ]);
      expect(filterSpans('application/json', [span])).toEqual(new Set(['arr-span']));
      expect(filterSpans('text/html', [span])).toEqual(new Set(['arr-span']));
      expect(filterSpans('notfound', [span])).toEqual(new Set([]));
    });

    it('does not confuse object values with "[object Object]"', () => {
      const span = makeOtelSpan('obj-span', [{ key: 'meta', value: { foo: 'bar' } }]);
      expect(filterSpans('[object Object]', [span])).toEqual(new Set([]));
      expect(filterSpans('bar', [span])).toEqual(new Set(['obj-span']));
    });

    it('supports key=value search for object attribute values', () => {
      const span = makeOtelSpan('obj-span', [{ key: 'payload', value: { status: 'ok' } }]);
      expect(filterSpans('payload={"status":"ok"}', [span])).toEqual(new Set(['obj-span']));
    });

    it('supports key=value search for object values containing spaces', () => {
      const span = makeOtelSpan('obj-span', [{ key: 'payload', value: { message: 'hello world' } }]);
      expect(filterSpans('payload={"message":"hello world"}', [span])).toEqual(new Set(['obj-span']));
    });

    it('does not throw on circular reference values, falls back to String()', () => {
      const circular = {};
      circular.self = circular;
      const span = makeOtelSpan('circ-span', [{ key: 'meta', value: circular }]);
      expect(() => filterSpans('meta', [span])).not.toThrow();
    });
  });
});
