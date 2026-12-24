// Copyright (c) 2018 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { Card } from 'antd';
import { IoClose, IoHelpCircleOutline } from 'react-icons/io5';
import cx from 'classnames';
import { Digraph, LayoutManager, cacheAs, MINIMAP_MAX_LENGTH_PX } from '@jaegertracing/plexus';
import type { TEdge, TLayoutEdge, TLayoutVertex, TVertex, TVertexKey } from '@jaegertracing/plexus/lib/types';
import { TAnyProps } from '@jaegertracing/plexus/lib/Digraph/types';
import type { TLayoutOptions } from '@jaegertracing/plexus/lib/LayoutManager/types';

import { getCallOrderNumbers, visitNodeSortKey, spanNodeSortKey, visitDepths } from './callOrder';
import { CALL_ORDER_BADGE_NODE_PROPS, CallOrderBadge, getCallOrderBadgeRenderer } from './CallOrderBadge';
import { getVisitNodeRenderer, VisitNodeLegend, renderVisitNodeBorder } from './VisitNode';
import { buildVisitNodeGraph, hopStatisticsLabel, type TVisitNodeVertex } from './visitNodeGraph';
import { getNodeRenderer, getNodeFindEmphasisRenderer, renderNodeVectorBorder, getHelpTable } from './OpNode';
import {
  EDetailLevel,
  EGraphDirection,
  EGraphSpacing,
  layoutDirectionOf,
  type TLayoutDirection,
  type TVisitNodeLevel,
} from './options';
import TraceGraphDisplayOptions from './TraceGraphDisplayOptions';
import { TSumSpan } from './types';
import { useTraceGraphOptions } from './useTraceGraphOptions';
import { graphDerivationOfKey } from '../../../model/service-hops/derivations';
import { buildHopGraph } from '../../../model/service-hops/hop-graph';
import { splitIntoVisits } from '../../../model/service-hops/visits';
import { TDenseSpanMembers } from '../../../model/trace-dag/types';
import TDagPlexusVertex from '../../../model/trace-dag/types/TDagPlexusVertex';
import { TNil } from '../../../types';
import { TOnSearchResults } from '../types';
import { TraceGraphConfig } from '../../../types/config';
import calculateTraceDagEV from './calculateTraceDagEV';
import { denseMemberSpans, getUiFindVertexKeys } from '../../TraceDiff/TraceDiffGraph/traceDiffGraphUtils';
import { IOtelTrace } from '../../../types/otel';

import './TraceGraph.css';

type Props = {
  headerHeight: number;
  trace: IOtelTrace;
  uiFind: string | TNil;
  onSearchResults: TOnSearchResults;
  traceGraphConfig?: TraceGraphConfig;
  useOtelTerms: boolean;
};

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

const RANKDIR_OF_LAYOUT_DIRECTION: Record<TLayoutDirection, NonNullable<TLayoutOptions['rankdir']>> = {
  [EGraphDirection.LeftToRight]: 'LR',
  [EGraphDirection.TopDown]: 'TB',
};

