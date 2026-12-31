// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import type { TEdge, TVertexKey } from '@jaegertracing/plexus/lib/types';

import type { IDerivation } from '../../../model/service-hops/derivations';
import type { IMergedNode } from '../../../model/service-hops/merged-nodes';
import {
  isServiceNodeStartedByMessage,
  timingSpanOf,
  type IServiceNode,
} from '../../../model/service-hops/service-nodes';
import type { IOtelSpan, IOtelTrace } from '../../../types/otel';
import type { Microseconds, Nanoseconds } from '../../../types/units';

// The data that one node of the Service or Endpoint level shows. The node stands for one merged node of
// `model/service-hops`, which groups the service nodes that the graph draws together.
export type TMergedServiceNodeData = {
  service: string;
  // Present when the node key has the instance and the service nodes report one.
  instance?: string;
  // Present when the node key has the endpoint.
  endpoint?: string;
  // The number of service nodes that the merged node stands for.
  count: number;
  // The number of those service nodes that have an error.
  errors: number;
  // True when every service node is synthetic.
  isSynthetic: boolean;
  // The sum over the service nodes. In a combined graph, the time that a service node shares with an ancestor
  // service node in the same merged node is counted once.
  duration: Microseconds;
  // The sum over the service nodes.
  selfTime: Microseconds;
  // The duration as a share of the duration of the trace.
  percentOfTrace: number;
  // The self time as a share of the duration of the node.
  percentSelfTime: number;
  // A search finds the node when it matches one of these spans: the spans of the service nodes, and the
  // caller span of each synthetic service node, which has no spans of its own.
  spans: ReadonlyArray<IOtelSpan>;
  // The indexes, in the array of all service nodes, of the service nodes that the merged node stands for.
  serviceNodeIndexes: ReadonlyArray<number>;
};

export type TMergedServiceNodeVertex = {
  key: TVertexKey;
  data: TMergedServiceNodeData;
};

export type TMergedServiceNodeGraph = {
  vertices: TMergedServiceNodeVertex[];
  // hasError is true when at least one hop on the edge failed. A label is the text on the edge, if any.
  edges: TEdge<{ isNonBlocking: boolean; hasError: boolean; label?: string }>[];
};

function toMicroseconds(duration: Nanoseconds): Microseconds {
  // The conversion to a number comes first, because a division of bigints drops the fraction.
  return (Number(duration) / 1000) as Microseconds;
}

function percentOf(part: number, whole: number): number {
  // A zero whole has no meaningful share, and dividing by it would give NaN or Infinity.
  return whole > 0 ? (100 * part) / whole : 0;
}

// buildMergedServiceNodeGraph returns one vertex for each merged node and one edge for each link into a
// merged node. The edge is non-blocking when every hop of its link leads to a service node that a message
// started, and it has the label that `labelOfHops` returns for its hops. `serviceNodes` is the result of
// splitIntoServiceNodes for `trace`, and `mergedNodes` is the result of mergeServiceNodes for `serviceNodes`
// and `derivation`.
export function buildMergedServiceNodeGraph(
  trace: IOtelTrace,
  serviceNodes: ReadonlyArray<IServiceNode>,
  mergedNodes: ReadonlyArray<IMergedNode>,
  derivation: IDerivation,
  labelOfHops?: (hopCount: number, failedHopCount: number) => string | undefined
): TMergedServiceNodeGraph {
  const vertices: TMergedServiceNodeVertex[] = [];
  const edges: TMergedServiceNodeGraph['edges'] = [];
  mergedNodes.forEach((mergedNode, index) => {
    const memberServiceNodes = mergedNode.serviceNodeIndexes.map(
      serviceNodeIndex => serviceNodes[serviceNodeIndex]
    );
    // Every member has the key fields of the merged node, so the first member gives those fields.
    const [firstMember] = memberServiceNodes;
    // A service node has an empty service or endpoint when its span was received without one. The node shows
    // the name that the loader gave such a span, as the other views of the trace do.
    const namedSpan = timingSpanOf(firstMember);
    const duration = toMicroseconds(mergedNode.duration);
    const selfTime = toMicroseconds(mergedNode.selfTime);
    const key = String(index);
    vertices.push({
      key,
      data: {
        service: firstMember.service || namedSpan.resource.serviceName,
        instance: derivation.key.includes('instance') ? firstMember.instance || undefined : undefined,
        endpoint: derivation.key.includes('endpoint') ? namedSpan.name : undefined,
        count: mergedNode.serviceNodeIndexes.length,
        errors: mergedNode.errors,
        isSynthetic: mergedNode.isSynthetic,
        duration,
        selfTime,
        percentOfTrace: percentOf(duration, trace.duration),
        percentSelfTime: percentOf(selfTime, duration),
        spans: memberServiceNodes.flatMap(serviceNode =>
          serviceNode.isSynthetic ? [serviceNode.callerSpan!] : serviceNode.spans
        ),
        serviceNodeIndexes: mergedNode.serviceNodeIndexes,
      },
    });
    for (const link of mergedNode.incomingLinks) {
      edges.push({
        from: String(link.callerIndex),
        to: key,
        isNonBlocking: link.calleeServiceNodeIndexes.every(serviceNodeIndex =>
          isServiceNodeStartedByMessage(serviceNodes[serviceNodeIndex])
        ),
        hasError: link.errors > 0,
        label: labelOfHops?.(link.calleeServiceNodeIndexes.length, link.errors),
      });
    }
  });
  return { vertices, edges };
}
