// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import type { TVertexKey } from '@jaegertracing/plexus/lib/types';

import type { TVisitNodeVertex } from './visitNodeGraph';
import { timingSpanOf, type IVisit } from '../../../model/service-hops/visits';
import type { TDenseSpanMembers } from '../../../model/trace-dag/types';
import type TDagPlexusVertex from '../../../model/trace-dag/types/TDagPlexusVertex';
import type { IOtelSpan } from '../../../types/otel';

// The values that order two nodes of the graph: the start time, then the depth, then the span ID. The
// depth numbers a node before a node that it calls at the same instant.
export type TCallOrderSortKey = {
  // Nanoseconds since the Unix epoch.
  startTime: bigint;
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

// The start time is read once for each span, because a span of a legacy trace converts it on every access.
function spanSortKey(span: IOtelSpan, depth: number): TCallOrderSortKey {
  return { startTime: span.startTimeUnixNano, depth, spanID: span.spanID };
}

// getCallOrderNumbers returns the number of each vertex, from 1, in the order of the sort keys. It calls
// `sortKeyOf` once for each vertex and sorts the vertices.
export function getCallOrderNumbers<V extends { key: TVertexKey }>(
  vertices: ReadonlyArray<V>,
  sortKeyOf: (vertex: V) => TCallOrderSortKey
): Map<TVertexKey, number> {
  const keyedVertices = vertices.map(vertex => ({ key: vertex.key, sortKey: sortKeyOf(vertex) }));
  keyedVertices.sort((a, b) => compareSortKeys(a.sortKey, b.sortKey));
  return new Map(keyedVertices.map(({ key }, index) => [key, index + 1]));
}

// visitDepths returns the depth of each visit in the forest of `visits`, in which a visit without a parent
// has the depth 0. `visits` is the result of splitIntoVisits, which lists a visit after its parent.
export function visitDepths(visits: ReadonlyArray<IVisit>): number[] {
  const depths: number[] = [];
  visits.forEach(({ parentIndex }) => {
    depths.push(parentIndex === undefined ? 0 : depths[parentIndex] + 1);
  });
  return depths;
}

// visitNodeSortKey returns the sort key of the first visit of a visit node. The start time and the span
// ID of a visit are those of its entry span, or of its caller span for a synthetic visit.
export function visitNodeSortKey(
  vertex: TVisitNodeVertex,
  visits: ReadonlyArray<IVisit>,
  depthOfVisit: ReadonlyArray<number>
): TCallOrderSortKey {
  return firstSortKey(
    vertex.data.visitIndexes.map(visitIndex =>
      spanSortKey(timingSpanOf(visits[visitIndex]), depthOfVisit[visitIndex])
    )
  );
}

// spanNodeSortKey returns the sort key of the earliest span of a node of the Span level.
export function spanNodeSortKey(vertex: TDagPlexusVertex<TDenseSpanMembers>): TCallOrderSortKey {
  return firstSortKey(vertex.data.members.map(({ span }) => spanSortKey(span, span.depth)));
}
