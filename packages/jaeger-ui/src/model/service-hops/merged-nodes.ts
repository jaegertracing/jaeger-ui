// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import type { Nanoseconds } from '../../types/units';
import { CoverageTree } from './coverage-tree';
import { nodeKey } from './derivations';
import type { IDerivation, TNodeKey } from './derivations';
import { spanInterval, timingSpanOf } from './service-nodes';
import type { IServiceNode } from './service-nodes';

// A merged node stands for the service nodes with equal node keys that either have parents in one
// merged node or all have no parent. In a combined graph, a merged node stands for all the service
// nodes that have one node key.
export interface IMergedNode {
  key: TNodeKey;
  // The indexes, in the array given to mergeServiceNodes, of the service nodes that the node stands for.
  serviceNodeIndexes: number[];
  // True when every service node is synthetic.
  isSynthetic: boolean;
  // The sum over the service nodes. In a combined graph, the time that a service node shares with an
  // ancestor service node in the same merged node is counted once.
  duration: Nanoseconds;
  // The sum over the service nodes.
  selfTime: Nanoseconds;
  // The number of service nodes that have an error.
  errors: number;
  // The links from the nodes that call this node: one link for each caller. A node that is not combined
  // has at most one link, from its parent node.
  incomingLinks: IMergedLink[];
}

// A merged link stands for the service hops from the service nodes of one merged node to the service
// nodes of another merged node, which can be the same merged node.
export interface IMergedLink {
  // The index of the calling node in the array that mergeServiceNodes returns.
  callerIndex: number;
  // The number of hops that failed. A hop failed when the service node that it leads to has an error.
  errors: number;
  // The indexes, in the array given to mergeServiceNodes, of the service nodes that the hops lead to: one
  // index for each hop.
  calleeServiceNodeIndexes: number[];
}

export interface IMergeOptions {
  // Whether all the service nodes with one node key form one merged node. Without it, they form one
  // merged node only when their parent service nodes are in one merged node.
  combineRepeatedNodes?: boolean;
}

// mergeServiceNodes is a graph derivation of RFC 0023: the forest of merged nodes, in the order
// of their first service nodes. With combineRepeatedNodes, the nodes are those of the combined graph
// of RFC 0010 of the jaeger-ui repository. serviceNodes is the result of splitIntoServiceNodes.
export function mergeServiceNodes(
  serviceNodes: ReadonlyArray<IServiceNode>,
  derivation: IDerivation,
  { combineRepeatedNodes = false }: IMergeOptions = {}
): IMergedNode[] {
  const mergedNodes: IMergedNode[] = [];
  // The parent merged node and the node key identify a merged node.
  const mergedIndexOfIdentity = new Map<string, number>();
  // serviceNodes lists a service node after its parent, so the merged node of the parent is known.
  const mergedIndexOfServiceNode: number[] = [];
  for (const [serviceNodeIndex, serviceNode] of serviceNodes.entries()) {
    const key = nodeKey(serviceNode, derivation);
    const parentIndex =
      !combineRepeatedNodes && serviceNode.parentIndex !== undefined
        ? mergedIndexOfServiceNode[serviceNode.parentIndex]
        : undefined;
    const identity = JSON.stringify([parentIndex, key]);
    let mergedIndex = mergedIndexOfIdentity.get(identity);
    if (mergedIndex === undefined) {
      mergedIndex = mergedNodes.length;
      mergedIndexOfIdentity.set(identity, mergedIndex);
      mergedNodes.push({
        key,
        serviceNodeIndexes: [],
        isSynthetic: true,
        duration: 0n as Nanoseconds,
        selfTime: 0n as Nanoseconds,
        errors: 0,
        incomingLinks: [],
      });
    }
    mergedIndexOfServiceNode.push(mergedIndex);
    const mergedNode = mergedNodes[mergedIndex];
    mergedNode.serviceNodeIndexes.push(serviceNodeIndex);
    mergedNode.isSynthetic &&= serviceNode.isSynthetic;
    mergedNode.duration = (mergedNode.duration + serviceNode.duration) as Nanoseconds;
    mergedNode.selfTime = (mergedNode.selfTime + serviceNode.selfTime) as Nanoseconds;
    mergedNode.errors += Number(serviceNode.hasError);
  }
  if (combineRepeatedNodes) {
    combinedDurations(serviceNodes, mergedIndexOfServiceNode, mergedNodes.length).forEach(
      (duration, nodeIndex) => {
        mergedNodes[nodeIndex].duration = duration;
      }
    );
  }
  addIncomingLinks(serviceNodes, mergedIndexOfServiceNode, mergedNodes);
  return mergedNodes;
}

