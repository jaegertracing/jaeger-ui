// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import cx from 'classnames';
import type { TLayoutVertex } from '@jaegertracing/plexus/lib/types';

import type { TVisitNodeData, TVisitNodeVertex } from './visitNodeGraph';
import { colorOfToken, nodeFill } from './nodeFill';
import type { EColorBy } from './options';
import { formatDuration } from '../../../utils/date';

import './VisitNode.css';

type TProps = TVisitNodeData & { colorBy: EColorBy };

const TIME_COLOR_AT_OPACITY = colorOfToken('--feedback-error');

// The node of the Service and Endpoint levels: the service with its instance, the endpoint when the node
// has one, and the number of visits before the time of the node.
const VisitNode = React.memo<TProps>(
  ({ service, instance, endpoint, count, duration, percentOfTrace, percentSelfTime, colorBy }) => (
    <div className="VisitNode">
      <div
        className="VisitNode--body"
        style={{
          background: nodeFill(colorBy, service, percentOfTrace, percentSelfTime, TIME_COLOR_AT_OPACITY),
        }}
      >
        <div className="VisitNode--service">
          <strong>{service}</strong>
          {instance !== undefined && <span className="VisitNode--instance">{instance}</span>}
        </div>
        {endpoint !== undefined && <div className="VisitNode--endpoint">{endpoint}</div>}
        <div className="VisitNode--statistics">
          {count > 1 && <span className="VisitNode--count">×{count}</span>}
          <span className="VisitNode--duration">{formatDuration(duration)}</span>
        </div>
      </div>
    </div>
  )
);

export default VisitNode;

export function getVisitNodeRenderer(colorBy: EColorBy) {
  return function renderVisitNode(vertex: TVisitNodeVertex) {
    return <VisitNode {...vertex.data} colorBy={colorBy} />;
  };
}

// The outline is dashed for a node whose visits are all synthetic: a callee that reported no spans.
export function renderVisitNodeBorder(layoutVertex: TLayoutVertex<TVisitNodeVertex>) {
  return (
    <rect
      className={cx('VisitNode--border', { 'is-synthetic': layoutVertex.vertex.data.isSynthetic })}
      vectorEffect="non-scaling-stroke"
      width={layoutVertex.width}
      height={layoutVertex.height}
    />
  );
}

type TLegendProps = { hasEndpoint: boolean };

// The legend of the help card: what each line of a node shows, and what the dashed outline means.
export function VisitNodeLegend({ hasEndpoint }: TLegendProps) {
  return (
    <div className="VisitNode--legend">
      <div className="VisitNode VisitNode--legendNode">
        <div className="VisitNode--body">
          <div className="VisitNode--service">
            <strong>Service</strong>
            <span className="VisitNode--instance">Instance</span>
          </div>
          {hasEndpoint && <div className="VisitNode--endpoint">Endpoint</div>}
          <div className="VisitNode--statistics">
            <span className="VisitNode--count">×Visits</span>
            <span className="VisitNode--duration">Time</span>
          </div>
        </div>
      </div>
      <div className="VisitNode VisitNode--legendNode is-synthetic">
        <div className="VisitNode--body">A callee that reported no spans</div>
      </div>
    </div>
  );
}
