// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { loadLevelsTestTrace, traceOfSpans } from './levelsTestTrace';
import {
  buildVisitNodeGraph,
  hopStatisticsLabel,
  isVisitStartedByMessage,
  type TVisitNodeGraph,
} from './visitNodeGraph';
import { derivationByName } from '../../../model/service-hops/derivations';
import { buildHopGraph } from '../../../model/service-hops/hop-graph';
import { splitIntoVisits } from '../../../model/service-hops/visits';
import type { IOtelTrace } from '../../../types/otel';

function graphOf(trace: IOtelTrace, derivationName: string): TVisitNodeGraph {
  const visits = splitIntoVisits(trace);
  const derivation = derivationByName(derivationName);
  return buildVisitNodeGraph(
    trace,
    visits,
    buildHopGraph(visits, derivation, { combineRepeatedNodes: false }),
    derivation
  );
}

// The graph of the Service level with repeated nodes combined, as the view builds it.
function combinedGraphOf(trace: IOtelTrace): TVisitNodeGraph {
  const visits = splitIntoVisits(trace);
  const derivation = derivationByName('graph-by-service');
  return buildVisitNodeGraph(
    trace,
    visits,
    buildHopGraph(visits, derivation, { combineRepeatedNodes: true }),
    derivation,
    hopStatisticsLabel
  );
}

// The fields of a vertex that say which node it is, without its statistics and its spans.
function identitiesOf(graph: TVisitNodeGraph) {
  return graph.vertices.map(({ key, data: { service, instance, endpoint, count } }) => ({
    key,
    service,
    instance,
    endpoint,
    count,
  }));
}

