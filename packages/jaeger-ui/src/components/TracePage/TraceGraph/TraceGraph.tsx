// Copyright (c) 2018 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { Card } from 'antd';
import { IoClose, IoHelpCircleOutline } from 'react-icons/io5';
import cx from 'classnames';
import { LayoutManager, cacheAs } from '@jaegertracing/plexus';
import type { TLayoutOptions } from '@jaegertracing/plexus/lib/LayoutManager/types';

import { callOrderNumbers, mergedServiceNodeSortKey, serviceNodeDepths, spanNodeSortKey } from './callOrder';
import { callOrderBadgeLayer } from './CallOrderBadge';
import { EDGE_LABELS_LAYER, hopStatisticsLabel } from './edgeLabels';
import { getMergedServiceNodeRenderer, renderMergedServiceNodeBorder } from './MergedServiceNode';
import { buildMergedServiceNodeGraph, type TMergedServiceNodeVertex } from './mergedServiceNodeGraph';
import { getNodeRenderer, renderNodeVectorBorder } from './OpNode';
import { LevelGraph } from './LevelGraph';
import { getHelpContent } from './TraceGraphHelp';
import {
  EDetailLevel,
  EGraphDirection,
  EGraphSpacing,
  layoutDirectionOf,
  type TLayoutDirection,
} from './options';
import TraceGraphDisplayOptions from './TraceGraphDisplayOptions';
import { TSumSpan } from './types';
import { useTraceGraphOptions } from './useTraceGraphOptions';
import { graphDerivationByKeyFields } from '../../../model/service-hops/derivations';
import { mergeServiceNodes } from '../../../model/service-hops/merged-nodes';
import { splitIntoServiceNodes } from '../../../model/service-hops/service-nodes';
import denseMemberSpans from '../../../model/trace-dag/denseMemberSpans';
import { TDenseSpanMembers } from '../../../model/trace-dag/types';
import TDagPlexusVertex from '../../../model/trace-dag/types/TDagPlexusVertex';
import { TNil } from '../../../types';
import { TOnSearchResults } from '../types';
import { TraceGraphConfig } from '../../../types/config';
import calculateTraceDagEV from './calculateTraceDagEV';
import { getUiFindVertexKeys } from '../../TraceDiff/TraceDiffGraph/traceDiffGraphUtils';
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

function mergedServiceNodeSpans(vertex: TMergedServiceNodeVertex) {
  return vertex.data.spans;
}

// The levels at which a node stands for service nodes. A node of the Span level stands for spans.
type TMergedServiceNodeLevel = Exclude<EDetailLevel, EDetailLevel.Span>;

// The graph derivation of a level of detail, with or without the split by instance. The key of the derivation
// has the endpoint at the Endpoint level only, and the instance with the split only.
function graphDerivation(detailLevel: TMergedServiceNodeLevel, splitByInstance: boolean) {
  return graphDerivationByKeyFields({
    endpoint: detailLevel === EDetailLevel.Endpoint,
    instance: splitByInstance,
  });
}

// The derivation whose merged nodes the single-node heuristic counts. graphDerivationByKeyFields returns the
// same object for the same key fields, so a derivation is compared with this one by identity.
const SERVICE_LEVEL_DERIVATION = graphDerivation(EDetailLevel.Service, false);

