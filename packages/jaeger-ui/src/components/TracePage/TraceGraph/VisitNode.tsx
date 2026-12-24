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

// The node of the Service and Endpoint levels: the service with its instance and a pill that counts the
// failed visits, the endpoint when the node has one, and the number of visits before the time of the node.
const VisitNode = React.memo<TProps>(
  ({
    service,
    instance,
    endpoint,
    count,
    errors,
    isSynthetic,
    duration,
    percentOfTrace,
    percentSelfTime,
    colorBy,
  }) => (
    <div className={cx('VisitNode', { 'is-synthetic': isSynthetic, 'is-error': errors > 0 })}>
      <div
        className="VisitNode--body"
        style={{
          background: nodeFill(colorBy, service, percentOfTrace, percentSelfTime, TIME_COLOR_AT_OPACITY),
        }}
      >
        <div className="VisitNode--service">
          <strong>{service}</strong>
          {instance !== undefined && <span className="VisitNode--instance">{instance}</span>}
          {errors > 0 && (
            <span
              className="VisitNode--errors"
              title={`${errors} of ${count} ${count === 1 ? 'visit' : 'visits'} failed`}
            >
              {errors}
            </span>
          )}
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

// The outline is dashed for a node whose visits are all synthetic: a callee that reported no spans. A node
// with a failed visit gets no outline from this layer, because the red outline that the stylesheet draws
// inside the node is its only outline.
export function renderVisitNodeBorder(layoutVertex: TLayoutVertex<TVisitNodeVertex>) {
  const { width, height, vertex } = layoutVertex;
  const { isSynthetic, errors } = vertex.data;
  if (errors > 0) return null;
  return (
    <rect
      className={cx('VisitNode--border', { 'is-synthetic': isSynthetic })}
      vectorEffect="non-scaling-stroke"
      width={width}
      height={height}
    />
  );
}

type TLegendProps = { hasEndpoint: boolean };

// The legend of the help card: what each line of a node shows, and what the dashed outline, the red
// outline and the pill mean.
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
      <div className="VisitNode VisitNode--legendNode is-error">
        <div className="VisitNode--body">
          <div className="VisitNode--service">
            <strong>Service</strong>
            <span className="VisitNode--errors">Failed visits</span>
          </div>
        </div>
      </div>
    </div>
  );
}
