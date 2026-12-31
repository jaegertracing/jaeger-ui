// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import calculateTraceDagEV from './calculateTraceDagEV';
import { callOrderNumbers, mergedServiceNodeSortKey, serviceNodeDepths, spanNodeSortKey } from './callOrder';
import { traceOfSpans } from '../../../model/test/traceOfSpans';
import { buildMergedServiceNodeGraph } from './mergedServiceNodeGraph';
import { derivationByName } from '../../../model/service-hops/derivations';
import { mergeServiceNodes } from '../../../model/service-hops/merged-nodes';
import { splitIntoServiceNodes } from '../../../model/service-hops/service-nodes';
import { wireOTLPToTrace } from '../../../model/test/materializer-otlp';
import type { IOtelTrace } from '../../../types/otel';

// The services of the nodes of the Service level in the order in which the graph lists them, and the number
// of each service in the call order.
function serviceLevelCallOrder(trace: IOtelTrace) {
  const derivation = derivationByName('graph-by-service');
  const serviceNodes = splitIntoServiceNodes(trace);
  const { vertices } = buildMergedServiceNodeGraph(
    trace,
    serviceNodes,
    mergeServiceNodes(serviceNodes, derivation),
    derivation
  );
  const depthOfServiceNode = serviceNodeDepths(serviceNodes);
  const numbers = callOrderNumbers(vertices, vertex =>
    mergedServiceNodeSortKey(vertex, serviceNodes, depthOfServiceNode)
  );
  return {
    listedServices: vertices.map(vertex => vertex.data.service),
    numberOfService: Object.fromEntries(
      vertices.map(vertex => [vertex.data.service, numbers.get(vertex.key)])
    ),
  };
}

// The number of each operation of the Span level in the call order.
function spanLevelCallOrder(trace: IOtelTrace) {
  const { vertices } = calculateTraceDagEV(trace);
  const numbers = callOrderNumbers(vertices, spanNodeSortKey);
  return Object.fromEntries(vertices.map(vertex => [vertex.data.operation, numbers.get(vertex.key)]));
}

describe('the call order of the Service level', () => {
  it('orders the nodes by start time, then by depth, then by span ID, whatever the order of the list', () => {
    const { listedServices, numberOfService } = serviceLevelCallOrder(
      traceOfSpans([
        { id: 'e1', service: 'gateway', name: 'GET /', start: 0, end: 100 },
        { id: 'a1', parent: 'e1', service: 'auth', name: 'check', start: 5, end: 40 },
        { id: 'a2', parent: 'a1', service: 'tokens', name: 'read', start: 10, end: 15 },
        { id: 'd1', parent: 'a1', service: 'users', name: 'find', start: 20, end: 25 },
        { id: 'b1', parent: 'e1', service: 'billing', name: 'charge', start: 10, end: 40 },
        { id: 'c1', parent: 'b1', service: 'ledger', name: 'post', start: 20, end: 25 },
      ])
    );

    // The list has the nodes under auth before billing.
    expect(listedServices).toEqual(['gateway', 'auth', 'tokens', 'users', 'billing', 'ledger']);
    expect(numberOfService).toEqual({
      gateway: 1,
      // auth starts before billing.
      auth: 2,
      // billing and tokens start at the same time. billing is less deep, and has the higher span ID.
      billing: 3,
      tokens: 4,
      // ledger and users start at the same time at the same depth. ledger has the lower span ID.
      ledger: 5,
      users: 6,
    });
  });

  it('numbers a node whose span was received without a start time after the node that calls it', () => {
    const { numberOfService } = serviceLevelCallOrder(
      traceOfSpans([
        { id: 'e1', service: 'gateway', name: 'GET /', start: 0, end: 100 },
        { id: 'b1', parent: 'e1', service: 'auth', name: 'check', end: 40 },
        { id: 'a1', parent: 'b1', service: 'tokens', name: 'read', end: 30 },
      ])
    );

    expect(numberOfService).toEqual({ gateway: 1, auth: 2, tokens: 3 });
  });

  it('numbers a node of synthetic service nodes by the start time and the span ID of its caller span', () => {
    const { numberOfService } = serviceLevelCallOrder(
      traceOfSpans([
        { id: 'f1', service: 'frontend', name: 'GET /', start: 0, end: 100 },
        { id: 'c1', parent: 'f1', service: 'cart', name: 'GET /cart', start: 10, end: 20 },
        {
          id: 'a1',
          parent: 'f1',
          service: 'frontend',
          name: 'SELECT',
          kind: 'client',
          start: 10,
          end: 20,
          attributes: { 'db.system': 'postgresql' },
        },
        {
          id: 'd1',
          parent: 'f1',
          service: 'frontend',
          name: 'GET',
          kind: 'client',
          start: 10,
          end: 20,
          attributes: { 'db.system': 'redis' },
        },
      ])
    );

    expect(numberOfService).toEqual({ frontend: 1, postgresql: 2, cart: 3, redis: 4 });
  });

  it('numbers a node by its earliest service node, which is not the first one in its list', () => {
    const { numberOfService } = serviceLevelCallOrder(
      traceOfSpans([
        { id: 'f1', service: 'frontend', name: 'GET /', start: 0, end: 100 },
        // In the first call to cart, cart calls inventory later than it does in the second call.
        { id: 'c1', parent: 'f1', service: 'cart', name: 'GET /cart', start: 10, end: 70 },
        { id: 'd1', parent: 'c1', service: 'inventory', name: 'count', start: 60, end: 65 },
        { id: 'c2', parent: 'f1', service: 'cart', name: 'GET /cart', start: 40, end: 50 },
        { id: 'd2', parent: 'c2', service: 'inventory', name: 'count', start: 45, end: 48 },
        { id: 'b1', parent: 'f1', service: 'billing', name: 'charge', start: 55, end: 58 },
      ])
    );

    expect(numberOfService).toEqual({ frontend: 1, cart: 2, inventory: 3, billing: 4 });
  });
});

