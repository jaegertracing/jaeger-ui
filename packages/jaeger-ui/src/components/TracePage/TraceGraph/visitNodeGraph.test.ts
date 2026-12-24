// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { loadLevelsTestTrace, traceOfSpans } from './levelsTestTrace';
import { buildVisitNodeGraph, isVisitStartedByMessage, type TVisitNodeGraph } from './visitNodeGraph';
import { derivationByName } from '../../../model/service-hops/derivations';
import { mergeVisits } from '../../../model/service-hops/merged-nodes';
import { splitIntoVisits } from '../../../model/service-hops/visits';
import type { IOtelTrace } from '../../../types/otel';

function graphOf(trace: IOtelTrace, derivationName: string): TVisitNodeGraph {
  const visits = splitIntoVisits(trace);
  const derivation = derivationByName(derivationName);
  return buildVisitNodeGraph(trace, visits, mergeVisits(visits, derivation), derivation);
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
        { from: '0', to: '1', isNonBlocking: false },
        { from: '0', to: '2', isNonBlocking: false },
        // The callee reported no spans, and the caller span is a PRODUCER span.
        { from: '0', to: '3', isNonBlocking: true },
        // One hop to worker is a message and the other is a synchronous call.
        { from: '0', to: '4', isNonBlocking: false },
        { from: '0', to: '5', isNonBlocking: true },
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
      { from: '0', to: '5', isNonBlocking: true },
      { from: '0', to: '6', isNonBlocking: false },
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

  it('gives a zero share to a node of a trace without a duration', () => {
    const instantTrace = traceOfSpans([
      { id: 'a1', service: 'frontend', name: 'GET /', kind: 'server', start: 0, end: 0 },
    ]);

    const [vertex] = graphOf(instantTrace, 'graph-by-service').vertices;

    expect(vertex.data).toMatchObject({ duration: 0, percentOfTrace: 0, percentSelfTime: 0 });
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