function addIncomingLinks(
  serviceNodes: ReadonlyArray<IServiceNode>,
  mergedIndexOfServiceNode: ReadonlyArray<number>,
  nodes: IMergedNode[]
): void {
  const linkOfNodePair = new Map<number, IMergedLink>();
  serviceNodes.forEach((serviceNode, serviceNodeIndex) => {
    if (serviceNode.parentIndex === undefined) return;
    const callerIndex = mergedIndexOfServiceNode[serviceNode.parentIndex];
    const calleeIndex = mergedIndexOfServiceNode[serviceNodeIndex];
    const nodePair = callerIndex * nodes.length + calleeIndex;
    let link = linkOfNodePair.get(nodePair);
    if (link === undefined) {
      link = { callerIndex, errors: 0, calleeServiceNodeIndexes: [] };
      linkOfNodePair.set(nodePair, link);
      nodes[calleeIndex].incomingLinks.push(link);
    }
    link.errors += Number(serviceNode.hasError);
    link.calleeServiceNodeIndexes.push(serviceNodeIndex);
  });
}

// combinedDurations returns the duration of each merged node of a combined graph: the sum, over its
// service nodes, of the part of the interval of each service node that lies outside the intervals of
// its ancestor service nodes in the same merged node (RFC 0010 of the jaeger-ui repository).
// mergedIndexOfServiceNode gives the merged node of each service node, and serviceNodes lists the
// service nodes depth first.
function combinedDurations(
  serviceNodes: ReadonlyArray<IServiceNode>,
  mergedIndexOfServiceNode: ReadonlyArray<number>,
  nodeCount: number
): Nanoseconds[] {
  const intervals = serviceNodes.map(serviceNode => spanInterval(timingSpanOf(serviceNode)));
  const serviceNodeCountOfNode = new Int32Array(nodeCount);
  mergedIndexOfServiceNode.forEach(nodeIndex => serviceNodeCountOfNode[nodeIndex]++);

  // A merged node of one service node has no ancestor to compare with, so it gets no tree.
  const pointsOfNode = Array.from(serviceNodeCountOfNode, count =>
    count > 1 ? new BigInt64Array(2 * count) : null
  );
  const pointCountOfNode = new Int32Array(nodeCount);
  intervals.forEach(({ start, end }, serviceNodeIndex) => {
    const nodeIndex = mergedIndexOfServiceNode[serviceNodeIndex];
    const points = pointsOfNode[nodeIndex];
    if (points) {
      points[pointCountOfNode[nodeIndex]++] = start;
      points[pointCountOfNode[nodeIndex]++] = end;
    }
  });
  const treeOfNode = pointsOfNode.map(points => points && new CoverageTree(points));

  const durations: bigint[] = Array.from({ length: nodeCount }, () => 0n);
  const startPointIndexOfServiceNode = new Int32Array(serviceNodes.length);
  const endPointIndexOfServiceNode = new Int32Array(serviceNodes.length);
  // The service nodes on the path from a service node without a parent to the current one. The trees hold
  // the intervals of these service nodes and of no other.
  const pathServiceNodeIndexes: number[] = [];
  serviceNodes.forEach((serviceNode, serviceNodeIndex) => {
    while (pathServiceNodeIndexes.length > 0 && pathServiceNodeIndexes.at(-1) !== serviceNode.parentIndex) {
      const departedServiceNodeIndex = pathServiceNodeIndexes.pop()!;
      treeOfNode[mergedIndexOfServiceNode[departedServiceNodeIndex]]?.releaseInterval(
        startPointIndexOfServiceNode[departedServiceNodeIndex],
        endPointIndexOfServiceNode[departedServiceNodeIndex]
      );
    }
    pathServiceNodeIndexes.push(serviceNodeIndex);
    const nodeIndex = mergedIndexOfServiceNode[serviceNodeIndex];
    const tree = treeOfNode[nodeIndex];
    if (!tree) {
      durations[nodeIndex] = serviceNode.duration;
      return;
    }
    const startPointIndex = tree.indexOfPoint(intervals[serviceNodeIndex].start);
    const endPointIndex = tree.indexOfPoint(intervals[serviceNodeIndex].end);
    startPointIndexOfServiceNode[serviceNodeIndex] = startPointIndex;
    endPointIndexOfServiceNode[serviceNodeIndex] = endPointIndex;
    durations[nodeIndex] += serviceNode.duration - tree.coveredLength(startPointIndex, endPointIndex);
    tree.holdInterval(startPointIndex, endPointIndex);
  });
  return durations as Nanoseconds[];
}