describe('buildVisitNodeGraph', () => {
  const trace = loadLevelsTestTrace();

  describe('at the Service level', () => {
    const graph = graphOf(trace, 'graph-by-service');

    it('has one vertex for the visits to a service from one caller', () => {
      expect(identitiesOf(graph)).toEqual([
        { key: '0', service: 'frontend', instance: undefined, endpoint: undefined, count: 1 },
        { key: '1', service: 'cart', instance: undefined, endpoint: undefined, count: 3 },
        { key: '2', service: 'postgresql', instance: undefined, endpoint: undefined, count: 1 },
        { key: '3', service: 'orders', instance: undefined, endpoint: undefined, count: 1 },
        { key: '4', service: 'worker', instance: undefined, endpoint: undefined, count: 2 },
        { key: '5', service: 'mailer', instance: undefined, endpoint: undefined, count: 1 },
      ]);
    });

    it('has the time and the self time of a node in microseconds, and their shares in percent', () => {
      const [frontend, cart] = graph.vertices.map(vertex => vertex.data);

      // frontend waits for cart for 40ms, for the database for 8ms, for the queue for 2ms and for the
      // synchronous call to worker for 2ms.
      expect(frontend).toMatchObject({
        duration: 100000,
        selfTime: 48000,
        percentOfTrace: 100,
        percentSelfTime: 48,
      });
      expect(cart).toMatchObject({
        duration: 40000,
        selfTime: 40000,
        percentOfTrace: 40,
        percentSelfTime: 100,
      });
    });

    it('marks the nodes whose visits are all synthetic', () => {
      expect(
        graph.vertices.filter(vertex => vertex.data.isSynthetic).map(vertex => vertex.data.service)
      ).toEqual(['postgresql', 'orders']);
    });

    it('has an edge from the parent of each node, non-blocking when every hop on it is a message', () => {
      expect(graph.edges).toEqual([
        { from: '0', to: '1', isNonBlocking: false, hasError: false },
        { from: '0', to: '2', isNonBlocking: false, hasError: false },
        // The callee reported no spans, and the caller span is a PRODUCER span.
        { from: '0', to: '3', isNonBlocking: true, hasError: false },
        // One hop to worker is a message and the other is a synchronous call.
        { from: '0', to: '4', isNonBlocking: false, hasError: false },
        { from: '0', to: '5', isNonBlocking: true, hasError: false },
      ]);
    });

    it('lists the spans of the visits of a node, and the caller span of a synthetic visit', () => {
      const spanNamesOf = (service: string) =>
        graph.vertices.find(vertex => vertex.data.service === service)!.data.spans.map(span => span.name);

      expect(spanNamesOf('cart')).toEqual(['GET /cart', 'GET /cart', 'POST /cart']);
      expect(spanNamesOf('worker')).toEqual(['process', 'handle']);
      expect(spanNamesOf('postgresql')).toEqual(['SELECT']);
    });
  });

  it('at the Endpoint level has one vertex for the visits to an endpoint from one caller', () => {
    const graph = graphOf(trace, 'graph-by-endpoint');

    expect(identitiesOf(graph)).toEqual([
      { key: '0', service: 'frontend', instance: undefined, endpoint: 'GET /', count: 1 },
      { key: '1', service: 'cart', instance: undefined, endpoint: 'GET /cart', count: 2 },
      { key: '2', service: 'cart', instance: undefined, endpoint: 'POST /cart', count: 1 },
      { key: '3', service: 'postgresql', instance: undefined, endpoint: 'SELECT', count: 1 },
      { key: '4', service: 'orders', instance: undefined, endpoint: 'publish', count: 1 },
      { key: '5', service: 'worker', instance: undefined, endpoint: 'process', count: 1 },
      { key: '6', service: 'worker', instance: undefined, endpoint: 'handle', count: 1 },
      { key: '7', service: 'mailer', instance: undefined, endpoint: 'mail', count: 1 },
    ]);
    // Each endpoint of worker has an edge of its own: the message, and then the synchronous call.
    expect(graph.edges.filter(edge => edge.to === '5' || edge.to === '6')).toEqual([
      { from: '0', to: '5', isNonBlocking: true, hasError: false },
      { from: '0', to: '6', isNonBlocking: false, hasError: false },
    ]);
  });

  it('with the split by instance has a vertex for each instance, and no instance where none is reported', () => {
    const graph = graphOf(trace, 'graph-by-service-and-instance');

    expect(identitiesOf(graph).slice(0, 4)).toEqual([
      { key: '0', service: 'frontend', instance: undefined, endpoint: undefined, count: 1 },
      { key: '1', service: 'cart', instance: 'i-1', endpoint: undefined, count: 1 },
      { key: '2', service: 'cart', instance: 'i-2', endpoint: undefined, count: 1 },
      { key: '3', service: 'cart', instance: undefined, endpoint: undefined, count: 1 },
    ]);
  });

  it('with the split by instance at the Endpoint level has the instance and the endpoint', () => {
    const graph = graphOf(trace, 'graph-by-endpoint-and-instance');

    expect(identitiesOf(graph)[1]).toEqual({
      key: '1',
      service: 'cart',
      instance: 'i-1',
      endpoint: 'GET /cart',
      count: 1,
    });
  });

  it('shows the names that the trace loader gives to a span without a service and without a name', () => {
    const unnamedTrace = traceOfSpans([{ id: 'a1', name: '', kind: 'server', start: 0, end: 10 }]);

    const graph = graphOf(unnamedTrace, 'graph-by-endpoint');

    expect(identitiesOf(graph)).toEqual([
      { key: '0', service: 'unknown-service', instance: undefined, endpoint: 'no-name', count: 1 },
    ]);
  });

  describe('failed visits', () => {
    // The number of failed visits of each node, and whether the edge into the node has a failed hop.
    function failuresOf(graph: TVisitNodeGraph) {
      return graph.vertices.map(({ key, data: { service, count, errors } }) => ({
        service,
        count,
        errors,
        hasErrorOnEdge: graph.edges.find(edge => edge.to === key)?.hasError,
      }));
    }

    it('counts the failed visits of a node, and marks the edge on which one of two hops failed', () => {
      const trace = traceOfSpans([
        { id: 'f1', service: 'frontend', name: 'GET /', kind: 'server', start: 0, end: 100 },
        { id: 'c1', parent: 'f1', service: 'cart', name: 'GET /cart', kind: 'server', start: 10, end: 20 },
        {
          id: 'c2',
          parent: 'f1',
          service: 'cart',
          name: 'GET /cart',
          kind: 'server',
          start: 30,
          end: 40,
          hasError: true,
        },
        { id: 'b1', parent: 'f1', service: 'billing', name: 'charge', kind: 'server', start: 50, end: 60 },
      ]);

      expect(failuresOf(graphOf(trace, 'graph-by-service'))).toEqual([
        { service: 'frontend', count: 1, errors: 0, hasErrorOnEdge: undefined },
        { service: 'cart', count: 2, errors: 1, hasErrorOnEdge: true },
        { service: 'billing', count: 1, errors: 0, hasErrorOnEdge: false },
      ]);
    });

    it('counts a visit whose CLIENT or PRODUCER caller span failed, whatever the callee reports', () => {
      const trace = traceOfSpans([
        { id: 'f1', service: 'frontend', name: 'GET /', kind: 'server', start: 0, end: 100 },
        // The callee reports no spans.
        {
          id: 'f2',
          parent: 'f1',
          service: 'frontend',
          name: 'SELECT',
          kind: 'client',
          start: 10,
          end: 20,
          attributes: { 'db.system': 'postgresql' },
          hasError: true,
        },
        // The callee completed the call without an error.
        {
          id: 'f3',
          parent: 'f1',
          service: 'frontend',
          name: 'reserve',
          kind: 'client',
          start: 30,
          end: 40,
          hasError: true,
        },
        { id: 'e1', parent: 'f3', service: 'inventory', name: 'reserve', kind: 'server', start: 31, end: 39 },
        {
          id: 'f4',
          parent: 'f1',
          service: 'frontend',
          name: 'publish',
          kind: 'producer',
          start: 50,
          end: 55,
          hasError: true,
        },
        { id: 'd1', parent: 'f4', service: 'mailer', name: 'mail', kind: 'consumer', start: 60, end: 70 },
        // A caller span that is not a CLIENT or PRODUCER span fails no visit.
        {
          id: 'f5',
          parent: 'f1',
          service: 'frontend',
          name: 'audit',
          kind: 'internal',
          start: 80,
          end: 90,
          hasError: true,
        },
        { id: 'a1', parent: 'f5', service: 'audit-log', name: 'append', kind: 'server', start: 81, end: 89 },
      ]);

      const graph = graphOf(trace, 'graph-by-service');

      expect(failuresOf(graph)).toEqual([
        { service: 'frontend', count: 1, errors: 0, hasErrorOnEdge: undefined },
        { service: 'postgresql', count: 1, errors: 1, hasErrorOnEdge: true },
        { service: 'inventory', count: 1, errors: 1, hasErrorOnEdge: true },
        { service: 'mailer', count: 1, errors: 1, hasErrorOnEdge: true },
        { service: 'audit-log', count: 1, errors: 0, hasErrorOnEdge: false },
      ]);
      expect(graph.vertices[1].data.isSynthetic).toBe(true);
      // The failed message keeps its dash.
      expect(graph.edges.find(edge => edge.to === '3')).toMatchObject({
        isNonBlocking: true,
        hasError: true,
      });
    });

    it('counts a failed visit that has no caller, which has no edge', () => {
      const trace = traceOfSpans([
        { id: 'f1', service: 'frontend', name: 'GET /', kind: 'server', start: 0, end: 10, hasError: true },
      ]);

      const graph = graphOf(trace, 'graph-by-service');

      expect(failuresOf(graph)).toEqual([
        { service: 'frontend', count: 1, errors: 1, hasErrorOnEdge: undefined },
      ]);
      expect(graph.edges).toEqual([]);
    });
  });

  it('gives a zero share to a node of a trace without a duration', () => {
    const instantTrace = traceOfSpans([
      { id: 'a1', service: 'frontend', name: 'GET /', kind: 'server', start: 0, end: 0 },
    ]);

    const [vertex] = graphOf(instantTrace, 'graph-by-service').vertices;

    expect(vertex.data).toMatchObject({ duration: 0, percentOfTrace: 0, percentSelfTime: 0 });
  });
});

