// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { spanKindWire, statusCodeWire, wireOTLPToTrace } from '../test/materializer-otlp';
import { derivationByName } from './derivations';
import { buildHopGraph } from './hop-graph';
import type { IHopGraph } from './hop-graph';
import { splitIntoVisits } from './visits';
import type { IVisit } from './visits';

type TSpanSpec = {
  id: string;
  parent?: string;
  service: string;
  instance?: string;
  kind?: keyof typeof spanKindWire;
  // Milliseconds from the start of the trace.
  start: number;
  end: number;
  hasError?: boolean;
};

const TRACE_START_NANOS = 1767225600000000000n;
const NANOS_PER_MS = 1000000;
const BY_SERVICE = derivationByName('graph-by-service');

// Each span has a resource of its own, so that two spans of one service can report different instances.
function visitsOf(spans: TSpanSpec[]): IVisit[] {
  const toWireAttributes = (attributes: Record<string, string | undefined>) =>
    Object.entries(attributes)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => ({ key, value: { stringValue: value } }));
  const trace = wireOTLPToTrace({
    resourceSpans: spans.map(span => ({
      resource: {
        attributes: toWireAttributes({ 'service.name': span.service, 'service.instance.id': span.instance }),
      },
      scopeSpans: [
        {
          spans: [
            {
              traceId: '4f5f97da5b4bd9a0ebeddfc55c8f3afe',
              spanId: span.id.padStart(16, '0'),
              parentSpanId: span.parent?.padStart(16, '0'),
              name: span.id,
              kind: spanKindWire[span.kind ?? 'server'],
              startTimeUnixNano: String(TRACE_START_NANOS + BigInt(span.start * NANOS_PER_MS)),
              endTimeUnixNano: String(TRACE_START_NANOS + BigInt(span.end * NANOS_PER_MS)),
              status: span.hasError ? { code: statusCodeWire.error } : {},
            },
          ],
        },
      ],
    })),
  });
  return splitIntoVisits(trace);
}

// The nodes with their keys joined and their times in milliseconds.
function nodeStatisticsOf(graph: IHopGraph) {
  return graph.nodes.map(node => ({
    key: node.key.join('/'),
    count: node.count,
    durationMs: node.duration / NANOS_PER_MS,
    selfTimeMs: node.selfTime / NANOS_PER_MS,
    errors: node.errors,
  }));
}

// The links with the keys of their nodes in place of the indexes.
function linksByKeyOf(graph: IHopGraph) {
  return graph.links.map(link => ({
    caller: graph.nodes[link.callerIndex].key.join('/'),
    callee: graph.nodes[link.calleeIndex].key.join('/'),
    hops: link.hops,
    errors: link.errors,
    visitIndexes: link.visitIndexes,
  }));
}

function combinedDurationsMsOf(spans: TSpanSpec[]): Record<string, number> {
  const graph = buildHopGraph(visitsOf(spans), BY_SERVICE, { combineRepeatedNodes: true });
  return Object.fromEntries(nodeStatisticsOf(graph).map(({ key, durationMs }) => [key, durationMs]));
}

// A calls B directly and through C, and the second visit to B failed.
const DIAMOND_SPANS: TSpanSpec[] = [
  { id: 'a1', service: 'A', start: 0, end: 100 },
  { id: 'b1', parent: 'a1', service: 'B', start: 10, end: 30 },
  { id: 'c1', parent: 'a1', service: 'C', start: 40, end: 90 },
  { id: 'b2', parent: 'c1', service: 'B', start: 50, end: 60, hasError: true },
  { id: 'b3', parent: 'c1', service: 'B', start: 70, end: 75 },
];

