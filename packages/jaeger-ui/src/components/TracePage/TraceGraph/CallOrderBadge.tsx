// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import type { TLayer } from '@jaegertracing/plexus/lib/Digraph/types';
import type { TLayoutVertex, TVertexKey } from '@jaegertracing/plexus/lib/types';

import './CallOrderBadge.css';

// The wrapper that Plexus puts around a badge covers the node, so it must let the pointer through. The object
// is a constant because Plexus redraws every badge when it gets a new one.
const BADGE_WRAPPER_PROPS = { style: { pointerEvents: 'none' as const } };

export function CallOrderBadge({ callOrderNumber }: { callOrderNumber: number }) {
  return <span className="CallOrderBadge">{callOrderNumber}</span>;
}

// The layer draws the number of a vertex at the top left corner of its node, and nothing for a vertex that has
// no number. The badges are a layer of their own, because Digraph reads the vertices only when it mounts and
// reads the layers on every render: the badges appear without a new layout or a new opening zoom.
export function callOrderBadgeLayer(callOrderNumberOfVertexKey: Map<TVertexKey, number>): TLayer<any, any> {
  return {
    key: 'call-order',
    layerType: 'html',
    renderNode: (layoutVertex: TLayoutVertex<unknown>) => {
      const callOrderNumber = callOrderNumberOfVertexKey.get(layoutVertex.vertex.key);
      return callOrderNumber === undefined ? null : (
        <div className="CallOrderBadge--corner">
          <CallOrderBadge callOrderNumber={callOrderNumber} />
        </div>
      );
    },
    setOnNode: BADGE_WRAPPER_PROPS,
  };
}
