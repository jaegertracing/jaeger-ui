// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import cx from 'classnames';
import type { TLayoutVertex } from '@jaegertracing/plexus/lib/types';

import type { TMergedServiceNodeData, TMergedServiceNodeVertex } from './mergedServiceNodeGraph';
import { nodeFill } from './nodeFill';
import type { EColorBy } from './options';
import { formatDuration } from '../../../utils/date';

import './MergedServiceNode.css';

type TNodeLinesProps = {
  service: string;
  instance?: string;
  endpoint?: string;
  count?: number | string;
  errors?: string;
  duration: string;
};

function NodeLines({ service, instance, endpoint, count, errors, duration }: TNodeLinesProps) {
  return (
    <>
      <div className="MergedServiceNode--service">
        <strong>{service}</strong>
        {instance !== undefined && <span className="MergedServiceNode--instance">{instance}</span>}
      </div>
      {endpoint !== undefined && <div className="MergedServiceNode--endpoint">{endpoint}</div>}
      <div className="MergedServiceNode--statistics">
        {count !== undefined && <span className="MergedServiceNode--count">×{count}</span>}
        {errors !== undefined && <span className="MergedServiceNode--errors">{errors}</span>}
        <span className="MergedServiceNode--duration">{duration}</span>
      </div>
    </>
  );
}

function errorCountText(errors: number): string | undefined {
  if (errors === 0) return undefined;
  return errors === 1 ? '1 error' : `${errors} errors`;
}

type TProps = TMergedServiceNodeData & { colorBy: EColorBy };

// The node of the Service and Endpoint levels.
const MergedServiceNode = React.memo<TProps>(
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
    <div className={cx('MergedServiceNode', { 'is-synthetic': isSynthetic, 'is-error': errors > 0 })}>
      <div
        className="MergedServiceNode--body"
        style={{
          background: nodeFill(colorBy, service, percentOfTrace, percentSelfTime, 'var(--feedback-error)'),
        }}
      >
        <NodeLines
          service={service}
          instance={instance}
          endpoint={endpoint}
          count={count > 1 ? count : undefined}
          errors={errorCountText(errors)}
          duration={formatDuration(duration)}
        />
      </div>
    </div>
  )
);

export default MergedServiceNode;

export function getMergedServiceNodeRenderer(colorBy: EColorBy) {
  return function renderMergedServiceNode(vertex: TMergedServiceNodeVertex) {
    return <MergedServiceNode {...vertex.data} colorBy={colorBy} />;
  };
}

// The border is dashed for a node whose service nodes are all synthetic: a callee that reported no spans.
// A node with a failed call gets no border from this layer, because a grey line beside its red outline would
// read as a double border.
export function renderMergedServiceNodeBorder(layoutVertex: TLayoutVertex<TMergedServiceNodeVertex>) {
  const { width, height, vertex } = layoutVertex;
  const { isSynthetic, errors } = vertex.data;
  if (errors > 0) return null;
  return (
    <rect
      className={cx('MergedServiceNode--border', { 'is-synthetic': isSynthetic })}
      vectorEffect="non-scaling-stroke"
      width={width}
      height={height}
    />
  );
}

type TLegendProps = { hasEndpoint: boolean };

// The legend of the help card shows what each line of a node holds and what the dashed border and the red outline mean.
export function MergedServiceNodeLegend({ hasEndpoint }: TLegendProps) {
  return (
    <div className="MergedServiceNode--legend">
      <div className="MergedServiceNode MergedServiceNode--legendNode">
        <div className="MergedServiceNode--body">
          <NodeLines
            service="Service"
            instance="Instance"
            endpoint={hasEndpoint ? 'Endpoint' : undefined}
            count="Count"
            errors="Errors"
            duration="Time"
          />
        </div>
      </div>
      <div className="MergedServiceNode MergedServiceNode--legendNode is-synthetic">
        <div className="MergedServiceNode--body">A callee that reported no spans</div>
      </div>
      <div className="MergedServiceNode MergedServiceNode--legendNode is-error">
        <div className="MergedServiceNode--body">A node with errors</div>
      </div>
    </div>
  );
}
