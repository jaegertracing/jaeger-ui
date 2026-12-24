// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import type { TLayoutVertex, TVertexKey } from '@jaegertracing/plexus/lib/types';

import './CallOrderBadge.css';

// Plexus wraps each badge in an element that covers its node, which must not take the pointer from the
// node. Plexus draws every badge again when it gets another object, so the layer of the badges gets this one.
export const CALL_ORDER_BADGE_NODE_PROPS = { style: { pointerEvents: 'none' as const } };

export function CallOrderBadge({ callOrderNumber }: { callOrderNumber: number }) {
  return <span className="CallOrderBadge">{callOrderNumber}</span>;
}

// The returned function draws the number of a vertex at the top left corner of its node, and nothing for a
// vertex that has no number.
export function getCallOrderBadgeRenderer(callOrderNumberOfVertexKey: Map<TVertexKey, number>) {
  return function renderCallOrderBadge(layoutVertex: TLayoutVertex<unknown>): React.ReactNode {
    const callOrderNumber = callOrderNumberOfVertexKey.get(layoutVertex.vertex.key);
    return callOrderNumber === undefined ? null : (
      <div className="CallOrderBadge--corner">
        <CallOrderBadge callOrderNumber={callOrderNumber} />
      </div>
    );
  };
}