describe('the call order of the Span level', () => {
  // The start times are nanoseconds, which the microseconds of traceOfSpans cannot give.
  function callOrderOfWireSpans(
    spans: Array<{ spanId: string; parentSpanId?: string; name: string; startTimeUnixNano?: string }>
  ) {
    return spanLevelCallOrder(
      wireOTLPToTrace({
        resourceSpans: [
          {
            resource: { attributes: [{ key: 'service.name', value: { stringValue: 'frontend' } }] },
            scopeSpans: [
              {
                spans: spans.map(span => ({
                  ...span,
                  traceId: '4f5f97da5b4bd9a0ebeddfc55c8f3afe',
                  endTimeUnixNano: '1767225600009000000',
                })),
              },
            ],
          },
        ],
      })
    );
  }

  it('orders two spans that start within one microsecond by their nanoseconds', () => {
    const root = '00000000000000a1';

    expect(
      callOrderOfWireSpans([
        { spanId: root, name: 'GET /', startTimeUnixNano: '1767225600000000000' },
        // The span that starts later has the lower span ID.
        {
          spanId: '00000000000000b1',
          parentSpanId: root,
          name: 'second',
          startTimeUnixNano: '1767225600001000900',
        },
        {
          spanId: '00000000000000b2',
          parentSpanId: root,
          name: 'first',
          startTimeUnixNano: '1767225600001000100',
        },
      ])
    ).toEqual({ 'GET /': 1, first: 2, second: 3 });
  });

  it('orders a span without a start time after a parent that starts between two microseconds', () => {
    expect(
      callOrderOfWireSpans([
        { spanId: '00000000000000b1', name: 'GET /', startTimeUnixNano: '1767225600000000500' },
        { spanId: '00000000000000a1', parentSpanId: '00000000000000b1', name: 'check' },
      ])
    ).toEqual({ 'GET /': 1, check: 2 });
  });

  it('orders the nodes by the start time, the depth and the span ID of the earliest span of each', () => {
    const trace = traceOfSpans([
      { id: 'f1', service: 'frontend', name: 'GET /', start: 0, end: 100 },
      // The two spans of cart are one node, and so are the two spans of inventory under them. The first
      // span of cart calls inventory after the second span of cart does.
      { id: 'c1', parent: 'f1', service: 'cart', name: 'GET /cart', start: 10, end: 70 },
      { id: 'd1', parent: 'c1', service: 'inventory', name: 'count', start: 60, end: 65 },
      { id: 'c2', parent: 'f1', service: 'cart', name: 'GET /cart', start: 40, end: 50 },
      { id: 'd2', parent: 'c2', service: 'inventory', name: 'count', start: 45, end: 48 },
      { id: 'b1', parent: 'f1', service: 'billing', name: 'charge', start: 55, end: 58 },
      // This span starts with its parent and has the lower span ID.
      { id: 'a1', parent: 'f1', service: 'auth', name: 'check', start: 0, end: 5 },
      // These two spans start at the same time at the same depth.
      { id: 'e2', parent: 'f1', service: 'mailer', name: 'send', start: 70, end: 80 },
      { id: 'e1', parent: 'f1', service: 'ledger', name: 'post', start: 70, end: 80 },
    ]);
    const { vertices } = calculateTraceDagEV(trace);

    // The node of inventory lists its later span first. The trace pads a span ID with zeros on the left.
    const inventory = vertices.find(vertex => vertex.data.operation === 'count')!;
    expect(inventory.data.members.map(({ span }) => span.spanID.slice(-2))).toEqual(['d1', 'd2']);
    expect(spanLevelCallOrder(trace)).toEqual({
      'GET /': 1,
      check: 2,
      'GET /cart': 3,
      count: 4,
      charge: 5,
      post: 6,
      send: 7,
    });
  });
});

describe('the cost of the call order', () => {
  const SPAN_COUNT = 1000;

  // Each span of the chain calls the next one, and two spans in a row are in different services. Only the
  // root has a start time.
  function chainOfSpans() {
    return traceOfSpans(
      Array.from({ length: SPAN_COUNT }, (_, index) => ({
        id: String(index + 1),
        parent: index === 0 ? undefined : String(index),
        service: index % 2 === 0 ? 'frontend' : 'backend',
        start: index === 0 ? 0 : undefined,
        end: SPAN_COUNT,
      }))
    );
  }

  function countStartTimeReads(trace: IOtelTrace, computeCallOrder: (trace: IOtelTrace) => void) {
    let reads = 0;
    trace.spans.forEach(span => {
      const { startTimeUnixNano } = span;
      Object.defineProperty(span, 'startTimeUnixNano', {
        get() {
          reads++;
          return startTimeUnixNano;
        },
      });
    });
    computeCallOrder(trace);
    return reads;
  }

  // At the Service level, splitIntoServiceNodes also gets the start time of each span once.
  it.each([
    { level: 'Span', computeCallOrder: spanLevelCallOrder, readsPerSpan: 1 },
    { level: 'Service', computeCallOrder: serviceLevelCallOrder, readsPerSpan: 2 },
  ])(
    'gets the start time of each span of a deep chain at most $readsPerSpan times at the $level level',
    ({ computeCallOrder, readsPerSpan }) => {
      const reads = countStartTimeReads(chainOfSpans(), computeCallOrder);

      expect(reads).toBeLessThanOrEqual(readsPerSpan * SPAN_COUNT);
    }
  );
});
