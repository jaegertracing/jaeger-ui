// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { Digraph, LayoutManager, MINIMAP_MAX_LENGTH_PX } from '@jaegertracing/plexus';
import type { TEdge, TLayoutEdge, TLayoutVertex, TVertex, TVertexKey } from '@jaegertracing/plexus/lib/types';
import { TAnyProps, TLayer } from '@jaegertracing/plexus/lib/Digraph/types';

import EmphasizedNode from '../../common/EmphasizedNode';

const { classNameIsSmall, scaleOpacity, scaleStrokeOpacity } = Digraph.propsFactories;

// The distance in px from the bottom of the view to the bottom of the minimap. It must match the
// `bottom: 1rem` of `.u-miniMap` in `common/utils.css`, at a root font size of 16px.
export const MINIMAP_BOTTOM_OFFSET_PX = 16;

// The graph opens at its natural size or smaller, and clear of the minimap and the zoom buttons. It opens
// no smaller than 60%, at which the labels are 8.4px tall, so a larger graph opens on a part of itself. The
// padding keeps the border of a node at the edge of that part inside the view.
const ZOOM_FIT_OPTIONS = {
  fitDivisor: 1,
  openingScaleMin: 0.6,
  openingScaleMax: 1,
  bottomMargin: MINIMAP_BOTTOM_OFFSET_PX + MINIMAP_MAX_LENGTH_PX,
  openingPadding: 16,
};

const ARROWHEAD_WIDTH_PX = 10;
const ARROWHEAD_HEIGHT_PX = 7;

// Plexus calls the function with the edge of the layout, which holds the edge of the graph in `edge`, and
// it adds the class that the function returns to the classes of the path.
export function setOnEdgePath(layoutEdge: TLayoutEdge<any>): TAnyProps {
  const { isNonBlocking, hasError } = layoutEdge.edge;
  return {
    ...(isNonBlocking ? { strokeDasharray: 4 } : {}),
    ...(hasError ? { className: 'is-error' } : {}),
  };
}

// The marker divides its size by the zoom scale, so that the arrowhead keeps its size on screen
// beside an edge whose width does not scale either. In a browser that rejects `context-stroke`,
// which is the color of the edge, the arrowhead keeps the fill of the `.TraceGraph--dag marker *`
// rule. The path sets `stroke: none` because it inherits `stroke: currentColor` from the edges
// layer, which would outline the arrowhead in the text color.
function renderArrowhead(
  { zoomTransform }: { zoomTransform: { k: number } },
  entryProps: TAnyProps | null,
  id: string
) {
  return (
    <marker
      id={id}
      markerHeight={ARROWHEAD_HEIGHT_PX / zoomTransform.k}
      markerUnits="userSpaceOnUse"
      markerWidth={ARROWHEAD_WIDTH_PX / zoomTransform.k}
      orient="auto"
      refX={ARROWHEAD_WIDTH_PX}
      refY={ARROWHEAD_HEIGHT_PX / 2}
      viewBox={`0 0 ${ARROWHEAD_WIDTH_PX} ${ARROWHEAD_HEIGHT_PX}`}
      {...entryProps}
    >
      <path
        d={`M0,0 L0,${ARROWHEAD_HEIGHT_PX} L${ARROWHEAD_WIDTH_PX},${ARROWHEAD_HEIGHT_PX / 2} z`}
        style={{ fill: 'context-stroke', stroke: 'none' }}
      />
    </marker>
  );
}

// The find emphasis marks each node whose key is one of the find results.
export function getNodeFindEmphasisRenderer(uiFindVertexKeys: Set<string> | null | undefined) {
  return function renderFindEmphasis(lv: TLayoutVertex) {
    if (!uiFindVertexKeys || !uiFindVertexKeys.has(lv.vertex.key)) {
      return null;
    }
    return <EmphasizedNode height={lv.height} width={lv.width} />;
  };
}

type TLevelGraphProps<T> = {
  // The key holds the trace ID and every option that changes the layout, so a change of any of them draws a new
  // graph, which opens at its own opening zoom.
  graphKey: string;
  vertices: TVertex<T>[];
  // The Span level sets no hasError, so none of its edges is red.
  edges: TEdge<{ isNonBlocking: boolean; hasError?: boolean; label?: string }>[];
  renderNode: (vertex: TVertex<T>) => React.ReactNode;
  renderBorder: (layoutVertex: TLayoutVertex<T>) => React.ReactNode;
  uiFindVertexKeys: Set<TVertexKey> | null;
  // The layers that are drawn over the nodes. Plexus draws a layer again when it gets other functions, so the
  // caller keeps the layers while their content is the same.
  overlayLayers: TLayer<any, any>[];
  layoutManager: LayoutManager;
};

// The graph of one level of detail. The levels differ in the type of their vertices, and one Digraph
// element cannot be typed for two.
export function LevelGraph<T>({
  graphKey,
  vertices,
  edges,
  renderNode,
  renderBorder,
  uiFindVertexKeys,
  overlayLayers,
  layoutManager,
}: TLevelGraphProps<T>) {
  return (
    <Digraph<T>
      key={graphKey}
      minimap
      zoom
      zoomFitOptions={ZOOM_FIT_OPTIONS}
      // The first vertex is the node of the earliest root span.
      openingVertexKey={vertices[0]?.key}
      className="TraceGraph--dag"
      minimapClassName="u-miniMap"
      layoutManager={layoutManager}
      measurableNodesKey="nodes"
      layers={[
        {
          key: 'node-find-emphasis',
          layerType: 'svg',
          renderNode: getNodeFindEmphasisRenderer(uiFindVertexKeys),
        },
        {
          key: 'edges',
          edges: true,
          layerType: 'svg',
          defs: [{ localId: 'arrow', renderEntry: renderArrowhead }],
          markerEndId: 'arrow',
          setOnContainer: [scaleOpacity, scaleStrokeOpacity],
          setOnEdge: setOnEdgePath,
        },
        {
          key: 'nodes-borders',
          layerType: 'svg',
          setOnContainer: scaleStrokeOpacity,
          renderNode: renderBorder,
        },
        {
          key: 'nodes',
          layerType: 'html',
          measurable: true,
          renderNode,
        },
        ...overlayLayers,
      ]}
      setOnGraph={classNameIsSmall}
      edges={edges}
      vertices={vertices}
    />
  );
}
