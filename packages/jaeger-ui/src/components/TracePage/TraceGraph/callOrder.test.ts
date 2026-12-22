// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import calculateTraceDagEV from './calculateTraceDagEV';
import { getCallOrderNumbers, visitNodeSortKey, spanNodeSortKey, visitDepths } from './callOrder';
import { traceOfSpans } from './levelsTestTrace';
import { buildVisitNodeGraph } from './visitNodeGraph';
import { derivationByName } from '../../../model/service-hops/derivations';
import { buildHopGraph } from '../../../model/service-hops/hop-graph';
import { splitIntoVisits } from '../../../model/service-hops/visits';
import type { IOtelTrace } from '../../../types/otel';

// The services of the nodes of the Service level in the order in which the graph lists them, and the number
// of each service in the call order.
function serviceLevelCallOrder(trace: IOtelTrace, combineRepeatedNodes = false) {
  const derivation = derivationByName('graph-by-service');
  const visits = splitIntoVisits(trace);
  const { vertices } = buildVisitNodeGraph(
    trace,
    visits,
    buildHopGraph(visits, derivation, { combineRepeatedNodes }),
    derivation
  );
  const depthOfVisit = visitDepths(visits);
  const numbers = getCallOrderNumbers(vertices, vertex => visitNodeSortKey(vertex, visits, depthOfVisit));
  return {
    listedServices: vertices.map(vertex => vertex.data.service),
    numberOfService: Object.fromEntries(
      vertices.map(vertex => [vertex.data.service, numbers.get(vertex.key)])
    ),
  };
}

