// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import cx from 'classnames';
import type { TAnyProps, TLayer } from '@jaegertracing/plexus/lib/Digraph/types';
import type { TLayoutEdge } from '@jaegertracing/plexus/lib/types';

// Plexus draws every label again when `setOnEdge` is another function, so the function is declared once.
function setOnEdgeLabel(layoutEdge: TLayoutEdge<any>): TAnyProps {
  return { className: cx('TraceGraph--edgeLabel', { 'is-error': layoutEdge.edge.hasError }) };
}

// Plexus computes the midpoint of every edge for this layer, so a graph without labels should not have it.
export const EDGE_LABELS_LAYER: TLayer<any, any> = {
  key: 'edge-labels',
  edges: true,
  layerType: 'html',
  setOnEdge: setOnEdgeLabel,
};

// hopStatisticsLabel returns the label of an edge that shows its hops: "×3" for three hops, "×3 · 1 err"
// when one of them failed, "1 err" for one hop that failed, and nothing for one hop that did not fail.
export function hopStatisticsLabel(hopCount: number, failedHopCount: number): string | undefined {
  const parts = [
    ...(hopCount > 1 ? [`×${hopCount}`] : []),
    ...(failedHopCount > 0 ? [`${failedHopCount} err`] : []),
  ];
  return parts.length > 0 ? parts.join(' · ') : undefined;
}
