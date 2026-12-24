// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import type { TEdge, TVertexKey } from '@jaegertracing/plexus/lib/types';

import type { IDerivation } from '../../../model/service-hops/derivations';
import type { INodeLink, IHopGraph } from '../../../model/service-hops/hop-graph';
import type { IVisit } from '../../../model/service-hops/visits';
import { SpanKind } from '../../../types/otel';
import type { IOtelSpan, IOtelTrace } from '../../../types/otel';
import type { Microseconds, Nanoseconds } from '../../../types/units';

// A visit node is the node of the Service and Endpoint levels, which stands for the visits that the graph
// draws as one node. This type is the data of the vertex that the view draws for one node of a hop
// graph.
export type TVisitNodeData = {
  service: string;
  // Present when the node key has the instance and the visits of the node report one.
  instance?: string;
  // Present when the node key has the endpoint.
  endpoint?: string;
  // The number of visits.
  count: number;
  // The number of visits that failed.
  errors: number;
  // True when every visit is synthetic.
  isSynthetic: boolean;
  // The sums over the visits.
  duration: Microseconds;
  selfTime: Microseconds;
  // The duration as a share of the duration of the trace.
  percentOfTrace: number;
  // The self time as a share of the duration of the node.
  percentSelfTime: number;
  // The spans that a search matches the node by: the spans of its visits, and the caller span of each
  // synthetic visit, which has no spans of its own.
  spans: ReadonlyArray<IOtelSpan>;
  // The indexes, in the array of visits, of the visits that the node stands for.
  visitIndexes: ReadonlyArray<number>;
};

export type TVisitNodeVertex = {
  key: TVertexKey;
  data: TVisitNodeData;
};

export type TVisitNodeGraph = {
  vertices: TVisitNodeVertex[];
  // hasError is true when at least one hop on the edge failed.
  edges: TEdge<{ isNonBlocking: boolean; hasError: boolean }>[];
};

// A visit is started by a message when its entry span is a CONSUMER span, or when it is synthetic and its
// caller span is a PRODUCER span. The graph dashes the edge into a node whose visits are all started by a
// message, so that messaging reads apart from calls that return a response.
export function isVisitStartedByMessage(visit: IVisit): boolean {
  return visit.isSynthetic
    ? visit.callerSpan?.kind === SpanKind.PRODUCER
    : visit.entrySpan?.kind === SpanKind.CONSUMER;
}

function toMicroseconds(duration: Nanoseconds): Microseconds {
  return (duration / 1000) as Microseconds;
}

function percentOf(part: number, whole: number): number {
  // A zero whole has no meaningful share, and dividing by it would give NaN or Infinity.
  return whole > 0 ? (100 * part) / whole : 0;
}

// hopStatisticsLabel returns the label of an edge that shows its hops: "×3" for three hops, "×3 · 1 err"
// when one of them failed, "1 err" for one hop that failed, and nothing for one hop that did not fail.
export function hopStatisticsLabel({ hops, errors }: Pick<INodeLink, 'hops' | 'errors'>): string | undefined {
  const parts = [...(hops > 1 ? [`×${hops}`] : []), ...(errors > 0 ? [`${errors} err`] : [])];
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

// buildVisitNodeGraph returns one vertex for each node of `graph` and one edge for each link. An edge is
// drawn dashed when every hop of its link leads to a visit that is started by a message, and it has the
// label that `labelOfLink` returns for its link. `visits` is the result of splitIntoVisits for `trace`,
// and `graph` is the result of buildHopGraph for `visits` and `derivation`.
export function buildVisitNodeGraph(
  trace: IOtelTrace,
  visits: ReadonlyArray<IVisit>,
  graph: IHopGraph,
  derivation: IDerivation,
  labelOfLink?: (link: INodeLink) => string | undefined
): TVisitNodeGraph {
  const vertices = graph.nodes.map((node, index): TVisitNodeVertex => {
    const nodeVisits = node.visitIndexes.map(visitIndex => visits[visitIndex]);
    const keyValueOf = Object.fromEntries(
      derivation.key.map((field, fieldIndex) => [field, node.key[fieldIndex]])
    );
    // The hop module reports an empty service or endpoint for a span that was received without one. The
    // node shows the name that the loader gave such a span, as the other views of the trace do.
    const namedSpan = nodeVisits[0].entrySpan ?? nodeVisits[0].callerSpan!;
    const duration = toMicroseconds(node.duration);
    const selfTime = toMicroseconds(node.selfTime);
    return {
      key: String(index),
      data: {
        service: keyValueOf.service || namedSpan.resource.serviceName,
        instance: keyValueOf.instance || undefined,
        endpoint: keyValueOf.endpoint === '' ? namedSpan.name : keyValueOf.endpoint,
        count: node.count,
        errors: node.errors,
        isSynthetic: node.isSynthetic,
        duration,
        selfTime,
        percentOfTrace: percentOf(duration, trace.duration),
        percentSelfTime: percentOf(selfTime, duration),
        spans: nodeVisits.flatMap(visit => (visit.isSynthetic ? [visit.callerSpan!] : visit.spans)),
        visitIndexes: node.visitIndexes,
      },
    };
  });
  const edges = graph.links.map(link => ({
    from: String(link.callerIndex),
    to: String(link.calleeIndex),
    isNonBlocking: link.visitIndexes.every(visitIndex => isVisitStartedByMessage(visits[visitIndex])),
    hasError: link.errors > 0,
    label: labelOfLink?.(link),
  }));
  return { vertices, edges };
}
