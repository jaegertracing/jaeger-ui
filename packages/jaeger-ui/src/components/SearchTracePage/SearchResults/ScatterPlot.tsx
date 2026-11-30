// Copyright (c) 2026 The Jaeger Authors.
// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React, { useMemo, useRef, useState, useLayoutEffect } from 'react';
import {
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  ZAxis,
  Label,
  Dot,
} from 'recharts';

import { FALLBACK_TRACE_NAME } from '../../../constants';
import { Microseconds } from '../../../types/units';
import {
  ONE_MILLISECOND,
  formatDisplayTime,
  formatDurationCompact,
  formatDurationTickLabel,
} from '../../../utils/date';

import './ScatterPlot.css';

const Y_TICK_COUNT = 4;

type TScatterPlotPoint = {
  x: number;
  y: number;
  traceID: string;
  spanCount: number;
  serviceCount: number;
  name?: string;
  color?: string;
};

type TScatterPlotProps = {
  data: TScatterPlotPoint[];
  onValueClick: (value: any) => void;
  // JSDOM does not, as of 2023, have a layout engine,
  // so allow tests to supply a mock width as a workaround
  calculateContainerWidth?: (container: HTMLElement) => number;
};

export const CustomTooltip = ({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload: TScatterPlotPoint }[];
}) => {
  if (active && payload && payload.length) {
    const data = payload[0].payload;
    return (
      <div className="scatter-plot-hint">
        <h4>{data.name || FALLBACK_TRACE_NAME}</h4>
        <div className="scatter-plot-hint-stats">
          <div>
            <strong>Spans:</strong> {data.spanCount}
          </div>
          <div>
            <strong>Services:</strong> {data.serviceCount}
          </div>
        </div>
      </div>
    );
  }
  return null;
};

type TDurationAxisProps = {
  ticks?: number[];
  tickFormatter: (duration: number) => string;
};

/**
 * Returns the props that decide the tick labels of the Y axis. The ticks of the chart span
 * every duration in the data, so the data range divided by `Y_TICK_COUNT - 1` is a lower
 * bound of the distance between two ticks, and it sets the resolution of the labels.
 *
 * When all durations are equal, as in a search with one result, the chart would place its
 * ticks 1μs apart, and their labels would be too long for the axis. The axis then gets one
 * tick at that duration, in the compact form.
 */
export function durationAxisProps(data: TScatterPlotPoint[]): TDurationAxisProps {
  const durations = data.map(d => d.y);
  const minDuration = Math.min(...durations);
  const maxDuration = Math.max(...durations);
  if (minDuration === maxDuration) {
    return {
      ticks: [minDuration],
      tickFormatter: duration => formatDurationCompact(duration as Microseconds),
    };
  }
  const minTickDistance = (maxDuration - minDuration) / (Y_TICK_COUNT - 1);
  return { tickFormatter: duration => formatDurationTickLabel(duration as Microseconds, minTickDistance) };
}

const RenderDot = ({ cx, cy, fill, size }: { cx?: number; cy?: number; fill?: string; size?: number }) => {
  const maxSize = Math.min(300, size || 0);
  return (
    <Dot cx={cx} cy={cy} fill={fill} fillOpacity={0.5} r={maxSize * 0.035} style={{ cursor: 'pointer' }} />
  );
};

export default function ScatterPlot({
  data,
  onValueClick,
  calculateContainerWidth = (container: HTMLElement) => container.clientWidth,
}: TScatterPlotProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);

  useLayoutEffect(() => {
    function updateContainerWidth() {
      if (containerRef.current) {
        setContainerWidth(calculateContainerWidth(containerRef.current));
      }
    }

    // Calculate the initial width on first render.
    updateContainerWidth();

    window.addEventListener('resize', updateContainerWidth);

    return () => window.removeEventListener('resize', updateContainerWidth);
  }, [calculateContainerWidth]);

  const durationAxis = useMemo(() => durationAxisProps(data), [data]);

  const xMin = Math.min(...data.map(d => d.x));
  const xMax = Math.max(...data.map(d => d.x));

  /*
  This function generates unique ticks for the x-axis.
  It ensures that the ticks are unique by checking if the label for a given tick value has already been used.
  If it has, the tick is not added to the list of ticks.
  */
  const formatTick = (tick: number) => formatDisplayTime(tick, 'hh:mm:ss a');

  const generateUniqueTicks = (min: number, max: number, count: number) => {
    const step = (max - min) / (count - 1);
    const ticks = [];
    const seenLabels = new Set();

    for (let i = 0; i < count; i++) {
      const value = min + step * i;
      ticks.push(value);
    }

    return ticks.filter(tick => {
      const label = formatTick(tick);
      if (seenLabels.has(label)) {
        return false;
      }
      seenLabels.add(label);
      return true;
    });
  };

  return (
    <div className="TraceResultsScatterPlot" ref={containerRef} style={{ width: '100%', height: 200 }}>
      {containerWidth > 0 && (
        <ResponsiveContainer>
          <ScatterChart
            margin={{
              top: 10,
              right: 20,
              left: 10,
              bottom: 10,
            }}
          >
            <XAxis
              type="number"
              dataKey="x"
              name="Time"
              domain={[xMin, xMax]}
              ticks={generateUniqueTicks(xMin, xMax, 10)}
              tickFormatter={formatTick}
              tick={{ fontSize: 11, dy: 5 }}
              axisLine={{ stroke: '#e6e6e9', strokeWidth: 2 }}
              tickLine={{ stroke: '#e6e6e9', strokeWidth: 1 }}
              allowDecimals={false}
              interval="equidistantPreserveStart"
            >
              <Label
                value="Time"
                position="insideTopRight"
                offset={15}
                fontSize={11}
                style={{ textAnchor: 'start' }}
              />
            </XAxis>
            <YAxis
              type="number"
              dataKey="y"
              name="Duration"
              {...durationAxis}
              tick={{ fontSize: 11, dx: -5 }}
              axisLine={{ stroke: '#e6e6e9', strokeWidth: 2 }}
              tickLine={{ stroke: '#e6e6e9', strokeWidth: 1 }}
              tickCount={Y_TICK_COUNT}
              allowDecimals={false}
              domain={['auto', 'auto']}
            >
              <Label
                value="Duration"
                position="insideTopLeft"
                offset={0}
                fontSize={11}
                style={{ textAnchor: 'end' }}
                angle={-90}
              />
            </YAxis>
            <ZAxis dataKey="spanCount" type="number" range={[1, 300]} />
            <Tooltip content={<CustomTooltip />} cursor={false} isAnimationActive={false} />
            <Scatter
              data={data.map(point => {
                return {
                  ...point,
                  fill: point.color,
                };
              })}
              onClick={onValueClick}
              shape={<RenderDot />}
            />
          </ScatterChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
