// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { wireOTLPToTrace } from '../test/materializer-otlp';
import { traceOfSpans } from '../test/traceOfSpans';
import { derivationByName } from './derivations';
import { mergeServiceNodes } from './merged-nodes';
import type { IMergedNode } from './merged-nodes';
import { splitIntoServiceNodes } from './service-nodes';
import type { IServiceNode } from './service-nodes';

type TSpanSpecs = Parameters<typeof traceOfSpans>[0];

const NANOS_PER_MS = 1000000;
const BY_SERVICE = derivationByName('graph-by-service');

function serviceNodesOf(spans: TSpanSpecs): IServiceNode[] {
  return splitIntoServiceNodes(traceOfSpans(spans));
}

// The nodes with their keys joined and their statistics in milliseconds.
function nodeStatisticsOf(nodes: IMergedNode[]) {
  return nodes.map(node => ({
    key: node.key.join('/'),
    count: node.serviceNodeIndexes.length,
    durationMs: Number(node.duration) / NANOS_PER_MS,
    selfTimeMs: Number(node.selfTime) / NANOS_PER_MS,
    errors: node.errors,
  }));
}

// The links of the nodes, with the keys of their nodes in place of the indexes, sorted by caller and callee.
function linksByKeyOf(nodes: IMergedNode[]) {
  const links = nodes.flatMap(node =>
    node.incomingLinks.map(link => ({
      caller: nodes[link.callerIndex].key.join('/'),
      callee: node.key.join('/'),
      errors: link.errors,
      calleeServiceNodeIndexes: link.calleeServiceNodeIndexes,
    }))
  );
  return links.sort((a, b) => `${a.caller} ${a.callee}`.localeCompare(`${b.caller} ${b.callee}`));
}

function combinedDurationsMsOf(spans: TSpanSpecs): Record<string, number> {
  const nodes = mergeServiceNodes(serviceNodesOf(spans), BY_SERVICE, { combineRepeatedNodes: true });
  return Object.fromEntries(nodeStatisticsOf(nodes).map(({ key, durationMs }) => [key, durationMs]));
}

// A calls B directly and through C, and the second call to B failed.
const DIAMOND_SPANS: TSpanSpecs = [
  { id: 'a1', service: 'A', start: 0, end: 100 },
  { id: 'b1', parent: 'a1', service: 'B', start: 10, end: 30 },
  { id: 'c1', parent: 'a1', service: 'C', start: 40, end: 90 },
  { id: 'b2', parent: 'c1', service: 'B', start: 50, end: 60, hasError: true },
  { id: 'b3', parent: 'c1', service: 'B', start: 70, end: 75 },
];

