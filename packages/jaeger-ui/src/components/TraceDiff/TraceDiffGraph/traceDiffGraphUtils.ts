// Copyright (c) 2019-2020 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { TVertexKey } from '@jaegertracing/plexus/lib/types';
import _map from 'lodash/map';
import memoizeOne from 'memoize-one';

import convPlexus from '../../../model/trace-dag/convPlexus';
import TraceDag from '../../../model/trace-dag/TraceDag';
import { TDenseSpanMembers, TDiffCounts } from '../../../model/trace-dag/types';
import TDagPlexusVertex from '../../../model/trace-dag/types/TDagPlexusVertex';
import { IOtelSpan, IOtelTrace } from '../../../types/otel';
import filterSpans from '../../../utils/filter-spans';

export function denseMemberSpans(vertex: TDagPlexusVertex<TDenseSpanMembers>): IOtelSpan[] {
  return _map(vertex.data.members, 'span');
}

// A search matches a vertex when it matches one of the spans that `spansOf` returns for the vertex.
function getUiFindVertexKeysFn<V extends { key: TVertexKey }>(
  uiFind: string,
  vertices: V[],
  spansOf: (vertex: V) => ReadonlyArray<IOtelSpan>
): Set<TVertexKey> {
  if (!uiFind) return new Set<TVertexKey>();
  const newVertexKeys: Set<TVertexKey> = new Set();
  vertices.forEach(vertex => {
    if (filterSpans(uiFind, spansOf(vertex))?.size) {
      newVertexKeys.add(vertex.key);
    }
  });
  return newVertexKeys;
}

// The cast keeps the type parameter, which memoizeOne drops.
export const getUiFindVertexKeys = memoizeOne(getUiFindVertexKeysFn) as typeof getUiFindVertexKeysFn;

function getEdgesAndVerticesFn(aData: IOtelTrace, bData: IOtelTrace) {
  const aTraceDag = TraceDag.newFromTrace(aData);
  const bTraceDag = TraceDag.newFromTrace(bData);
  const diffDag = TraceDag.diff(aTraceDag, bTraceDag);
  return convPlexus<TDiffCounts>(diffDag.nodesMap);
}

export const getEdgesAndVertices = memoizeOne(getEdgesAndVerticesFn);