// Comfortable sets no value, so that its spacing stays the default spacing of Plexus. The values of
// Compact are about 9 px between neighbouring nodes of a rank and 36 px between ranks.
const LAYOUT_OPTIONS_OF_SPACING: Record<EGraphSpacing, Pick<TLayoutOptions, 'nodesep' | 'ranksep'>> = {
  [EGraphSpacing.Compact]: { nodesep: 0.12, ranksep: 0.5 },
  [EGraphSpacing.Comfortable]: {},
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

// The class owns the look of the label, and the label of an edge with a failed hop is red like its edge.
// Plexus draws every label again when `setOnEdge` is another function, so the function is declared once,
// outside the component.
export function setOnEdgeLabel(layoutEdge: TLayoutEdge<any>): TAnyProps {
  return { className: cx('TraceGraph--edgeLabel', { 'is-error': layoutEdge.edge.hasError }) };
}

const EDGE_LABELS_LAYER = {
  key: 'edge-labels',
  edges: true as const,
  layerType: 'html' as const,
  setOnEdge: setOnEdgeLabel,
};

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

const getHelpContent = (
  detailLevel: EDetailLevel,
  showCallOrder: boolean,
  hasEdgeLabels: boolean,
  useOtelTerms: boolean
) => {
  const isSpanLevel = detailLevel === EDetailLevel.Span;
  return (
    <div className="TraceGraph--help-content" data-testid="help-content">
      {isSpanLevel ? (
        getHelpTable(useOtelTerms)
      ) : (
        <VisitNodeLegend hasEndpoint={detailLevel === EDetailLevel.Endpoint} />
      )}
      {showCallOrder && (
        <div className="TraceGraph--callOrderLegend">
          <CallOrderBadge callOrderNumber={1} />
          The number of the node in the order in which the nodes were first called
        </div>
      )}
      {hasEdgeLabels && (
        <div className="TraceGraph--edgeLabelLegend">
          <span className="TraceGraph--edgeLabel is-error">{hopStatisticsLabel({ hops: 3, errors: 1 })}</span>
          Calls on the edge, and how many of them failed
        </div>
      )}
      <div>
        <svg width="100%" height={isSpanLevel ? 40 : 60}>
          <line x1="0" y1="10" x2="90" y2="10" className="TraceGraph--legendLine" />
          <text alignmentBaseline="middle" x="100" y="10" className="TraceGraph--legendText">
            {isSpanLevel ? 'ChildOf' : 'Call'}
          </text>
          <line x1="0" y1="30" x2="90" y2="30" className="TraceGraph--legendLine is-nonBlocking" />
          <text alignmentBaseline="middle" x="100" y="30" className="TraceGraph--legendText">
            {isSpanLevel ? 'Non-Blocking' : 'Messages only'}
          </text>
          {!isSpanLevel && (
            <>
              <line x1="0" y1="50" x2="90" y2="50" className="TraceGraph--legendLine is-error" />
              <text alignmentBaseline="middle" x="100" y="50" className="TraceGraph--legendText">
                Failed
              </text>
            </>
          )}
        </svg>
      </div>
      {isSpanLevel ? (
        <div>
          <b>Self time</b> is the total time spent in a span when it was not waiting on children. For example,
          a 10ms span with two 4ms non-overlapping children would have <b>self-time = 10ms - 2 * 4ms = 2ms</b>
          .
        </div>
      ) : (
        <div>
          <b>Self time</b> of a node is the sum of the self times of its visits. The self time of a visit is
          its duration minus the time during which it waits for the visits that it calls. For example, a node
          with two visits of 10ms, each of which waits 4ms for one call, has{' '}
          <b>self time = 2 * (10ms - 4ms) = 12ms</b>.
        </div>
      )}
    </div>
  );
};

type TLevelGraphProps<T> = {
  // A change of the key draws a new graph, which opens at its own opening zoom.
  graphKey: string;
  vertices: TVertex<T>[];
  // The Span level sets no hasError, so none of its edges is red.
  edges: TEdge<{ isNonBlocking: boolean; hasError?: boolean }>[];
  hasEdgeLabels: boolean;
  renderNode: (vertex: TVertex<T>) => React.ReactNode;
  renderBorder: (layoutVertex: TLayoutVertex<T>) => React.ReactNode;
  uiFindVertexKeys: Set<TVertexKey> | null;
  // The number of each vertex in the order of the calls, or null when the graph shows no numbers.
  callOrderNumberOfVertexKey: Map<TVertexKey, number> | null;
  layoutManager: LayoutManager;
};

// The graph of one level of detail. The levels differ in the type of their vertices, and one Digraph
// element cannot be typed for two.
function LevelGraph<T>({
  graphKey,
  vertices,
  edges,
  hasEdgeLabels,
  renderNode,
  renderBorder,
  uiFindVertexKeys,
  callOrderNumberOfVertexKey,
  layoutManager,
}: TLevelGraphProps<T>) {
  // Plexus draws the nodes of a layer again when the layer gets another function, so the function is kept
  // while the numbers are the same.
  const renderCallOrderBadge = React.useMemo(
    () => callOrderNumberOfVertexKey && getCallOrderBadgeRenderer(callOrderNumberOfVertexKey),
    [callOrderNumberOfVertexKey]
  );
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
        // Plexus computes the midpoint of every edge for this layer, so a graph without labels has no such
        // layer.
        ...(hasEdgeLabels ? [EDGE_LABELS_LAYER] : []),
        // The badges are a layer of their own, because Digraph reads the vertices only when it mounts and
        // reads the layers on every render: the badges appear without a new layout or a new opening zoom.
        ...(renderCallOrderBadge
          ? [
              {
                key: 'call-order',
                layerType: 'html' as const,
                renderNode: renderCallOrderBadge,
                setOnNode: CALL_ORDER_BADGE_NODE_PROPS,
              },
            ]
          : []),
      ]}
      setOnGraph={classNameIsSmall}
      edges={edges}
      vertices={vertices}
    />
  );
}

