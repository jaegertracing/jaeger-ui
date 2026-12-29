// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { spanKindWire, specToTrace, wireOTLPToTrace } from '../test/materializer-otlp';
import { traceOfSpans } from '../test/traceOfSpans';
import { isServiceNodeStartedByMessage, splitIntoServiceNodes } from './service-nodes';

const TRACE_ID = '4f5f97da5b4bd9a0ebeddfc55c8f3afe';

// The tests below cover what the fixtures do not hold: two spans of one service node that have
// equal start times, a resource without a service name, and an attribute that is not a string.
describe('splitIntoServiceNodes', () => {
  it('orders the spans of one service node that have equal start times by span ID', () => {
    const trace = specToTrace({
      traceID: TRACE_ID,
      serviceName: 'A',
      spans: [
        { spanID: '00000000000000a1', name: 'GET /', kind: 'server' },
        { spanID: '00000000000000a3', parentSpanID: '00000000000000a1', name: 'later' },
        { spanID: '00000000000000a2', parentSpanID: '00000000000000a1', name: 'earlier' },
      ],
    });

    const serviceNodes = splitIntoServiceNodes(trace);

    expect(serviceNodes.map(serviceNode => serviceNode.spans.map(span => span.spanID))).toEqual([
      ['00000000000000a1', '00000000000000a2', '00000000000000a3'],
    ]);
  });

  it('gives an empty service to a span whose service.name is absent or is not a string', () => {
    const times = { startTimeUnixNano: '1000', endTimeUnixNano: '2000' };
    const trace = wireOTLPToTrace({
      resourceSpans: [
        {
          scopeSpans: [
            {
              spans: [
                {
                  traceId: TRACE_ID,
                  spanId: '00000000000000a1',
                  name: 'GET /',
                  kind: spanKindWire.server,
                  ...times,
                },
                {
                  traceId: TRACE_ID,
                  spanId: '00000000000000a2',
                  parentSpanId: '00000000000000a1',
                  name: 'query',
                  kind: spanKindWire.client,
                  ...times,
                },
              ],
            },
          ],
        },
        {
          resource: { attributes: [{ key: 'service.name', value: { intValue: '5' } }] },
          scopeSpans: [
            {
              spans: [
                {
                  traceId: TRACE_ID,
                  spanId: '00000000000000a3',
                  parentSpanId: '00000000000000a1',
                  name: 'work',
                  kind: spanKindWire.internal,
                  ...times,
                },
              ],
            },
          ],
        },
      ],
    });

    const serviceNodes = splitIntoServiceNodes(trace);

    // The backend writes the integer service.name as '5', so it gives the span "work" a service
    // node of its own. Here the span "work" has the empty service of its parent and stays in the
    // service node of the parent.
    expect(
      serviceNodes.map(({ service, isSynthetic, spans }) => ({
        service,
        isSynthetic,
        spanIDs: spans.map(span => span.spanID),
      }))
    ).toEqual([
      {
        service: '',
        isSynthetic: false,
        spanIDs: ['00000000000000a1', '00000000000000a2', '00000000000000a3'],
      },
      // The backend computes the service name below for a caller span "query" of a service with an
      // empty name.
      { service: 'synthetic-776d5705', isSynthetic: true, spanIDs: [] },
    ]);
  });

  it('skips a callee-naming attribute that is not a string and takes the name from the next one', () => {
    const trace = wireOTLPToTrace({
      resourceSpans: [
        {
          resource: { attributes: [{ key: 'service.name', value: { stringValue: 'A' } }] },
          scopeSpans: [
            {
              spans: [
                {
                  traceId: TRACE_ID,
                  spanId: '00000000000000a1',
                  name: 'query',
                  kind: spanKindWire.client,
                  attributes: [
                    { key: 'peer.service', value: { intValue: '5' } },
                    { key: 'db.system', value: { stringValue: 'postgresql' } },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    const serviceNodes = splitIntoServiceNodes(trace);

    expect(serviceNodes.map(serviceNode => serviceNode.service)).toEqual(['A', 'postgresql']);
  });
});

function otlpSpan(spanId: string, kind: number, fields: object) {
  return { traceId: TRACE_ID, spanId, kind, ...fields };
}

function otlpResource(service: string, spans: object[]) {
  return {
    resource: { attributes: [{ key: 'service.name', value: { stringValue: service } }] },
    scopeSpans: [{ spans }],
  };
}

function statisticsOf(serviceNodes: ReturnType<typeof splitIntoServiceNodes>) {
  return serviceNodes.map(({ endpoint, duration, selfTime }) => ({ endpoint, duration, selfTime }));
}

// Each expectation below is the output of the backend (internal/servicehops of the jaeger
// repository) for the same OTLP JSON, except the one for a span without a start time, which
// follows the times that the trace loader gives to the span.
describe('splitIntoServiceNodes on nanosecond times and missing names', () => {
  const A1 = '00000000000000a1';
  const A2 = '00000000000000a2';
  const A3 = '00000000000000a3';
  const B2 = '00000000000000b2';
  const B4 = '00000000000000b4';

  it('orders service nodes and spans by start times that differ by less than a microsecond', () => {
    const trace = wireOTLPToTrace({
      resourceSpans: [
        otlpResource('A', [
          otlpSpan(A1, spanKindWire.server, {
            name: 'late',
            startTimeUnixNano: '1900',
            endTimeUnixNano: '2500',
          }),
          otlpSpan(B2, spanKindWire.server, {
            name: 'early',
            startTimeUnixNano: '1100',
            endTimeUnixNano: '2500',
          }),
          otlpSpan(A3, spanKindWire.internal, {
            parentSpanId: B2,
            name: 'second',
            startTimeUnixNano: '1700',
            endTimeUnixNano: '1800',
          }),
          otlpSpan(B4, spanKindWire.internal, {
            parentSpanId: B2,
            name: 'first',
            startTimeUnixNano: '1200',
            endTimeUnixNano: '1300',
          }),
        ]),
      ],
    });

    const serviceNodes = splitIntoServiceNodes(trace);

    expect(serviceNodes.map(serviceNode => serviceNode.spans.map(span => span.spanID))).toEqual([
      [B2, B4, A3],
      [A1],
    ]);
  });

  it('gives the duration and the self time in nanoseconds', () => {
    const trace = wireOTLPToTrace({
      resourceSpans: [
        otlpResource('A', [
          otlpSpan(A1, spanKindWire.server, {
            name: 'GET /',
            startTimeUnixNano: '1000',
            endTimeUnixNano: '2999',
          }),
        ]),
        otlpResource('B', [
          otlpSpan(A2, spanKindWire.server, {
            parentSpanId: A1,
            name: 'first',
            startTimeUnixNano: '1500',
            endTimeUnixNano: '2100',
          }),
          otlpSpan(A3, spanKindWire.server, {
            parentSpanId: A1,
            name: 'second',
            startTimeUnixNano: '1900',
            endTimeUnixNano: '2400',
          }),
        ]),
      ],
    });

    expect(statisticsOf(splitIntoServiceNodes(trace))).toEqual([
      { endpoint: 'GET /', duration: 1999n, selfTime: 1099n },
      { endpoint: 'first', duration: 600n, selfTime: 600n },
      { endpoint: 'second', duration: 500n, selfTime: 500n },
    ]);
  });

  it('measures a span without a start time from the start of its parent', () => {
    const trace = wireOTLPToTrace({
      resourceSpans: [
        otlpResource('A', [
          otlpSpan(A1, spanKindWire.server, {
            name: 'started',
            startTimeUnixNano: '1767225600000001500',
            endTimeUnixNano: '1767225600000009000',
          }),
        ]),
        otlpResource('B', [
          otlpSpan(B2, spanKindWire.server, {
            parentSpanId: A1,
            name: 'unstarted',
            endTimeUnixNano: '1767225600000005999',
          }),
        ]),
      ],
    });

    expect(statisticsOf(splitIntoServiceNodes(trace))).toEqual([
      { endpoint: 'started', duration: 7500n, selfTime: 3001n },
      { endpoint: 'unstarted', duration: 4499n, selfTime: 4499n },
    ]);
  });

  it('gives no duration to a span that ends before it starts', () => {
    const trace = wireOTLPToTrace({
      resourceSpans: [
        otlpResource('A', [
          otlpSpan(A1, spanKindWire.server, {
            name: 'GET /',
            startTimeUnixNano: '3000',
            endTimeUnixNano: '1000',
          }),
        ]),
        otlpResource('B', [
          otlpSpan(A2, spanKindWire.server, {
            parentSpanId: A1,
            name: 'work',
            startTimeUnixNano: '3000',
            endTimeUnixNano: '3500',
          }),
        ]),
      ],
    });

    expect(statisticsOf(splitIntoServiceNodes(trace))).toEqual([
      { endpoint: 'GET /', duration: 0n, selfTime: 0n },
      { endpoint: 'work', duration: 500n, selfTime: 500n },
    ]);
  });

  it('keeps a span without a name apart from a span named "no-name"', () => {
    const times = { startTimeUnixNano: '1000', endTimeUnixNano: '2000' };
    const trace = wireOTLPToTrace({
      resourceSpans: [
        otlpResource('A', [otlpSpan(A1, spanKindWire.server, { name: 'GET /', ...times })]),
        otlpResource('B', [
          otlpSpan(A2, spanKindWire.server, { parentSpanId: A1, ...times }),
          otlpSpan(A3, spanKindWire.server, { parentSpanId: A1, name: 'no-name', ...times }),
        ]),
      ],
    });

    const serviceNodes = splitIntoServiceNodes(trace);

    expect(serviceNodes.map(serviceNode => serviceNode.endpoint)).toEqual(['GET /', '', 'no-name']);
  });

  it('starts a service node with an empty service at a span that names no service', () => {
    const B1 = '00000000000000b1';
    const C1 = '00000000000000c1';
    const D1 = '00000000000000d1';
    // Service A calls service B, which calls service C. A span of C has a child span that names
    // no service, and a CLIENT span of A has no callee spans.
    const trace = specToTrace({
      traceID: TRACE_ID,
      serviceName: 'A',
      spans: [
        { spanID: A1, name: 'GET /', kind: 'server', startTime: 1000, duration: 1000 },
        { spanID: A2, parentSpanID: A1, name: 'call B', kind: 'client', startTime: 1100, duration: 500 },
        {
          spanID: B1,
          parentSpanID: A2,
          serviceName: 'B',
          name: 'GET /b',
          kind: 'server',
          startTime: 1200,
          duration: 300,
        },
        {
          spanID: B2,
          parentSpanID: B1,
          serviceName: 'B',
          name: 'call C',
          kind: 'client',
          startTime: 1250,
          duration: 100,
        },
        {
          spanID: C1,
          parentSpanID: B2,
          serviceName: 'C',
          name: 'GET /c',
          kind: 'server',
          startTime: 1260,
          duration: 50,
        },
        {
          spanID: D1,
          parentSpanID: C1,
          isServiceNameOmitted: true,
          name: 'work',
          kind: 'internal',
          startTime: 1270,
          duration: 10,
        },
        {
          spanID: A3,
          parentSpanID: A1,
          name: 'query',
          kind: 'client',
          startTime: 1700,
          duration: 100,
          attributes: [{ key: 'db.system', value: 'postgresql' }],
        },
      ],
    });

    const serviceNodes = splitIntoServiceNodes(trace);

    expect(
      serviceNodes.map(({ service, endpoint, isSynthetic, parentIndex }) => ({
        service,
        endpoint,
        isSynthetic,
        parentIndex,
      }))
    ).toEqual([
      { service: 'A', endpoint: 'GET /', isSynthetic: false, parentIndex: undefined },
      { service: 'B', endpoint: 'GET /b', isSynthetic: false, parentIndex: 0 },
      { service: 'C', endpoint: 'GET /c', isSynthetic: false, parentIndex: 1 },
      { service: '', endpoint: 'work', isSynthetic: false, parentIndex: 2 },
      { service: 'postgresql', endpoint: 'query', isSynthetic: true, parentIndex: 0 },
    ]);
  });

  it('computes the name of a synthetic service node from the empty name of a span without a name', () => {
    const trace = wireOTLPToTrace({
      resourceSpans: [
        {
          scopeSpans: [
            {
              spans: [
                otlpSpan(A1, spanKindWire.client, { startTimeUnixNano: '1000', endTimeUnixNano: '2000' }),
              ],
            },
          ],
        },
      ],
    });

    const serviceNodes = splitIntoServiceNodes(trace);

    expect(
      serviceNodes.map(({ service, endpoint, isSynthetic }) => ({ service, endpoint, isSynthetic }))
    ).toEqual([
      { service: '', endpoint: '', isSynthetic: false },
      { service: 'synthetic-050c5d1f', endpoint: '', isSynthetic: true },
    ]);
  });
});

describe('isServiceNodeStartedByMessage', () => {
  const [, consumer, server, queue, database] = splitIntoServiceNodes(
    traceOfSpans([
      { id: 'a1', service: 'A', start: 0, end: 10 },
      { id: 'b1', parent: 'a1', service: 'B', kind: 'consumer', start: 1, end: 2 },
      { id: 'b2', parent: 'a1', service: 'B', kind: 'server', start: 3, end: 4 },
      { id: 'a2', parent: 'a1', service: 'A', kind: 'producer', start: 5, end: 6 },
      { id: 'a3', parent: 'a1', service: 'A', kind: 'client', start: 7, end: 8 },
    ])
  );
  const [rootConsumer] = splitIntoServiceNodes(
    traceOfSpans([{ id: 'a1', service: 'A', kind: 'consumer', start: 0, end: 10 }])
  );

  it.each([
    ['a service node that starts at a CONSUMER span', consumer, true],
    ['a service node that starts at a SERVER span', server, false],
    ['a synthetic service node whose caller span is a PRODUCER span', queue, true],
    ['a synthetic service node whose caller span is a CLIENT span', database, false],
    ['a service node without a caller that starts at a CONSUMER span', rootConsumer, true],
  ])('for %s', (_description, serviceNode, expected) => {
    expect(isServiceNodeStartedByMessage(serviceNode)).toBe(expected);
  });
});
