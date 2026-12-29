// Copyright (c) 2018 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { Card } from 'antd';
import { IoClose, IoHelpCircleOutline } from 'react-icons/io5';
import cx from 'classnames';
import { LayoutManager, cacheAs } from '@jaegertracing/plexus';

import { getMergedServiceNodeRenderer, renderMergedServiceNodeBorder } from './MergedServiceNode';
import { buildMergedServiceNodeGraph, type TMergedServiceNodeVertex } from './mergedServiceNodeGraph';
import { getNodeRenderer, renderNodeVectorBorder } from './OpNode';
import { LevelGraph } from './LevelGraph';
import { getHelpContent } from './TraceGraphHelp';
import { EDetailLevel } from './options';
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
  // The heuristic needs the number of these nodes whatever the options are, and the Service level without
  // the split draws them, so they are computed once for each trace.
  const serviceLevelNodes = React.useMemo(
    () => mergeServiceNodes(serviceNodes, SERVICE_LEVEL_DERIVATION),
    [serviceNodes]
  );
  const heuristics = React.useMemo(
    () => (serviceLevelNodes.length === 1 ? { detailLevel: EDetailLevel.Span } : {}),
    [serviceLevelNodes]
  );
  const { options, setOption, urlOverridesUserDefaults, saveUrlOptions } = useTraceGraphOptions(heuristics);
  const { detailLevel, splitByInstance, colorBy } = options;

  const layoutManagerRef = React.useRef<LayoutManager | null>(null);
  if (layoutManagerRef.current === null) {
    layoutManagerRef.current = new LayoutManager({
      totalMemory: traceGraphConfig?.layoutManagerMemory,
      useDotEdges: true,
      splines: 'true',
    });
  }

  React.useEffect(() => {
    const manager = layoutManagerRef.current;
    return () => {
      manager?.stopAndRelease();
    };
  }, []);

  const spanGraph = React.useMemo(
    () => (detailLevel === EDetailLevel.Span ? calculateTraceDagEV(trace) : null),
    [detailLevel, trace]
  );
  const mergedServiceNodeGraph = React.useMemo(() => {
    if (detailLevel === EDetailLevel.Span) return null;
    const derivation = graphDerivation(detailLevel, splitByInstance);
    const mergedNodes =
      derivation === SERVICE_LEVEL_DERIVATION
        ? serviceLevelNodes
        : mergeServiceNodes(serviceNodes, derivation);
    return buildMergedServiceNodeGraph(trace, serviceNodes, mergedNodes, derivation);
  }, [detailLevel, splitByInstance, trace, serviceNodes, serviceLevelNodes]);
  const uiFindVertexKeys = React.useMemo(() => {
    if (!uiFind) return null;
    return spanGraph
      ? getUiFindVertexKeys(uiFind, spanGraph.vertices, denseMemberSpans)
      : getUiFindVertexKeys(uiFind, mergedServiceNodeGraph!.vertices, mergedServiceNodeSpans);
  }, [uiFind, spanGraph, mergedServiceNodeGraph]);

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
          graphKey={`${trace.traceID}/${detailLevel}`}
          vertices={spanGraph.vertices}
          edges={spanGraph.edges}
          renderNode={cacheAs(`trace-graph/nodes/render/${colorBy}`, getNodeRenderer(colorBy, useOtelTerms))}
          renderBorder={renderNodeVectorBorder}
          uiFindVertexKeys={uiFindVertexKeys}
          layoutManager={layoutManagerRef.current}
        />
      ) : (
        <LevelGraph<TMergedServiceNodeVertex>
          graphKey={`${trace.traceID}/${detailLevel}/${splitByInstance}`}
          vertices={mergedServiceNodeGraph!.vertices}
          edges={mergedServiceNodeGraph!.edges}
          renderNode={cacheAs(
            `trace-graph/merged-service-nodes/render/${colorBy}`,
            getMergedServiceNodeRenderer(colorBy)
          )}
          renderBorder={renderMergedServiceNodeBorder}
          uiFindVertexKeys={uiFindVertexKeys}
          layoutManager={layoutManagerRef.current}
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
            {getHelpContent(detailLevel, useOtelTerms)}
          </Card>
        )}
      </div>
    </div>
  );
}

export default React.memo(TraceGraph);
