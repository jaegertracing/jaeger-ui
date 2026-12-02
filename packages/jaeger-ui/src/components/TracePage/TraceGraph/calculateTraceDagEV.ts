// Copyright (c) 2019 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import DRange from 'drange';

import { TEdge } from '@jaegertracing/plexus/lib/types';
import convPlexus from '../../../model/trace-dag/convPlexus';
import TraceDag from '../../../model/trace-dag/TraceDag';
import TDagNode from '../../../model/trace-dag/types/TDagNode';
import { TDenseSpanMembers } from '../../../model/trace-dag/types';
import { IOtelSpan, IOtelTrace, SpanKind, StatusCode } from '../../../types/otel';
import { TSumSpan, TEv } from './types';

export function mapNonBlocking(
  edges: TEdge[],
  nodes: ReadonlyMap<string, TDagNode<TSumSpan & TDenseSpanMembers>>
): TEdge<{ isNonBlocking: boolean }>[] {
  return edges.map(edge => ({
    ...edge,
    isNonBlocking:
      nodes.get(edge.to)?.members.some(member => member.span.kind === SpanKind.CONSUMER) ?? false,
  }));
}

/**
 * Builds a map from each parent span ID to its blocking child spans (children that contribute
 * to the parent's critical path).
 * In OTEL, CONSUMER children of PRODUCER parents are non-blocking and should be excluded
 * from critical path calculations, similar to how FOLLOWS_FROM was excluded in legacy code.
 */
function buildParentChildOfMap(trace: IOtelTrace): Record<string, IOtelSpan[]> {
  const parentChildOfMap: Record<string, IOtelSpan[]> = {};
  trace.spans.forEach(s => {
    if (s.parentSpanID) {
      const pID = s.parentSpanID;
      // Only include blocking children (not CONSUMER spans)
      // CONSUMER spans are non-blocking in PRODUCER-CONSUMER pairs
      if (s.kind !== SpanKind.CONSUMER) {
        parentChildOfMap[pID] = parentChildOfMap[pID] || [];
        parentChildOfMap[pID].push(s);
      }
    }
  });
  return parentChildOfMap;
}

function getChildOfDrange(parentID: string, parentChildOfMap: Record<string, IOtelSpan[]>) {
  const childrenDrange = new DRange();
  (parentChildOfMap[parentID] || []).forEach(s => {
    // -1 otherwise it will take for each child a micro (incluse,exclusive)
    childrenDrange.add(s.startTime, s.startTime + (s.duration <= 0 ? 0 : s.duration - 1));
  });
  return childrenDrange;
}

function calculateTraceDag(trace: IOtelTrace): TraceDag<TSumSpan & TDenseSpanMembers> {
  const baseDag = TraceDag.newFromTrace(trace);
  const dag = new TraceDag<TSumSpan & TDenseSpanMembers>();
  const parentChildOfMap = buildParentChildOfMap(trace);

  baseDag.nodesMap.forEach(node => {
    const ntime = node.members.reduce((p, m) => p + m.span.duration, 0);
    const numErrors = node.members.reduce((p, m) => p + (m.span.status.code === StatusCode.ERROR ? 1 : 0), 0);
    const childDurationsDRange = node.members.reduce((p, m) => {
      // Using DRange to handle overlapping spans (fork-join)
      const cdr = new DRange(m.span.startTime, m.span.endTime).intersect(
        getChildOfDrange(m.span.spanID, parentChildOfMap)
      );
      return p + cdr.length;
    }, 0);
    const stime = ntime - childDurationsDRange;
    dag.addNode(node.id, node.parentID, {
      ...node,
      count: node.members.length,
      errors: numErrors,
      time: ntime,
      // A zero total has no meaningful share, and dividing by it would give NaN or Infinity.
      percent: trace.duration > 0 ? (100 / trace.duration) * ntime : 0,
      selfTime: stime,
      percentSelfTime: ntime > 0 ? (100 / ntime) * stime : 0,
    });
  });
  return dag;
}

function getSpanLinkEdges(trace: IOtelTrace, nodes: TDagNode<TSumSpan & TDenseSpanMembers>[]): TEv['edges'] {
  if (!trace.spans.some(span => span.links.length)) return [];

  const nodeBySpan = new Map<string, TDagNode<TSumSpan & TDenseSpanMembers>>();
  for (const node of nodes) {
    for (const member of node.members) nodeBySpan.set(member.id, node);
  }
  // DenseTrace folds some single-child spans into their visible descendant.
  for (const node of nodes) {
    for (const member of node.members) {
      let parent = member.span.parentSpan;
      while (parent && !nodeBySpan.has(parent.spanID)) {
        nodeBySpan.set(parent.spanID, node);
        parent = parent.parentSpan;
      }
    }
  }

  const edges: TEv['edges'] = [];
  const sourcesByTarget = new Map<string, Set<string>>();
  for (const span of trace.spans) {
    const target = nodeBySpan.get(span.spanID);
    if (!target) continue;
    for (const link of span.links) {
      if (link.traceID !== trace.traceID) continue;
      const source = nodeBySpan.get(link.spanID);
      if (!source || source === target || source.id === target.parentID) continue;

      const sources = sourcesByTarget.get(target.id) ?? new Set<string>();
      if (sources.has(source.id)) continue;
      sources.add(source.id);
      sourcesByTarget.set(target.id, sources);
      edges.push({ from: source.id, to: target.id, isNonBlocking: true });
    }
  }
  return edges;
}

export default function calculateTraceDagEV(trace: IOtelTrace): TEv {
  const traceDag = calculateTraceDag(trace);
  const nodes = [...traceDag.nodesMap.values()];
  const ev = convPlexus(traceDag.nodesMap);
  const edges = [...mapNonBlocking(ev.edges, traceDag.nodesMap), ...getSpanLinkEdges(trace, nodes)];
  return { ...ev, edges };
}
