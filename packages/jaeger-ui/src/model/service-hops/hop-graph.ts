// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import type { Nanoseconds } from '../../types/units';
import { CoverageTree } from './coverage-tree';
import { nodeKey } from './derivations';
import type { IDerivation, TNodeKey } from './derivations';
import { spanInterval, timingSpanOf } from './visits';
import type { IVisit } from './visits';

// A node stands for a group of visits: a merged node, or a combined node.
export interface IGraphNode {
  key: TNodeKey;
  // The number of visits.
  count: number;
  // The indexes, in the array of visits, of the visits that the node stands for.
  visitIndexes: number[];
  // True when every visit is synthetic.
  isSynthetic: boolean;
  // The sum of the durations of the visits. In a combined graph, the time that a visit shares
  // with an ancestor visit in the same node is counted once.
  duration: Nanoseconds;
  // The sums over the visits.
  selfTime: Nanoseconds;
  errors: number;
}

// A link is the hops that lead from the visits of one node of a graph to the visits of another
// node, or of the same node. RFC 0023 of the jaeger repository calls the hops between two
// services a "dependency link".
export interface INodeLink {
  // The indexes of the two nodes in the array of nodes of the graph.
  callerIndex: number;
  calleeIndex: number;
  // The number of hops.
  hops: number;
  // The number of hops that failed.
  errors: number;
  // The indexes, in the array of visits, of the visits that the hops lead to.
  visitIndexes: ReadonlyArray<number>;
}

// A hop graph is the nodes that stand for groups of visits and the links between them, each link
// a set of hops. The nodes are in the order of their first visits, and the links in the order of
// their first hops.
export interface IHopGraph {
  nodes: IGraphNode[];
  links: INodeLink[];
}

// groupVisits is the one place that groups visits into nodes and adds up the statistics of each
// node. The buildHopGraph function replaces the duration of a combined node. Two visits are in
// one node when their node keys are equal and, unless `combineRepeatedNodes` is true, their
// parent visits are in one node or both have no parent visit. `visits` is the result of
// splitIntoVisits.
function groupVisits(
  visits: ReadonlyArray<IVisit>,
  derivation: IDerivation,
  combineRepeatedNodes: boolean
): { nodes: IGraphNode[]; nodeIndexOfVisit: number[] } {
  const nodes: IGraphNode[] = [];
  const nodeIndexOfIdentity = new Map<string, number>();
  // visits lists a visit after its parent, so the node of the parent is known.
  const nodeIndexOfVisit: number[] = [];
  for (const [visitIndex, visit] of visits.entries()) {
    const key = nodeKey(visit, derivation);
    const parentNodeIndex =
      !combineRepeatedNodes && visit.parentIndex !== undefined
        ? nodeIndexOfVisit[visit.parentIndex]
        : undefined;
    const identity = JSON.stringify([parentNodeIndex, key]);
    let nodeIndex = nodeIndexOfIdentity.get(identity);
    if (nodeIndex === undefined) {
      nodeIndex = nodes.length;
      nodeIndexOfIdentity.set(identity, nodeIndex);
      nodes.push({
        key,
        count: 0,
        visitIndexes: [],
        isSynthetic: true,
        duration: 0 as Nanoseconds,
        selfTime: 0 as Nanoseconds,
        errors: 0,
      });
    }
    nodeIndexOfVisit.push(nodeIndex);
    const node = nodes[nodeIndex];
    node.count++;
    node.visitIndexes.push(visitIndex);
    node.isSynthetic &&= visit.isSynthetic;
    node.duration = (node.duration + visit.duration) as Nanoseconds;
    node.selfTime = (node.selfTime + visit.selfTime) as Nanoseconds;
    node.errors += Number(visit.hasError);
  }
  return { nodes, nodeIndexOfVisit };
}