function visitNodeSpans(vertex: TVisitNodeVertex) {
  return vertex.data.spans;
}

function graphDerivationsOfLevel(detailLevel: TVisitNodeLevel) {
  const endpoint = detailLevel === EDetailLevel.Endpoint;
  return {
    instancesMerged: graphDerivationOfKey({ endpoint, instance: false }),
    splitByInstance: graphDerivationOfKey({ endpoint, instance: true }),
  };
}

// The derivation of each level, with and without the split by instance. The key of the derivation has the
// endpoint at the Endpoint level only, and the instance with the split only. The derivations are selected
// once, when the module loads, so that a render does not search derivations.json.
const GRAPH_DERIVATIONS = {
  [EDetailLevel.Service]: graphDerivationsOfLevel(EDetailLevel.Service),
  [EDetailLevel.Endpoint]: graphDerivationsOfLevel(EDetailLevel.Endpoint),
};

function graphDerivation(detailLevel: TVisitNodeLevel, splitByInstance: boolean) {
  const derivations = GRAPH_DERIVATIONS[detailLevel];
  return splitByInstance ? derivations.splitByInstance : derivations.instancesMerged;
}

// The derivation whose merged nodes the one-service heuristic counts. The graphDerivation function returns
// the same object for the same options, so a derivation is compared with this one by identity.
const SERVICE_LEVEL_DERIVATION = graphDerivation(EDetailLevel.Service, false);

