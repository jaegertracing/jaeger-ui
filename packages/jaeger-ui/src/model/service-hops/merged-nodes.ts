// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import type { Nanoseconds } from '../../types/units';
import { nodeKey } from './derivations';
import type { IDerivation, TNodeKey } from './derivations';
import type { IVisit } from './visits';

// A merged node stands for the visits that have equal node keys and whose parent visits are
// in one merged node, or that all have no parent visit.
export interface IMergedNode {
  key: TNodeKey;
  // The index of the parent merged node in the array that mergeVisits returns.
  parentIndex?: number;
  // The number of visits.
  count: number;
  // The indexes, in the array given to mergeVisits, of the visits that the node stands for.
  visitIndexes: number[];
  // True when every visit is synthetic.
  isSynthetic: boolean;
  // The sums over the visits.
  duration: Nanoseconds;
  selfTime: Nanoseconds;
  errors: number;
}

// mergeVisits is a graph derivation of RFC 0023: the forest of merged nodes, in the order of
// their first visits. visits is the result of splitIntoVisits.
export function mergeVisits(visits: ReadonlyArray<IVisit>, derivation: IDerivation): IMergedNode[] {
  const mergedNodes: IMergedNode[] = [];
  // The parent merged node and the node key identify a merged node.
  const mergedIndexOfIdentity = new Map<string, number>();
  // visits lists a visit after its parent, so the merged node of the parent is known.
  const mergedIndexOfVisit: number[] = [];
  for (const [visitIndex, visit] of visits.entries()) {
    const key = nodeKey(visit, derivation);
    const parentIndex = visit.parentIndex === undefined ? undefined : mergedIndexOfVisit[visit.parentIndex];
    const identity = JSON.stringify([parentIndex, key]);
    let mergedIndex = mergedIndexOfIdentity.get(identity);
    if (mergedIndex === undefined) {
      mergedIndex = mergedNodes.length;
      mergedIndexOfIdentity.set(identity, mergedIndex);
      mergedNodes.push({
        key,
        parentIndex,
        count: 0,
        visitIndexes: [],
        isSynthetic: true,
        duration: 0 as Nanoseconds,
        selfTime: 0 as Nanoseconds,
        errors: 0,
      });
    }
    mergedIndexOfVisit.push(mergedIndex);
    const mergedNode = mergedNodes[mergedIndex];
    mergedNode.count++;
    mergedNode.visitIndexes.push(visitIndex);
    mergedNode.isSynthetic &&= visit.isSynthetic;
    mergedNode.duration = (mergedNode.duration + visit.duration) as Nanoseconds;
    mergedNode.selfTime = (mergedNode.selfTime + visit.selfTime) as Nanoseconds;
    mergedNode.errors += Number(visit.hasError);
  }
  return mergedNodes;
}