describe('the nodes of buildHopGraph', () => {
  const visits = visitsOf(DIAMOND_SPANS);

  it('keeps the visits of two callers apart without combined nodes', () => {
    const { nodes } = buildHopGraph(visits, BY_SERVICE, { combineRepeatedNodes: false });

    expect(nodes.map(({ key, visitIndexes }) => ({ key, visitIndexes }))).toEqual([
      { key: ['A'], visitIndexes: [0] },
      { key: ['B'], visitIndexes: [1] },
      { key: ['C'], visitIndexes: [2] },
      { key: ['B'], visitIndexes: [3, 4] },
    ]);
  });

  it('puts all the visits of one node key into one node with combined nodes', () => {
    const { nodes } = buildHopGraph(visits, BY_SERVICE, { combineRepeatedNodes: true });

    expect(nodes.map(({ key, visitIndexes }) => ({ key, visitIndexes }))).toEqual([
      { key: ['A'], visitIndexes: [0] },
      { key: ['B'], visitIndexes: [1, 3, 4] },
      { key: ['C'], visitIndexes: [2] },
    ]);
  });

  it('adds up the statistics of the visits of a node', () => {
    const { nodes } = buildHopGraph(visits, BY_SERVICE, { combineRepeatedNodes: true });

    expect(nodes[1]).toMatchObject({
      count: 3,
      isSynthetic: false,
      duration: 35 * NANOS_PER_MS,
      selfTime: 35 * NANOS_PER_MS,
      errors: 1,
    });
  });
});