describe('hopStatisticsLabel', () => {
  it.each([
    [1, 0, undefined],
    [2, 0, '×2'],
    [3, 1, '×3 · 1 err'],
    [3, 3, '×3 · 3 err'],
    [1, 1, '1 err'],
  ])('for %d hops of which %d failed is %j', (hops, errors, expected) => {
    expect(hopStatisticsLabel({ hops, errors })).toBe(expected);
  });
});

describe('buildVisitNodeGraph for a graph with combined nodes', () => {
  // frontend calls cart twice and billing once, billing calls cart once and that call fails, and cart
  // calls frontend back once.
  const trace = traceOfSpans([
    { id: 'f1', service: 'frontend', name: 'GET /', kind: 'server', start: 0, end: 100 },
    { id: 'c1', parent: 'f1', service: 'cart', name: 'GET /cart', kind: 'server', start: 10, end: 30 },
    { id: 'f2', parent: 'c1', service: 'frontend', name: 'GET /user', kind: 'server', start: 15, end: 25 },
    { id: 'c2', parent: 'f1', service: 'cart', name: 'GET /cart', kind: 'server', start: 40, end: 50 },
    { id: 'b1', parent: 'f1', service: 'billing', name: 'charge', kind: 'server', start: 60, end: 90 },
    {
      id: 'c3',
      parent: 'b1',
      service: 'cart',
      name: 'GET /cart',
      kind: 'server',
      start: 70,
      end: 80,
      hasError: true,
    },
  ]);
  const graph = combinedGraphOf(trace);

  it('has one vertex for each service, with the statistics of the combined node', () => {
    expect(
      graph.vertices.map(({ key, data: { service, count, errors, duration } }) => ({
        key,
        service,
        count,
        errors,
        duration,
      }))
    ).toEqual([
      // The inner visit to frontend runs inside the outer one.
      { key: '0', service: 'frontend', count: 2, errors: 0, duration: 100000 },
      { key: '1', service: 'cart', count: 3, errors: 1, duration: 40000 },
      { key: '2', service: 'billing', count: 1, errors: 0, duration: 30000 },
    ]);
  });

  it('has one edge for each pair of caller and callee, with the label of its hops', () => {
    expect(graph.edges).toEqual([
      { from: '0', to: '1', isNonBlocking: false, hasError: false, label: '×2' },
      { from: '1', to: '0', isNonBlocking: false, hasError: false, label: undefined },
      { from: '0', to: '2', isNonBlocking: false, hasError: false, label: undefined },
      { from: '2', to: '1', isNonBlocking: false, hasError: true, label: '1 err' },
    ]);
  });

  it('lists the spans of every visit of a combined node', () => {
    expect(graph.vertices[1].data.spans.map(span => span.spanID.slice(-2))).toEqual(['c1', 'c2', 'c3']);
    expect(graph.vertices[1].data.visitIndexes).toEqual([1, 3, 5]);
  });

  it('has an edge from a vertex to itself for a call between two instances of one service', () => {
    const selfCallGraph = combinedGraphOf(
      traceOfSpans([
        { id: 'a1', service: 'cart', instance: 'i-1', name: 'GET /cart', kind: 'server', start: 0, end: 10 },
        {
          id: 'a2',
          parent: 'a1',
          service: 'cart',
          instance: 'i-2',
          name: 'sync',
          kind: 'consumer',
          start: 2,
          end: 5,
        },
        {
          id: 'a3',
          parent: 'a1',
          service: 'cart',
          instance: 'i-3',
          name: 'sync',
          kind: 'consumer',
          start: 6,
          end: 9,
        },
      ])
    );

    expect(selfCallGraph.vertices).toHaveLength(1);
    expect(selfCallGraph.edges).toEqual([
      { from: '0', to: '0', isNonBlocking: true, hasError: false, label: '×2' },
    ]);
  });

  it('draws solid an edge on which one hop is a call and another hop is a message', () => {
    const mixedHopsGraph = combinedGraphOf(
      traceOfSpans([
        { id: 'f1', service: 'frontend', name: 'GET /', kind: 'server', start: 0, end: 100 },
        { id: 'e1', parent: 'f1', service: 'worker', name: 'run', kind: 'server', start: 10, end: 20 },
        { id: 'e2', parent: 'f1', service: 'worker', name: 'job', kind: 'consumer', start: 30, end: 40 },
      ])
    );

    expect(mixedHopsGraph.edges).toEqual([
      { from: '0', to: '1', isNonBlocking: false, hasError: false, label: '×2' },
    ]);
  });

  it('gives no edge a label when it is given no function that labels a link', () => {
    const visits = splitIntoVisits(trace);
    const derivation = derivationByName('graph-by-service');

    const { edges } = buildVisitNodeGraph(
      trace,
      visits,
      buildHopGraph(visits, derivation, { combineRepeatedNodes: true }),
      derivation
    );

    expect(edges.map(edge => edge.label)).toEqual([undefined, undefined, undefined, undefined]);
  });
});

describe('isVisitStartedByMessage', () => {
  const visits = splitIntoVisits(loadLevelsTestTrace());
  const visitTo = (service: string, endpoint: string) =>
    visits.find(visit => visit.service === service && visit.endpoint === endpoint)!;

  it.each([
    ['a visit that starts at a CONSUMER span', 'worker', 'process', true],
    ['a visit that starts at a SERVER span', 'worker', 'handle', false],
    ['a synthetic visit whose caller span is a PRODUCER span', 'orders', 'publish', true],
    ['a synthetic visit whose caller span is a CLIENT span', 'postgresql', 'SELECT', false],
    ['a visit without a caller', 'frontend', 'GET /', false],
  ])('for %s', (_description, service, endpoint, expected) => {
    expect(isVisitStartedByMessage(visitTo(service, endpoint))).toBe(expected);
  });
});
