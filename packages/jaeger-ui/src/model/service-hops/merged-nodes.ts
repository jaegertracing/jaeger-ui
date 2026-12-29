// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import type { Nanoseconds } from '../../types/units';
import { nodeKey } from './derivations';
import type { IDerivation, TNodeKey } from './derivations';
import type { IServiceCall } from './service-calls';

// A merged node stands for the service calls that have equal node keys and whose parent service calls are
// in one merged node, or that all have no parent service call.
export interface IMergedNode {
  key: TNodeKey;
  // The index of the parent merged node in the array that mergeServiceCalls returns.
  parentIndex?: number;
  // The number of service calls.
  count: number;
  // True when every service call is synthetic.
  isSynthetic: boolean;
  // The sums over the service calls.
  duration: Nanoseconds;
  selfTime: Nanoseconds;
  errors: number;
}

// mergeServiceCalls is a graph derivation of RFC 0023: the forest of merged nodes, in the order of
// their first service calls. serviceCalls is the result of splitIntoServiceCalls.
export function mergeServiceCalls(
  serviceCalls: ReadonlyArray<IServiceCall>,
  derivation: IDerivation
): IMergedNode[] {
  const mergedNodes: IMergedNode[] = [];
  // The parent merged node and the node key identify a merged node.
  const mergedIndexOfIdentity = new Map<string, number>();
  // serviceCalls lists a service call after its parent, so the merged node of the parent is known.
  const mergedIndexOfServiceCall: number[] = [];
  for (const serviceCall of serviceCalls) {
    const key = nodeKey(serviceCall, derivation);
    const parentIndex =
      serviceCall.parentIndex === undefined ? undefined : mergedIndexOfServiceCall[serviceCall.parentIndex];
    const identity = JSON.stringify([parentIndex, key]);
    let mergedIndex = mergedIndexOfIdentity.get(identity);
    if (mergedIndex === undefined) {
      mergedIndex = mergedNodes.length;
      mergedIndexOfIdentity.set(identity, mergedIndex);
      mergedNodes.push({
        key,
        parentIndex,
        count: 0,
        isSynthetic: true,
        duration: 0 as Nanoseconds,
        selfTime: 0 as Nanoseconds,
        errors: 0,
      });
    }
    mergedIndexOfServiceCall.push(mergedIndex);
    const mergedNode = mergedNodes[mergedIndex];
    mergedNode.count++;
    mergedNode.isSynthetic &&= serviceCall.isSynthetic;
    mergedNode.duration = (mergedNode.duration + serviceCall.duration) as Nanoseconds;
    mergedNode.selfTime = (mergedNode.selfTime + serviceCall.selfTime) as Nanoseconds;
    mergedNode.errors += Number(serviceCall.hasError);
  }
  return mergedNodes;
}
