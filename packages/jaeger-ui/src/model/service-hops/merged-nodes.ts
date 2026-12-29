// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import type { Nanoseconds } from '../../types/units';
import { nodeKey } from './derivations';
import type { IDerivation, TNodeKey } from './derivations';
import type { IServiceNode } from './service-nodes';

// A merged node stands for the service nodes with equal node keys that either have parents in one
// merged node or all have no parent.
export interface IMergedNode {
  key: TNodeKey;
  // The index of the parent merged node in the array that mergeServiceNodes returns.
  parentIndex?: number;
  // The indexes, in the array given to mergeServiceNodes, of the service nodes that the node stands for.
  serviceNodeIndexes: number[];
  // True when every service node is synthetic.
  isSynthetic: boolean;
  // The sums over the service nodes.
  duration: Nanoseconds;
  selfTime: Nanoseconds;
  errors: number;
}

// mergeServiceNodes is a graph derivation of RFC 0023: the forest of merged nodes, in the order
// of their first service nodes. serviceNodes is the result of splitIntoServiceNodes.
export function mergeServiceNodes(
  serviceNodes: ReadonlyArray<IServiceNode>,
  derivation: IDerivation
): IMergedNode[] {
  const mergedNodes: IMergedNode[] = [];
  // The parent merged node and the node key identify a merged node.
  const mergedIndexOfIdentity = new Map<string, number>();
  // serviceNodes lists a service node after its parent, so the merged node of the parent is known.
  const mergedIndexOfServiceNode: number[] = [];
  for (const [serviceNodeIndex, serviceNode] of serviceNodes.entries()) {
    const key = nodeKey(serviceNode, derivation);
    const parentIndex =
      serviceNode.parentIndex === undefined ? undefined : mergedIndexOfServiceNode[serviceNode.parentIndex];
    const identity = JSON.stringify([parentIndex, key]);
    let mergedIndex = mergedIndexOfIdentity.get(identity);
    if (mergedIndex === undefined) {
      mergedIndex = mergedNodes.length;
      mergedIndexOfIdentity.set(identity, mergedIndex);
      mergedNodes.push({
        key,
        parentIndex,
        serviceNodeIndexes: [],
        isSynthetic: true,
        duration: 0n as Nanoseconds,
        selfTime: 0n as Nanoseconds,
        errors: 0,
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
  return mergedNodes;
}
