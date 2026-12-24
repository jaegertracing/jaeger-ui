// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import type { IDerivation } from './derivations';
import { buildHopGraph } from './hop-graph';
import type { IGraphNode } from './hop-graph';
import type { IVisit } from './visits';

// A merged node stands for the visits that have equal node keys and whose parent visits are
// in one merged node, or that all have no parent visit.
export interface IMergedNode extends IGraphNode {
  // The index of the parent merged node in the array that mergeVisits returns.
  parentIndex?: number;
}

// mergeVisits is a graph derivation of RFC 0023: the forest of merged nodes, in the order of
// their first visits. visits is the result of splitIntoVisits.
export function mergeVisits(visits: ReadonlyArray<IVisit>, derivation: IDerivation): IMergedNode[] {
  const { nodes, links } = buildHopGraph(visits, derivation, { combineRepeatedNodes: false });
  const mergedNodes: IMergedNode[] = nodes.map(node => ({ ...node }));
  // The parents of the visits of a merged node are in one merged node, so at most one link leads
  // to it.
  links.forEach(({ callerIndex, calleeIndex }) => {
    mergedNodes[calleeIndex].parentIndex = callerIndex;
  });
  return mergedNodes;
}