function TraceGraph({ headerHeight, trace, uiFind, onSearchResults, traceGraphConfig, useOtelTerms }: Props) {
  const [showHelp, setShowHelp] = React.useState(false);

  const serviceNodes = React.useMemo(() => splitIntoServiceNodes(trace), [trace]);
  // The heuristic needs the number of these nodes whatever the options are, and the Service level draws them
  // when no option splits or combines them, so they are computed once for each trace.
  const serviceLevelNodes = React.useMemo(
    () => mergeServiceNodes(serviceNodes, SERVICE_LEVEL_DERIVATION),
    [serviceNodes]
  );
  const heuristics = React.useMemo(
    () => (serviceLevelNodes.length === 1 ? { detailLevel: EDetailLevel.Span } : {}),
    [serviceLevelNodes]
  );
  const { options, setOption, urlOverridesUserDefaults, saveUrlOptions } = useTraceGraphOptions(heuristics);
  const { detailLevel, splitByInstance, combineRepeatedNodes, colorBy, showCallOrder, direction, spacing } =
    options;
  // The option has no effect at the Span level, whose nodes stand for spans and not for service nodes.
  const isCombinedGraph = detailLevel !== EDetailLevel.Span && combineRepeatedNodes;

  // The Span level always lays out from left to right, and the direction option does not apply to it.
  const layoutDirection: TLayoutDirection =
    detailLevel === EDetailLevel.Span
      ? EGraphDirection.LeftToRight
      : layoutDirectionOf(direction, isCombinedGraph);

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
  const mergedServiceNodeGraph = React.useMemo(() => {
    if (detailLevel === EDetailLevel.Span) return null;
    const derivation = graphDerivation(detailLevel, splitByInstance);
    const mergedNodes =
      derivation === SERVICE_LEVEL_DERIVATION && !isCombinedGraph
        ? serviceLevelNodes
        : mergeServiceNodes(serviceNodes, derivation, { combineRepeatedNodes: isCombinedGraph });
    return buildMergedServiceNodeGraph(
      trace,
      serviceNodes,
      mergedNodes,
      derivation,
      // An edge into a node that is not combined has no label, because the count of the node is the number of
      // hops on its one edge.
      isCombinedGraph ? hopStatisticsLabel : undefined
    );
  }, [detailLevel, splitByInstance, isCombinedGraph, trace, serviceNodes, serviceLevelNodes]);
  const hasEdgeLabels = React.useMemo(
    () =>
      mergedServiceNodeGraph !== null && mergedServiceNodeGraph.edges.some(edge => edge.label !== undefined),
    [mergedServiceNodeGraph]
  );
  const uiFindVertexKeys = React.useMemo(() => {
    if (!uiFind) return null;
    return spanGraph
      ? getUiFindVertexKeys(uiFind, spanGraph.vertices, denseMemberSpans)
      : getUiFindVertexKeys(uiFind, mergedServiceNodeGraph!.vertices, mergedServiceNodeSpans);
  }, [uiFind, spanGraph, mergedServiceNodeGraph]);
  // The cost of the numbers is two passes over the service nodes, or one pass over the spans at the Span level,
  // and a sort of the nodes.
  const callOrderLayers = React.useMemo(() => {
    if (!showCallOrder) return [];
    if (spanGraph) return [callOrderBadgeLayer(callOrderNumbers(spanGraph.vertices, spanNodeSortKey))];
    const depthOfServiceNode = serviceNodeDepths(serviceNodes);
    const numbers = callOrderNumbers(mergedServiceNodeGraph!.vertices, vertex =>
      mergedServiceNodeSortKey(vertex, serviceNodes, depthOfServiceNode)
    );
    return [callOrderBadgeLayer(numbers)];
  }, [showCallOrder, spanGraph, mergedServiceNodeGraph, serviceNodes]);
  const overlayLayers = hasEdgeLabels ? [EDGE_LABELS_LAYER, ...callOrderLayers] : callOrderLayers;

  React.useEffect(() => {
    onSearchResults(uiFindVertexKeys);
  }, [uiFindVertexKeys, onSearchResults]);

  const wrapperClassName = cx('TraceGraph--graphWrapper', { 'is-uiFind-mode': uiFind });

  return (
    <div className={wrapperClassName} style={{ paddingTop: headerHeight + 47 }}>
      <TraceGraphDisplayOptions
        options={options}
        setOption={setOption}
        urlOverridesUserDefaults={urlOverridesUserDefaults}
        saveUrlOptions={saveUrlOptions}
      />
      {spanGraph ? (
        <LevelGraph<TDagPlexusVertex<TSumSpan & TDenseSpanMembers>>
          graphKey={`${trace.traceID}/${detailLevel}/${spacing}`}
          vertices={spanGraph.vertices}
          edges={spanGraph.edges}
          renderNode={cacheAs(`trace-graph/nodes/render/${colorBy}`, getNodeRenderer(colorBy, useOtelTerms))}
          renderBorder={renderNodeVectorBorder}
          uiFindVertexKeys={uiFindVertexKeys}
          overlayLayers={overlayLayers}
          layoutManager={layoutManager}
        />
      ) : (
        <LevelGraph<TMergedServiceNodeVertex>
          graphKey={`${trace.traceID}/${detailLevel}/${splitByInstance}/${isCombinedGraph}/${layoutDirection}/${spacing}`}
          vertices={mergedServiceNodeGraph!.vertices}
          edges={mergedServiceNodeGraph!.edges}
          renderNode={cacheAs(
            `trace-graph/merged-service-nodes/render/${colorBy}`,
            getMergedServiceNodeRenderer(colorBy)
          )}
          renderBorder={renderMergedServiceNodeBorder}
          uiFindVertexKeys={uiFindVertexKeys}
          overlayLayers={overlayLayers}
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
