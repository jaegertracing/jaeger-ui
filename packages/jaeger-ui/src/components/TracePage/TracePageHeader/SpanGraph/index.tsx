// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';

import CanvasSpanGraph from './CanvasSpanGraph';
import TickLabels from './TickLabels';
import ViewingLayer from './ViewingLayer';
import { TUpdateViewRangeTimeFunction, IViewRange, ViewRangeTimeUpdate } from '../../types';
import { IOtelSpan, IOtelTrace } from '../../../../types/otel';
import { useSpanColorGroup } from '../../../../hooks/useSpanColorGroup';
import { TSpanColorGroupFn } from '../../../../utils/span-color-group';

import './SpanGraph.css';

const DEFAULT_HEIGHT = 60;
const TIMELINE_TICK_INTERVAL = 4;

type SpanGraphProps = {
  height?: number;
  trace: IOtelTrace;
  viewRange: IViewRange;
  updateViewRangeTime: TUpdateViewRangeTimeFunction;
  updateNextViewRangeTime: (nextUpdate: ViewRangeTimeUpdate) => void;
};

type SpanItem = {
  valueOffset: number;
  valueWidth: number;
  colorKey: string;
};

function getItem(span: IOtelSpan, colorGroupOf: TSpanColorGroupFn): SpanItem {
  return {
    valueOffset: span.relativeStartTime,
    valueWidth: span.duration,
    colorKey: colorGroupOf(span),
  };
}

function getItems(trace: IOtelTrace, colorGroupOf: TSpanColorGroupFn): SpanItem[] {
  return trace.spans.map(span => getItem(span, colorGroupOf));
}

const SpanGraph: React.FC<SpanGraphProps> = React.memo(
  ({ height = DEFAULT_HEIGHT, trace, viewRange, updateNextViewRangeTime, updateViewRangeTime }) => {
    const colorGroupOf = useSpanColorGroup();
    const items = React.useMemo(() => (trace ? getItems(trace, colorGroupOf) : []), [trace, colorGroupOf]);

    if (!trace) {
      return <div />;
    }

    return (
      <div className="SpanGraph ub-pb2 ub-px2">
        <TickLabels numTicks={TIMELINE_TICK_INTERVAL} duration={trace.duration} />
        <div className="ub-relative">
          <CanvasSpanGraph valueWidth={trace.duration} items={items} />
          <ViewingLayer
            viewRange={viewRange}
            numTicks={TIMELINE_TICK_INTERVAL}
            height={height || DEFAULT_HEIGHT}
            updateViewRangeTime={updateViewRangeTime}
            updateNextViewRangeTime={updateNextViewRangeTime}
          />
        </div>
      </div>
    );
  }
);

SpanGraph.displayName = 'SpanGraph';

export default SpanGraph;