describe('buildHopGraph', () => {
  describe('without combined nodes', () => {
    const visits = visitsOf(DIAMOND_SPANS);
    const graph = buildHopGraph(visits, BY_SERVICE, { combineRepeatedNodes: false });

    it('has one link into each node that has a parent, with the hops that lead to the visits of the node', () => {
      expect(linksByKeyOf(graph)).toEqual([
        { caller: 'A', callee: 'B', hops: 1, errors: 0, visitIndexes: [1] },
        { caller: 'A', callee: 'C', hops: 1, errors: 0, visitIndexes: [2] },
        { caller: 'C', callee: 'B', hops: 2, errors: 1, visitIndexes: [3, 4] },
      ]);
      expect(graph.links.map(link => link.calleeIndex)).toEqual([1, 2, 3]);
    });
  });

  describe('with combined nodes', () => {
    it('has one node for each node key and one link for each pair of caller and callee', () => {
      const graph = buildHopGraph(visitsOf(DIAMOND_SPANS), BY_SERVICE, { combineRepeatedNodes: true });

      expect(nodeStatisticsOf(graph)).toEqual([
        { key: 'A', count: 1, durationMs: 100, selfTimeMs: 30, errors: 0 },
        { key: 'B', count: 3, durationMs: 35, selfTimeMs: 35, errors: 1 },
        { key: 'C', count: 1, durationMs: 50, selfTimeMs: 35, errors: 0 },
      ]);
      expect(linksByKeyOf(graph)).toEqual([
        { caller: 'A', callee: 'B', hops: 1, errors: 0, visitIndexes: [1] },
        { caller: 'A', callee: 'C', hops: 1, errors: 0, visitIndexes: [2] },
        { caller: 'C', callee: 'B', hops: 2, errors: 1, visitIndexes: [3, 4] },
      ]);
    });

    it('gives a service that is reached on one call path the statistics of its merged node', () => {
      const visits = visitsOf(DIAMOND_SPANS);
      const combinedNodes = buildHopGraph(visits, BY_SERVICE, { combineRepeatedNodes: true }).nodes;
      const mergedNodes = buildHopGraph(visits, BY_SERVICE, { combineRepeatedNodes: false }).nodes;

      expect(combinedNodes[0]).toEqual(mergedNodes[0]);
      expect(combinedNodes[2]).toEqual(mergedNodes[2]);
    });

    it('splits the nodes by the key of the derivation', () => {
      const graph = buildHopGraph(
        visitsOf([
          { id: 'a1', service: 'A', instance: 'i-1', start: 0, end: 10 },
          { id: 'a2', parent: 'a1', service: 'A', instance: 'i-2', start: 2, end: 5 },
        ]),
        derivationByName('graph-by-service-and-instance'),
        { combineRepeatedNodes: true }
      );

      expect(nodeStatisticsOf(graph).map(node => node.key)).toEqual(['A/i-1', 'A/i-2']);
      expect(linksByKeyOf(graph)).toMatchObject([{ caller: 'A/i-1', callee: 'A/i-2', hops: 1 }]);
    });

    it('draws a call back up the chain as a cycle of two links', () => {
      const graph = buildHopGraph(
        visitsOf([
          { id: 'a1', service: 'A', start: 0, end: 10 },
          { id: 'b1', parent: 'a1', service: 'B', start: 2, end: 8 },
          { id: 'a2', parent: 'b1', service: 'A', start: 4, end: 6, hasError: true },
        ]),
        BY_SERVICE,
        { combineRepeatedNodes: true }
      );

      // The inner visit to A runs inside the outer one, so its time is counted once.
      expect(nodeStatisticsOf(graph)).toEqual([
        { key: 'A', count: 2, durationMs: 10, selfTimeMs: 6, errors: 1 },
        { key: 'B', count: 1, durationMs: 6, selfTimeMs: 4, errors: 0 },
      ]);
      expect(linksByKeyOf(graph)).toEqual([
        { caller: 'A', callee: 'B', hops: 1, errors: 0, visitIndexes: [1] },
        { caller: 'B', callee: 'A', hops: 1, errors: 1, visitIndexes: [2] },
      ]);
    });

    it('draws a call between two instances of one service as a link from the node to itself', () => {
      const graph = buildHopGraph(
        visitsOf([
          { id: 'a1', service: 'A', instance: 'i-1', start: 0, end: 10 },
          { id: 'a2', parent: 'a1', service: 'A', instance: 'i-2', start: 2, end: 5 },
          { id: 'a3', parent: 'a1', service: 'A', instance: 'i-3', start: 6, end: 9, hasError: true },
        ]),
        BY_SERVICE,
        { combineRepeatedNodes: true }
      );

      expect(nodeStatisticsOf(graph)).toEqual([
        { key: 'A', count: 3, durationMs: 10, selfTimeMs: 10, errors: 1 },
      ]);
      expect(linksByKeyOf(graph)).toEqual([
        { caller: 'A', callee: 'A', hops: 2, errors: 1, visitIndexes: [1, 2] },
      ]);
    });

    describe('the time of a combined node', () => {
      it('counts once the time of a visit that runs inside an ancestor visit of the same node', () => {
        expect(
          combinedDurationsMsOf([
            { id: 'a1', service: 'A', start: 0, end: 10 },
            { id: 'b1', parent: 'a1', service: 'B', start: 2, end: 8 },
            { id: 'a2', parent: 'b1', service: 'A', start: 4, end: 6 },
          ])
        ).toEqual({ A: 10, B: 6 });
      });

      it('adds the time of a visit that a message started after its ancestor visit ended', () => {
        expect(
          combinedDurationsMsOf([
            { id: 'a1', service: 'A', start: 0, end: 10 },
            { id: 'b1', parent: 'a1', service: 'B', kind: 'consumer', start: 12, end: 30 },
            { id: 'a2', parent: 'b1', service: 'A', start: 20, end: 25 },
          ])
        ).toEqual({ A: 15, B: 18 });
      });

      it('adds the part of a visit that lies outside its ancestor visit', () => {
        // The clock of the inner visit runs 4ms ahead of the clock of the outer one.
        expect(
          combinedDurationsMsOf([
            { id: 'a1', service: 'A', start: 0, end: 10 },
            { id: 'b1', parent: 'a1', service: 'B', start: 2, end: 9 },
            { id: 'a2', parent: 'b1', service: 'A', start: 8, end: 14 },
          ])
        ).toEqual({ A: 14, B: 7 });
      });

      it('leaves out the parts of a visit that lie in any of its ancestor visits, which do not overlap', () => {
        // Only the part from 10 to 20 of the third visit to A is outside the first two.
        expect(
          combinedDurationsMsOf([
            { id: 'a1', service: 'A', start: 0, end: 10 },
            { id: 'b1', parent: 'a1', service: 'B', kind: 'consumer', start: 20, end: 30 },
            { id: 'a2', parent: 'b1', service: 'A', start: 20, end: 30 },
            { id: 'b2', parent: 'a2', service: 'B', kind: 'consumer', start: 5, end: 25 },
            { id: 'a3', parent: 'b2', service: 'A', start: 5, end: 25 },
          ])
        ).toEqual({ A: 30, B: 25 });
      });

      it('sums in full two visits of which neither is an ancestor of the other', () => {
        expect(
          combinedDurationsMsOf([
            { id: 'a1', service: 'A', start: 0, end: 10 },
            { id: 'b1', parent: 'a1', service: 'B', start: 1, end: 3 },
            { id: 'c1', parent: 'b1', service: 'C', start: 1, end: 3 },
            { id: 'b2', parent: 'a1', service: 'B', start: 2, end: 5 },
            { id: 'c2', parent: 'b2', service: 'C', start: 2, end: 5 },
          ])
        ).toEqual({ A: 10, B: 5, C: 5 });
      });

      it('compares a visit with the ancestor visits of its own tree only', () => {
        expect(
          combinedDurationsMsOf([
            { id: 'a1', service: 'A', start: 0, end: 10 },
            { id: 'b1', parent: 'a1', service: 'B', start: 1, end: 9 },
            { id: 'a2', service: 'A', start: 2, end: 8 },
            { id: 'b2', parent: 'a2', service: 'B', start: 3, end: 7 },
          ])
        ).toEqual({ A: 16, B: 12 });
      });

      it('adds nothing for a visit without a duration', () => {
        expect(
          combinedDurationsMsOf([
            { id: 'a1', service: 'A', start: 5, end: 5 },
            { id: 'b1', parent: 'a1', service: 'B', start: 5, end: 5 },
            { id: 'a2', parent: 'b1', service: 'A', start: 5, end: 5 },
            { id: 'b2', parent: 'a2', service: 'B', start: 5, end: 9 },
          ])
        ).toEqual({ A: 0, B: 4 });
      });

      it('equals the sum that a walk over the ancestors of each visit gives, on a trace of 400 visits', () => {
        // A linear congruential generator, so that the trace is the same in every run.
        let seed = 12345;
        const nextInt = (bound: number) => {
          seed = (seed * 1103515245 + 12345) % 2147483648;
          return seed % bound;
        };
        const spans: TSpanSpec[] = [];
        for (let i = 0; i < 400; i++) {
          const start = nextInt(1000);
          spans.push({
            id: (i + 1).toString(16),
            // Every tenth span has no parent.
            parent: i % 10 === 0 ? undefined : (nextInt(i) + 1).toString(16),
            service: `service-${nextInt(4)}`,
            instance: String(i),
            start,
            end: start + nextInt(300),
          });
        }
        const visits = visitsOf(spans);
        const graph = buildHopGraph(visits, BY_SERVICE, { combineRepeatedNodes: true });

        // Every span is a visit of its own, so the reference is computed from the spans as they are
        // declared above.
        const spanOfId = new Map(spans.map(span => [span.id, span]));
        const parentOf = (span: TSpanSpec) =>
          span.parent === undefined ? undefined : spanOfId.get(span.parent);
        const expectedDurationsMs: Record<string, number> = {};
        spans.forEach(span => {
          let uncoveredMs = 0;
          for (let ms = span.start; ms < span.end; ms++) {
            let isCovered = false;
            for (let ancestor = parentOf(span); ancestor; ancestor = parentOf(ancestor)) {
              isCovered ||= ancestor.service === span.service && ancestor.start <= ms && ms < ancestor.end;
            }
            uncoveredMs += Number(!isCovered);
          }
          expectedDurationsMs[span.service] = (expectedDurationsMs[span.service] ?? 0) + uncoveredMs;
        });

        expect(visits).toHaveLength(spans.length);
        expect(Object.fromEntries(nodeStatisticsOf(graph).map(node => [node.key, node.durationMs]))).toEqual(
          expectedDurationsMs
        );
      });
    });
  });

  describe('the links of the fixtures of RFC 0023', () => {
    const FIXTURES_DIR = path.join(import.meta.dirname, 'synced/fixtures');
    const readFixtureFile = (file: string) => JSON.parse(readFileSync(path.join(FIXTURES_DIR, file), 'utf8'));
    const fixtureNamesWithLinks = readdirSync(FIXTURES_DIR)
      .filter(file => file.endsWith('.expected.json') && readFixtureFile(file).links)
      .map(file => file.replace('.expected.json', ''));
    const inOneOrder = (links: { caller: string[]; callee: string[] }[]) =>
      [...links].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

    it.each(fixtureNamesWithLinks)('%s: the combined graph by service has the links of the fixture', name => {
      const visits = splitIntoVisits(wireOTLPToTrace(readFixtureFile(`${name}.otlp.json`)));

      const { nodes, links } = buildHopGraph(visits, BY_SERVICE, { combineRepeatedNodes: true });

      expect(
        inOneOrder(
          links.map(link => ({
            caller: [...nodes[link.callerIndex].key],
            callee: [...nodes[link.calleeIndex].key],
            hops: link.hops,
          }))
        )
      ).toEqual(inOneOrder(readFixtureFile(`${name}.expected.json`).links));
    });

    it('finds at least one fixture that has links', () => {
      expect(fixtureNamesWithLinks).not.toHaveLength(0);
    });
  });
});
