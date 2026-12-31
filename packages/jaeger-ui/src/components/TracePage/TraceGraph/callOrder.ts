// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import type { TVertexKey } from '@jaegertracing/plexus/lib/types';

import type { TMergedServiceNodeVertex } from './mergedServiceNodeGraph';
import { timingSpanOf, type IServiceNode } from '../../../model/service-hops/service-nodes';
import type { TDenseSpanMembers } from '../../../model/trace-dag/types';
import type TDagPlexusVertex from '../../../model/trace-dag/types/TDagPlexusVertex';
import type { IOtelSpan } from '../../../types/otel';
import type { Nanoseconds } from '../../../types/units';

// The values that order two nodes of the graph: the start time, then the depth, then the span ID. The
// depth puts a caller before a callee that starts at the same instant.
export type TCallOrderSortKey = {
  startTime: Nanoseconds;
  depth: number;
  spanID: string;
};

function compareSortKeys(a: TCallOrderSortKey, b: TCallOrderSortKey): number {
  if (a.startTime !== b.startTime) return a.startTime < b.startTime ? -1 : 1;
  if (a.depth !== b.depth) return a.depth - b.depth;
  return Number(a.spanID > b.spanID) - Number(a.spanID < b.spanID);
}

function firstSortKey(sortKeys: TCallOrderSortKey[]): TCallOrderSortKey {
  return sortKeys.reduce((first, sortKey) => (compareSortKeys(sortKey, first) < 0 ? sortKey : first));
}

// The sort key holds the start time, because a span of a legacy trace converts its start time on every
// access and a sort compares one key many times.
function spanSortKey(span: IOtelSpan, depth: number): TCallOrderSortKey {
  return { startTime: span.startTimeUnixNano, depth, spanID: span.spanID };
}

// callOrderNumbers returns the number of each vertex, from 1, in the order of the sort keys.
export function callOrderNumbers<V extends { key: TVertexKey }>(
  vertices: ReadonlyArray<V>,
  sortKeyOf: (vertex: V) => TCallOrderSortKey
): Map<TVertexKey, number> {
  const keyedVertices = vertices.map(vertex => ({ key: vertex.key, sortKey: sortKeyOf(vertex) }));
  keyedVertices.sort((a, b) => compareSortKeys(a.sortKey, b.sortKey));
  return new Map(keyedVertices.map(({ key }, index) => [key, index + 1]));
}

// serviceNodeDepths returns the depth of each service node in the forest of `serviceNodes`, in which a
// service node without a parent has the depth 0. `serviceNodes` is the result of splitIntoServiceNodes,
// which lists a service node after its parent.
export function serviceNodeDepths(serviceNodes: ReadonlyArray<IServiceNode>): number[] {
  const depths: number[] = [];
  serviceNodes.forEach(({ parentIndex }) => {
    depths.push(parentIndex === undefined ? 0 : depths[parentIndex] + 1);
  });
  return depths;
}

// mergedServiceNodeSortKey returns the sort key of the earliest service node that a merged node stands for.
export function mergedServiceNodeSortKey(
  vertex: TMergedServiceNodeVertex,
  serviceNodes: ReadonlyArray<IServiceNode>,
  depthOfServiceNode: ReadonlyArray<number>
): TCallOrderSortKey {
  return firstSortKey(
    vertex.data.serviceNodeIndexes.map(serviceNodeIndex =>
      spanSortKey(timingSpanOf(serviceNodes[serviceNodeIndex]), depthOfServiceNode[serviceNodeIndex])
    )
  );
}

// spanNodeSortKey returns the sort key of the earliest span of a node of the Span level.
export function spanNodeSortKey(vertex: TDagPlexusVertex<TDenseSpanMembers>): TCallOrderSortKey {
  return firstSortKey(vertex.data.members.map(({ span }) => spanSortKey(span, span.depth)));
}