describe('the call order of the Service level', () => {
  it('orders the nodes by start time, then by depth, then by span ID, whatever the order of the list', () => {
    const { listedServices, numberOfService } = serviceLevelCallOrder(
      traceOfSpans([
        { id: 'e1', service: 'gateway', name: 'GET /', kind: 'server', start: 0, end: 100 },
        { id: 'a1', parent: 'e1', service: 'auth', name: 'check', kind: 'server', start: 5, end: 40 },
        { id: 'a2', parent: 'a1', service: 'tokens', name: 'read', kind: 'server', start: 10, end: 15 },
        { id: 'd1', parent: 'a1', service: 'users', name: 'find', kind: 'server', start: 20, end: 25 },
        { id: 'b1', parent: 'e1', service: 'billing', name: 'charge', kind: 'server', start: 10, end: 40 },
        { id: 'c1', parent: 'b1', service: 'ledger', name: 'post', kind: 'server', start: 20, end: 25 },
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

  it('numbers a node of synthetic visits by the start time of its caller span', () => {
    const { numberOfService } = serviceLevelCallOrder(
      traceOfSpans([
        { id: 'f1', service: 'frontend', name: 'GET /', kind: 'server', start: 0, end: 100 },
        { id: 'c1', parent: 'f1', service: 'cart', name: 'GET /cart', kind: 'server', start: 10, end: 20 },
        {
          id: 'f2',
          parent: 'f1',
          service: 'frontend',
          name: 'SELECT',
          kind: 'client',
          start: 30,
          end: 40,
          attributes: { 'db.system': 'postgresql' },
        },
        { id: 'b1', parent: 'f1', service: 'billing', name: 'charge', kind: 'server', start: 50, end: 60 },
      ])
    );

    expect(numberOfService).toEqual({ frontend: 1, cart: 2, postgresql: 3, billing: 4 });
  });

  it('numbers a node of synthetic visits by the span ID of its caller span', () => {
    const { numberOfService } = serviceLevelCallOrder(
      traceOfSpans([
        { id: 'f1', service: 'frontend', name: 'GET /', kind: 'server', start: 0, end: 100 },
        { id: 'c1', parent: 'f1', service: 'cart', name: 'GET /cart', kind: 'server', start: 10, end: 20 },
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

  it('numbers a node by its earliest visit, which is not the first visit in its list', () => {
    const { numberOfService } = serviceLevelCallOrder(
      traceOfSpans([
        { id: 'f1', service: 'frontend', name: 'GET /', kind: 'server', start: 0, end: 100 },
        // The first visit to cart calls inventory after the second visit to cart does.
        { id: 'c1', parent: 'f1', service: 'cart', name: 'GET /cart', kind: 'server', start: 10, end: 70 },
        { id: 'd1', parent: 'c1', service: 'inventory', name: 'count', kind: 'server', start: 60, end: 65 },
        { id: 'c2', parent: 'f1', service: 'cart', name: 'GET /cart', kind: 'server', start: 40, end: 50 },
        { id: 'd2', parent: 'c2', service: 'inventory', name: 'count', kind: 'server', start: 45, end: 48 },
        { id: 'b1', parent: 'f1', service: 'billing', name: 'charge', kind: 'server', start: 55, end: 58 },
      ])
    );

    expect(numberOfService).toEqual({ frontend: 1, cart: 2, inventory: 3, billing: 4 });
  });

  it('numbers a combined node by the earliest of its visits on every call path', () => {
    const { listedServices, numberOfService } = serviceLevelCallOrder(
      traceOfSpans([
        { id: 'f1', service: 'frontend', name: 'GET /', kind: 'server', start: 0, end: 100 },
        { id: 'c1', parent: 'f1', service: 'cart', name: 'GET /cart', kind: 'server', start: 10, end: 60 },
        { id: 'b1', parent: 'c1', service: 'billing', name: 'charge', kind: 'server', start: 20, end: 50 },
        { id: 'e1', parent: 'b1', service: 'ledger', name: 'post', kind: 'server', start: 28, end: 29 },
        { id: 'd1', parent: 'b1', service: 'inventory', name: 'count', kind: 'server', start: 30, end: 40 },
        // The call of billing back to frontend starts after the first visit to frontend.
        {
          id: 'f2',
          parent: 'b1',
          service: 'frontend',
          name: 'GET /user',
          kind: 'server',
          start: 42,
          end: 48,
        },
        { id: 'a1', parent: 'f1', service: 'auth', name: 'check', kind: 'server', start: 25, end: 38 },
        // auth calls inventory before billing does, on a call path that the graph lists later.
        { id: 'd2', parent: 'a1', service: 'inventory', name: 'count', kind: 'server', start: 26, end: 27 },
      ]),
      true
    );

    expect(listedServices).toEqual(['frontend', 'cart', 'billing', 'ledger', 'inventory', 'auth']);
    expect(numberOfService).toEqual({ frontend: 1, cart: 2, billing: 3, auth: 4, inventory: 5, ledger: 6 });
  });
});

describe('the call order of the Span level', () => {
  it('orders the nodes by the start time, the depth and the span ID of the earliest span of each', () => {
    const { vertices } = calculateTraceDagEV(
      traceOfSpans([
        { id: 'f1', service: 'frontend', name: 'GET /', kind: 'server', start: 0, end: 100 },
        // The two spans of cart are one node, and so are the two spans of inventory under them. The first
        // span of cart calls inventory after the second span of cart does.
        { id: 'c1', parent: 'f1', service: 'cart', name: 'GET /cart', kind: 'server', start: 10, end: 70 },
        { id: 'd1', parent: 'c1', service: 'inventory', name: 'count', kind: 'server', start: 60, end: 65 },
        { id: 'c2', parent: 'f1', service: 'cart', name: 'GET /cart', kind: 'server', start: 40, end: 50 },
        { id: 'd2', parent: 'c2', service: 'inventory', name: 'count', kind: 'server', start: 45, end: 48 },
        { id: 'b1', parent: 'f1', service: 'billing', name: 'charge', kind: 'server', start: 55, end: 58 },
        // This span starts with its parent and has the lower span ID.
        { id: 'a1', parent: 'f1', service: 'auth', name: 'check', kind: 'server', start: 0, end: 5 },
        // These two spans start at the same time at the same depth.
        { id: 'e2', parent: 'f1', service: 'mailer', name: 'send', kind: 'server', start: 70, end: 80 },
        { id: 'e1', parent: 'f1', service: 'ledger', name: 'post', kind: 'server', start: 70, end: 80 },
      ])
    );

    const numbers = getCallOrderNumbers(vertices, spanNodeSortKey);

    // The node of inventory lists its later span first. The trace pads a span ID with zeros on the left.
    const inventory = vertices.find(vertex => vertex.data.operation === 'count')!;
    expect(inventory.data.members.map(({ span }) => span.spanID.slice(-2))).toEqual(['d1', 'd2']);
    expect(
      Object.fromEntries(vertices.map(vertex => [vertex.data.operation, numbers.get(vertex.key)]))
    ).toEqual({ 'GET /': 1, check: 2, 'GET /cart': 3, count: 4, charge: 5, post: 6, send: 7 });
  });
});