// combinedDurations returns the time of each combined node: the sum, over its visits, of the
// part of the interval of each visit that lies outside the intervals of its ancestor visits in
// the same node (RFC 0010 of the jaeger-ui repository). `nodeIndexOfVisit` gives the combined
// node of each visit. `visits` is the result of splitIntoVisits, which lists the visits depth
// first.
function combinedDurations(
  visits: ReadonlyArray<IVisit>,
  nodeIndexOfVisit: ReadonlyArray<number>,
  nodeCount: number
): Nanoseconds[] {
  const intervals = visits.map(visit => spanInterval(timingSpanOf(visit)));
  const visitCountOfNode = new Int32Array(nodeCount);
  nodeIndexOfVisit.forEach(nodeIndex => visitCountOfNode[nodeIndex]++);

  // A node of one visit has no ancestor visit to compare with, so it gets no tree.
  const pointsOfNode = Array.from(visitCountOfNode, count =>
    count > 1 ? new BigInt64Array(2 * count) : null
  );
  const pointCountOfNode = new Int32Array(nodeCount);
  intervals.forEach(({ start, end }, visitIndex) => {
    const nodeIndex = nodeIndexOfVisit[visitIndex];
    const points = pointsOfNode[nodeIndex];
    if (points) {
      points[pointCountOfNode[nodeIndex]++] = start;
      points[pointCountOfNode[nodeIndex]++] = end;
    }
  });
  const treeOfNode = pointsOfNode.map(points => points && new CoverageTree(points));

  const durations: number[] = Array.from({ length: nodeCount }, () => 0);
  const startPointIndexOfVisit = new Int32Array(visits.length);
  const endPointIndexOfVisit = new Int32Array(visits.length);
  // The visits on the path from a visit without a parent to the current visit. The trees hold
  // the intervals of these visits and of no other.
  const pathVisitIndexes: number[] = [];
  visits.forEach((visit, visitIndex) => {
    while (pathVisitIndexes.length > 0 && pathVisitIndexes.at(-1) !== visit.parentIndex) {
      const leftVisitIndex = pathVisitIndexes.pop()!;
      treeOfNode[nodeIndexOfVisit[leftVisitIndex]]?.changeHeldIntervals(
        startPointIndexOfVisit[leftVisitIndex],
        endPointIndexOfVisit[leftVisitIndex],
        -1
      );
    }
    pathVisitIndexes.push(visitIndex);
    const nodeIndex = nodeIndexOfVisit[visitIndex];
    const tree = treeOfNode[nodeIndex];
    if (!tree) {
      durations[nodeIndex] = visit.duration;
      return;
    }
    const startPointIndex = tree.indexOfPoint(intervals[visitIndex].start);
    const endPointIndex = tree.indexOfPoint(intervals[visitIndex].end);
    startPointIndexOfVisit[visitIndex] = startPointIndex;
    endPointIndexOfVisit[visitIndex] = endPointIndex;
    durations[nodeIndex] += visit.duration - tree.coveredLength(startPointIndex, endPointIndex);
    tree.changeHeldIntervals(startPointIndex, endPointIndex, 1);
  });
  return durations as Nanoseconds[];
}

// linksBetweenNodes returns one link for each pair of nodes between whose visits a hop leads.
function linksBetweenNodes(
  visits: ReadonlyArray<IVisit>,
  nodeIndexOfVisit: ReadonlyArray<number>,
  nodeCount: number
): INodeLink[] {
  const links: (INodeLink & { visitIndexes: number[] })[] = [];
  const linkIndexOfNodePair = new Map<number, number>();
  visits.forEach((visit, visitIndex) => {
    if (visit.parentIndex === undefined) return;
    const callerIndex = nodeIndexOfVisit[visit.parentIndex];
    const calleeIndex = nodeIndexOfVisit[visitIndex];
    const nodePair = callerIndex * nodeCount + calleeIndex;
    let linkIndex = linkIndexOfNodePair.get(nodePair);
    if (linkIndex === undefined) {
      linkIndex = links.length;
      linkIndexOfNodePair.set(nodePair, linkIndex);
      links.push({ callerIndex, calleeIndex, hops: 0, errors: 0, visitIndexes: [] });
    }
    const link = links[linkIndex];
    link.hops++;
    // A hop fails when the visit that it leads to fails.
    link.errors += Number(visit.hasError);
    link.visitIndexes.push(visitIndex);
  });
  return links;
}

// buildHopGraph returns the merged nodes of RFC 0023 of the jaeger repository with one link
// into each node that has a parent, or, when `combineRepeatedNodes` is true, the combined graph
// of RFC 0010 of the jaeger-ui repository: one node for all the visits that have one node key,
// and one link for each pair of caller and callee. `visits` is the result of splitIntoVisits.
export function buildHopGraph(
  visits: ReadonlyArray<IVisit>,
  derivation: IDerivation,
  { combineRepeatedNodes }: { combineRepeatedNodes: boolean }
): IHopGraph {
  const { nodes, nodeIndexOfVisit } = groupVisits(visits, derivation, combineRepeatedNodes);
  if (combineRepeatedNodes) {
    combinedDurations(visits, nodeIndexOfVisit, nodes.length).forEach((duration, nodeIndex) => {
      nodes[nodeIndex].duration = duration;
    });
  }
  return { nodes, links: linksBetweenNodes(visits, nodeIndexOfVisit, nodes.length) };
}