function TraceGraph({ headerHeight, trace, uiFind, onSearchResults, traceGraphConfig, useOtelTerms }: Props) {
  const [showHelp, setShowHelp] = React.useState(false);

  const visits = React.useMemo(() => splitIntoVisits(trace), [trace]);
  // The heuristic needs the number of the merged nodes of this graph whatever the options are, and the
  // Service level without the split draws the graph, so it is computed once for each trace.
  const serviceLevelGraph = React.useMemo(
    () => buildHopGraph(visits, SERVICE_LEVEL_DERIVATION, { combineRepeatedNodes: false }),
    [visits]
  );
  const heuristics = React.useMemo(
    () => (serviceLevelGraph.nodes.length === 1 ? { detailLevel: EDetailLevel.Span } : {}),
    [serviceLevelGraph]
  );
  const { options, setOption, urlOverridesSavedOptions, saveUrlOptions } = useTraceGraphOptions(heuristics);
  const { detailLevel, splitByInstance, combineRepeatedNodes, colorBy, showCallOrder, spacing } = options;
  // The option has no effect at the Span level, whose nodes are not based on visits.
  const isCombinedGraph = detailLevel !== EDetailLevel.Span && combineRepeatedNodes;

  const layoutDirection =
    detailLevel === EDetailLevel.Span
      ? EGraphDirection.LeftToRight
      : layoutDirectionOf(options.direction, isCombinedGraph);

  // A manager lays out in the direction and with the spacing that it was created with, so a change of
  // either creates another manager.
  const layoutManager = React.useMemo(
    () =>
      new LayoutManager({
        totalMemory: traceGraphConfig?.layoutManagerMemory,
        useDotEdges: true,
        splines: 'true',
        rankdir: RANKDIR_OF_LAYOUT_DIRECTION[layoutDirection],
        ...LAYOUT_OPTIONS_OF_SPACING[spacing],
      }),
    [layoutDirection, spacing, traceGraphConfig?.layoutManagerMemory]
  );
  React.useEffect(() => () => layoutManager.stopAndRelease(), [layoutManager]);

  const spanGraph = React.useMemo(
    () => (detailLevel === EDetailLevel.Span ? calculateTraceDagEV(trace) : null),
    [detailLevel, trace]
  );
  const visitNodeGraph = React.useMemo(() => {
    if (detailLevel === EDetailLevel.Span) return null;
    const derivation = graphDerivation(detailLevel, splitByInstance);
    const graph =
      derivation === SERVICE_LEVEL_DERIVATION && !isCombinedGraph
        ? serviceLevelGraph
        : buildHopGraph(visits, derivation, { combineRepeatedNodes: isCombinedGraph });
    // Only an edge into a combined node has a label, because the count of a merged node is the number of
    // hops on its one edge.
    return buildVisitNodeGraph(
      trace,
      visits,
      graph,
      derivation,
      isCombinedGraph ? hopStatisticsLabel : undefined
    );
  }, [detailLevel, splitByInstance, isCombinedGraph, trace, visits, serviceLevelGraph]);
  const hasEdgeLabels = React.useMemo(
    () => visitNodeGraph !== null && visitNodeGraph.edges.some(edge => edge.label !== undefined),
    [visitNodeGraph]
  );
  const uiFindVertexKeys = React.useMemo(() => {
    if (!uiFind) return null;
    return spanGraph
      ? getUiFindVertexKeys(uiFind, spanGraph.vertices, denseMemberSpans)
      : getUiFindVertexKeys(uiFind, visitNodeGraph!.vertices, visitNodeSpans);
  }, [uiFind, spanGraph, visitNodeGraph]);
  // The numbers are computed when the option is turned on and when the graph changes while it is on. The
  // cost is one pass over the visits, or over the spans at the Span level, and a sort of the nodes.
  const callOrderNumberOfVertexKey = React.useMemo(() => {
    if (!showCallOrder) return null;
    if (spanGraph) return getCallOrderNumbers(spanGraph.vertices, spanNodeSortKey);
    const depthOfVisit = visitDepths(visits);
    return getCallOrderNumbers(visitNodeGraph!.vertices, vertex =>
      visitNodeSortKey(vertex, visits, depthOfVisit)
    );
  }, [showCallOrder, spanGraph, visitNodeGraph, visits]);

  React.useEffect(() => {
    onSearchResults(uiFindVertexKeys);
  }, [uiFindVertexKeys, onSearchResults]);

  const wrapperClassName = cx('TraceGraph--graphWrapper', { 'is-uiFind-mode': uiFind });

  return (
    <div className={wrapperClassName} style={{ paddingTop: headerHeight + 47 }}>
      <TraceGraphDisplayOptions
        options={options}
        setOption={setOption}
        urlOverridesSavedOptions={urlOverridesSavedOptions}
        saveUrlOptions={saveUrlOptions}
      />
      {spanGraph ? (
        <LevelGraph<TDagPlexusVertex<TSumSpan & TDenseSpanMembers>>
          graphKey={`${detailLevel}/${spacing}`}
          vertices={spanGraph.vertices}
          edges={spanGraph.edges}
          hasEdgeLabels={false}
          renderNode={cacheAs(`trace-graph/nodes/render/${colorBy}`, getNodeRenderer(colorBy, useOtelTerms))}
          renderBorder={renderNodeVectorBorder}
          uiFindVertexKeys={uiFindVertexKeys}
          callOrderNumberOfVertexKey={callOrderNumberOfVertexKey}
          layoutManager={layoutManager}
        />
      ) : (
        <LevelGraph<TVisitNodeVertex>
          graphKey={`${detailLevel}/${splitByInstance}/${isCombinedGraph}/${layoutDirection}/${spacing}`}
          vertices={visitNodeGraph!.vertices}
          edges={visitNodeGraph!.edges}
          hasEdgeLabels={hasEdgeLabels}
          renderNode={cacheAs(`trace-graph/visit-nodes/render/${colorBy}`, getVisitNodeRenderer(colorBy))}
          renderBorder={renderVisitNodeBorder}
          uiFindVertexKeys={uiFindVertexKeys}
          callOrderNumberOfVertexKey={callOrderNumberOfVertexKey}
          layoutManager={layoutManager}
        />
      )}
      <a
        className="TraceGraph--experimental"
        href="https://github.com/jaegertracing/jaeger-ui/issues/293"
        target="_blank"
        rel="noopener noreferrer"
      >
        Experimental
      </a>
      <div className="TraceGraph--sidebar-container">
        <ul className="TraceGraph--menu">
          <li>
            <IoHelpCircleOutline onClick={() => setShowHelp(true)} data-testid="help-icon" />
          </li>
        </ul>
        {showHelp && (
          <Card
            title="Help"
            bordered={false}
            extra={
              <a onClick={() => setShowHelp(false)} role="button" aria-label="Close">
                <IoClose />
              </a>
            }
          >
            {getHelpContent(detailLevel, showCallOrder, hasEdgeLabels, useOtelTerms)}
          </Card>
        )}
      </div>
    </div>
  );
}

export default React.memo(TraceGraph);