describe('the nodes of mergeServiceNodes with combineRepeatedNodes', () => {
  const serviceNodes = serviceNodesOf(DIAMOND_SPANS);

  it('splits the nodes by the key of the derivation', () => {
    const nodes = mergeServiceNodes(
      serviceNodesOf([
        { id: 'a1', service: 'A', instance: 'i-1', start: 0, end: 10 },
        { id: 'a2', parent: 'a1', service: 'A', instance: 'i-2', start: 2, end: 5 },
      ]),
      derivationByName('graph-by-service-and-instance'),
      { combineRepeatedNodes: true }
    );

    expect(nodeStatisticsOf(nodes).map(node => node.key)).toEqual(['A/i-1', 'A/i-2']);
    expect(linksByKeyOf(nodes)).toMatchObject([
      { caller: 'A/i-1', callee: 'A/i-2', calleeServiceNodeIndexes: [1] },
    ]);
  });

  it('draws a call back up the chain as a cycle of two links', () => {
    const nodes = mergeServiceNodes(
      serviceNodesOf([
        { id: 'a1', service: 'A', start: 0, end: 10 },
        { id: 'b1', parent: 'a1', service: 'B', start: 2, end: 8 },
        { id: 'a2', parent: 'b1', service: 'A', start: 4, end: 6, hasError: true },
      ]),
      BY_SERVICE,
      { combineRepeatedNodes: true }
    );

    // The inner service node of A runs inside the outer one, so its time is counted once.
    expect(nodeStatisticsOf(nodes)).toEqual([
      { key: 'A', count: 2, durationMs: 10, selfTimeMs: 6, errors: 1 },
      { key: 'B', count: 1, durationMs: 6, selfTimeMs: 4, errors: 0 },
    ]);
    expect(linksByKeyOf(nodes)).toEqual([
      { caller: 'A', callee: 'B', errors: 0, calleeServiceNodeIndexes: [1] },
      { caller: 'B', callee: 'A', errors: 1, calleeServiceNodeIndexes: [2] },
    ]);
  });

  it('draws a call between two instances of one service as a link from the node to itself', () => {
    const nodes = mergeServiceNodes(
      serviceNodesOf([
        { id: 'a1', service: 'A', instance: 'i-1', start: 0, end: 10 },
        { id: 'a2', parent: 'a1', service: 'A', instance: 'i-2', start: 2, end: 5 },
        { id: 'a3', parent: 'a1', service: 'A', instance: 'i-3', start: 6, end: 9, hasError: true },
      ]),
      BY_SERVICE,
      { combineRepeatedNodes: true }
    );

    expect(nodeStatisticsOf(nodes)).toEqual([
      { key: 'A', count: 3, durationMs: 10, selfTimeMs: 10, errors: 1 },
    ]);
    expect(linksByKeyOf(nodes)).toEqual([
      { caller: 'A', callee: 'A', errors: 1, calleeServiceNodeIndexes: [1, 2] },
    ]);
  });

  it('has one node for each caller of a service and one link into each node when repeated nodes are not combined', () => {
    const nodes = mergeServiceNodes(serviceNodes, BY_SERVICE, { combineRepeatedNodes: false });

    expect(nodes.map(({ key, serviceNodeIndexes }) => ({ key, serviceNodeIndexes }))).toEqual([
      { key: ['A'], serviceNodeIndexes: [0] },
      { key: ['B'], serviceNodeIndexes: [1] },
      { key: ['C'], serviceNodeIndexes: [2] },
      { key: ['B'], serviceNodeIndexes: [3, 4] },
    ]);
    expect(linksByKeyOf(nodes)).toEqual([
      { caller: 'A', callee: 'B', errors: 0, calleeServiceNodeIndexes: [1] },
      { caller: 'A', callee: 'C', errors: 0, calleeServiceNodeIndexes: [2] },
      { caller: 'C', callee: 'B', errors: 1, calleeServiceNodeIndexes: [3, 4] },
    ]);
  });

  it('has one node for each node key and one link for each pair of caller and callee when repeated nodes are combined', () => {
    const nodes = mergeServiceNodes(serviceNodes, BY_SERVICE, { combineRepeatedNodes: true });

    expect(nodeStatisticsOf(nodes)).toEqual([
      { key: 'A', count: 1, durationMs: 100, selfTimeMs: 30, errors: 0 },
      { key: 'B', count: 3, durationMs: 35, selfTimeMs: 35, errors: 1 },
      { key: 'C', count: 1, durationMs: 50, selfTimeMs: 35, errors: 0 },
    ]);
    expect(linksByKeyOf(nodes)).toEqual([
      { caller: 'A', callee: 'B', errors: 0, calleeServiceNodeIndexes: [1] },
      { caller: 'A', callee: 'C', errors: 0, calleeServiceNodeIndexes: [2] },
      { caller: 'C', callee: 'B', errors: 1, calleeServiceNodeIndexes: [3, 4] },
    ]);
  });

  describe('the time of a combined node', () => {
    it('adds the part of a service node that lies outside its ancestor service node', () => {
      // The clock of the inner service node runs 4ms ahead of the clock of the outer one.
      expect(
        combinedDurationsMsOf([
          { id: 'a1', service: 'A', start: 0, end: 10 },
          { id: 'b1', parent: 'a1', service: 'B', start: 2, end: 9 },
          { id: 'a2', parent: 'b1', service: 'A', start: 8, end: 14 },
        ])
      ).toEqual({ A: 14, B: 7 });
    });

    it('leaves out the parts of a service node that lie in any of its ancestor service nodes, which do not overlap', () => {
      // Only the part from 10 to 20 of the third service node of A is outside the first two.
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

    it('sums in full two service nodes of which neither is an ancestor of the other', () => {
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

    it('equals the sum that a walk over the ancestors of each service node gives, on a trace of 400 service nodes', () => {
      // A linear congruential generator, so that the trace is the same in every run.
      let seed = 12345;
      const nextInt = (bound: number) => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed % bound;
      };
      const spans: (TSpanSpecs[number] & { service: string; start: number })[] = [];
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
      const serviceNodes = serviceNodesOf(spans);
      const nodes = mergeServiceNodes(serviceNodes, BY_SERVICE, { combineRepeatedNodes: true });

      // Every span is a service node of its own, so the reference is computed from the spans as they are
      // declared above.
      const spanOfId = new Map(spans.map(span => [span.id, span]));
      const parentOf = (span: (typeof spans)[number]) =>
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

      expect(serviceNodes).toHaveLength(spans.length);
      expect(Object.fromEntries(nodeStatisticsOf(nodes).map(node => [node.key, node.durationMs]))).toEqual(
        expectedDurationsMs
      );
    });
  });

  describe('the links of the synced fixtures', () => {
    const FIXTURES_DIR = path.join(import.meta.dirname, 'synced/fixtures');
    const readFixtureFile = (file: string) => JSON.parse(readFileSync(path.join(FIXTURES_DIR, file), 'utf8'));
    const fixtureNamesWithLinks = readdirSync(FIXTURES_DIR)
      .filter(file => file.endsWith('.expected.json') && readFixtureFile(file).links)
      .map(file => file.replace('.expected.json', ''));
    const sortedLinks = (links: { caller: string[]; callee: string[] }[]) =>
      [...links].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

    it.each(fixtureNamesWithLinks)('%s: the combined graph by service has the links of the fixture', name => {
      const serviceNodes = splitIntoServiceNodes(wireOTLPToTrace(readFixtureFile(`${name}.otlp.json`)));

      const nodes = mergeServiceNodes(serviceNodes, BY_SERVICE, { combineRepeatedNodes: true });

      expect(
        sortedLinks(
          nodes.flatMap(node =>
            node.incomingLinks.map(link => ({
              caller: [...nodes[link.callerIndex].key],
              callee: [...node.key],
              hops: link.calleeServiceNodeIndexes.length,
            }))
          )
        )
      ).toEqual(sortedLinks(readFixtureFile(`${name}.expected.json`).links));
    });

    it('finds at least one fixture that has links', () => {
      expect(fixtureNamesWithLinks).not.toHaveLength(0);
    });
  });
});
