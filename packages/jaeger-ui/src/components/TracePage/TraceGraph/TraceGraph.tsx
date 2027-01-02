// Copyright (c) 2018 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { Card, Button, Tooltip } from 'antd';
import { IoClose, IoHelpCircleOutline } from 'react-icons/io5';
import cx from 'classnames';
import type { TLayoutEdge } from '@jaegertracing/plexus/lib/types';
import { Digraph, LayoutManager, cacheAs, MINIMAP_MAX_LENGTH_PX } from '@jaegertracing/plexus';
import { TAnyProps } from '@jaegertracing/plexus/lib/Digraph/types';

import {
  getNodeRenderer,
  getNodeFindEmphasisRenderer,
  renderNodeVectorBorder,
  MODE_SERVICE,
  MODE_TIME,
  MODE_SELFTIME,
  getHelpTable,
} from './OpNode';
import { TSumSpan } from './types';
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

const { classNameIsSmall, scaleOpacity, scaleStrokeOpacity } = Digraph.propsFactories;

// The distance in px from the bottom of the view to the bottom of the minimap. It must match the
// `bottom: 1rem` of `.u-miniMap` in `common/utils.css`, at a root font size of 16px.
export const MINIMAP_BOTTOM_OFFSET_PX = 16;

// The graph opens at its natural size or smaller, and clear of the minimap and the zoom buttons.
const ZOOM_FIT_OPTIONS = {
  fitDivisor: 1,
  openingScaleMax: 1,
  bottomMargin: MINIMAP_BOTTOM_OFFSET_PX + MINIMAP_MAX_LENGTH_PX,
};

const ARROWHEAD_WIDTH_PX = 10;
const ARROWHEAD_HEIGHT_PX = 7;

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

export function setOnEdgePath({ edge }: TLayoutEdge<{ isNonBlocking: boolean }>) {
  return edge.isNonBlocking ? { strokeDasharray: 4 } : {};
}

const getHelpContent = (useOtelTerms: boolean) => (
  <div className="TraceGraph--help-content" data-testid="help-content">
    {getHelpTable(useOtelTerms)}
    <div>
      <table>
        <tbody>
          <tr>
            <td>
              <Button
                htmlType="button"
                shape="circle"
                size="small"
                className="active"
                tabIndex={-1}
                aria-hidden="true"
                style={{ pointerEvents: 'none' }}
              >
                S
              </Button>
            </td>
            <td>Service</td>
            <td>Colored by service</td>
          </tr>
          <tr>
            <td>
              <Button
                htmlType="button"
                shape="circle"
                size="small"
                tabIndex={-1}
                aria-hidden="true"
                style={{ pointerEvents: 'none' }}
              >
                T
              </Button>
            </td>
            <td>Time</td>
            <td>Colored by total time</td>
          </tr>
          <tr>
            <td>
              <Button
                htmlType="button"
                shape="circle"
                size="small"
                tabIndex={-1}
                aria-hidden="true"
                style={{ pointerEvents: 'none' }}
              >
                ST
              </Button>
            </td>
            <td>Selftime</td>
            <td>Colored by self time (*)</td>
          </tr>
        </tbody>
      </table>
    </div>
    <div>
      <svg width="100%" height="40">
        <line x1="0" y1="10" x2="90" y2="10" className="TraceGraph--legendLine" />
        <text alignmentBaseline="middle" x="100" y="10" className="TraceGraph--legendText">
          ChildOf
        </text>
        <line x1="0" y1="30" x2="90" y2="30" className="TraceGraph--legendLine is-nonBlocking" />
        <text alignmentBaseline="middle" x="100" y="30" className="TraceGraph--legendText">
          Non-Blocking
        </text>
      </svg>
    </div>
    <div>
      (*) <b>Self time</b> is the total time spent in a span when it was not waiting on children. For example,
      a 10ms span with two 4ms non-overlapping children would have <b>self-time = 10ms - 2 * 4ms = 2ms</b>.
    </div>
  </div>
);

function TraceGraph({ headerHeight, trace, uiFind, onSearchResults, traceGraphConfig, useOtelTerms }: Props) {
  const [showHelp, setShowHelp] = React.useState(false);
  const [mode, setMode] = React.useState(MODE_SERVICE);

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

  const ev = React.useMemo(() => calculateTraceDagEV(trace), [trace]);
  const uiFindVertexKeys = React.useMemo(() => {
    return uiFind ? getUiFindVertexKeys(uiFind, ev.vertices) : null;
  }, [uiFind, ev]);

  React.useEffect(() => {
    onSearchResults(uiFindVertexKeys);
  }, [uiFindVertexKeys, onSearchResults]);

  const wrapperClassName = cx('TraceGraph--graphWrapper', { 'is-uiFind-mode': uiFind });

  return (
    <div className={wrapperClassName} style={{ paddingTop: headerHeight + 47 }}>
      <Digraph<TDagPlexusVertex<TSumSpan & TDenseSpanMembers>, { isNonBlocking: boolean }>
        minimap
        zoom
        zoomFitOptions={ZOOM_FIT_OPTIONS}
        className="TraceGraph--dag"
        minimapClassName="u-miniMap"
        layoutManager={layoutManagerRef.current}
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
            renderNode: renderNodeVectorBorder,
          },
          {
            key: 'nodes',
            layerType: 'html',
            measurable: true,
            renderNode: cacheAs(`trace-graph/nodes/render/${mode}`, getNodeRenderer(mode, useOtelTerms)),
          },
        ]}
        setOnGraph={classNameIsSmall}
        edges={ev.edges}
        vertices={ev.vertices}
      />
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
          <li>
            <Tooltip placement="left" title="Service">
              <Button
                className={cx('TraceGraph--btn-service', { active: mode === MODE_SERVICE })}
                htmlType="button"
                shape="circle"
                size="small"
                onClick={() => setMode(MODE_SERVICE)}
                aria-label="Color by service"
                aria-pressed={mode === MODE_SERVICE}
              >
                S
              </Button>
            </Tooltip>
          </li>
          <li>
            <Tooltip placement="left" title="Time">
              <Button
                className={cx('TraceGraph--btn-time', { active: mode === MODE_TIME })}
                htmlType="button"
                shape="circle"
                size="small"
                onClick={() => setMode(MODE_TIME)}
                aria-label="Color by total time"
                aria-pressed={mode === MODE_TIME}
              >
                T
              </Button>
            </Tooltip>
          </li>
          <li>
            <Tooltip placement="left" title="Selftime">
              <Button
                className={cx('TraceGraph--btn-selftime', { active: mode === MODE_SELFTIME })}
                htmlType="button"
                shape="circle"
                size="small"
                onClick={() => setMode(MODE_SELFTIME)}
                aria-label="Color by self time"
                aria-pressed={mode === MODE_SELFTIME}
              >
                ST
              </Button>
            </Tooltip>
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
            {getHelpContent(useOtelTerms)}
          </Card>
        )}
      </div>
    </div>
  );
}

export default React.memo(TraceGraph);
