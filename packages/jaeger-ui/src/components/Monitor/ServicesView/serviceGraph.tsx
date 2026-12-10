// Copyright (c) 2026 The Jaeger Authors.
// Copyright (c) 2021 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { AreaChart, Area, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import LoadingIndicator from '../../common/LoadingIndicator';
import { ServiceMetricsObject } from '../../../types/metrics';
import './serviceGraph.css';
import { ApiError } from '../../../types/api-error';
import {
  formatDisplayTime,
  getConfiguredTimeFormat,
  STANDARD_TIME_FORMAT,
  ONE_MILLISECOND,
} from '../../../utils/date';

type TProps = {
  width: number;
  error: null | ApiError;
  name: string;
  metricsData: ServiceMetricsObject | ServiceMetricsObject[] | null;
  loading: boolean;
  showLegend?: boolean;
  showHorizontalLines?: boolean;
  yDomain?: number[];
  color?: string;
  marginClassName?: string;
  yAxisTickFormat?: (v: number) => number;
  xDomain: number[];
};

type MetricDataPoint = {
  x: number;
  [key: string]: number | null;
};

export const tickFormat = (v: number): string => formatDisplayTime(v * ONE_MILLISECOND, STANDARD_TIME_FORMAT);

function formatTooltipTime(value: string | number): string {
  const timeFormat = getConfiguredTimeFormat();
  const options: Intl.DateTimeFormatOptions | undefined = timeFormat
    ? { hourCycle: timeFormat === '24h' ? 'h23' : 'h12' }
    : undefined;
  return new Date(Number(value)).toLocaleString(undefined, options);
}

type TPlaceholder = {
  name: string;
  marginClassName?: string;
  width: number;
  height: number;
  children: React.ReactNode;
};

export const Placeholder = ({
  name,
  marginClassName,
  width,
  height,
  children,
}: TPlaceholder): React.JSX.Element => {
  return (
    <div
      className={`graph-container ${marginClassName}`}
      style={{
        height,
      }}
      data-testid="service-graph"
    >
      <h3 className="graph-header">{name}</h3>
      <div
        className="center-placeholder"
        style={{
          width,
          height: height - 74,
        }}
      >
        {children}
      </div>
    </div>
  );
};

const HEIGHT = 242;
export const COLORS = ['#869ADD', '#EA9977', '#DCA3D2'];

export function getData(
  metricsData: ServiceMetricsObject | ServiceMetricsObject[] | null
): ServiceMetricsObject[] {
  if (metricsData === null) {
    return [];
  }

  const data = Array.isArray(metricsData) ? metricsData : [metricsData];
  return data.sort((a, b) => b.quantile - a.quantile);
}

export function getMetricsData(
  metricsData: ServiceMetricsObject | ServiceMetricsObject[] | null
): MetricDataPoint[] {
  const serviceMetricObjects = getData(metricsData);
  if (serviceMetricObjects.length === 0 || !serviceMetricObjects[0].metricPoints) {
    return [];
  }

  const result = Array(serviceMetricObjects[0].metricPoints.length);
  for (let i = 0; i < serviceMetricObjects[0].metricPoints.length; i++) {
    result[i] = {
      x: serviceMetricObjects[0].metricPoints[i].x,
      ...serviceMetricObjects.reduce((acc: Record<string, number | null>, obj) => {
        acc[obj.quantile.toString()] = obj.metricPoints[i].y;
        return acc;
      }, {}),
    };
  }
  return result;
}

export function calculateYDomain(data: MetricDataPoint[]): number[] {
  if (!data || data.length === 0) return [0, 1];

  let min = Infinity;
  let max = -Infinity;

  data.forEach(point => {
    Object.entries(point).forEach(([key, value]) => {
      if (key !== 'x' && value !== null && Number.isFinite(value)) {
        min = Math.min(min, value);
        max = Math.max(max, value);
      }
    });
  });

  if (min === Infinity || max === -Infinity) return [0, 1];
  if (min === 0 && max === 0) return [0, 1];

  const range = max - min;
  const padding = (range === 0 ? Math.abs(min) : range) * 0.1;
  min = min >= 0 ? Math.max(0, min - padding) : min - padding;
  max += padding;

  const span = max - min;
  if (!(span > 0)) return [min, min + 1];

  const magnitude = Math.floor(Math.log10(span));
  const roundTo = 10 ** (magnitude - 1);
  if (!Number.isFinite(roundTo) || roundTo === 0) return [min, max];

  return [Math.floor(min / roundTo) * roundTo, Math.ceil(max / roundTo) * roundTo];
}

export function calculateYAxisTicks(domain: number[]): number[] {
  const [min, max] = domain;
  const step = (max - min) / 4;
  return Array.from({ length: 5 }, (_, i) => min + step * i);
}

export function formatYAxisTick(
  value: number,
  name: string,
  yAxisTickFormat?: (v: number) => number
): string {
  if (yAxisTickFormat) {
    const converted = yAxisTickFormat(value);
    // Round in the chart's own unit. Under 1, keep three significant digits, so 14 ms on a seconds
    // chart reads 0.014 and 4 ms reads 0.004; otherwise two decimals: 4.98765 ms reads 4.99.
    const rounded = Math.abs(converted) < 1 ? Number(converted.toPrecision(3)) : Number(converted.toFixed(2));
    return String(rounded);
  }

  if (name.includes('Error rate')) {
    // Up to two decimals, so 0.4% isn't shown as 0; a whole percent stays "1", not "1.00".
    return String(Number(value.toFixed(2)));
  }

  if (value === 0) return '0';
  if (value < 0.01) return value.toExponential(2);
  if (value < 1) return value.toFixed(3);
  if (value < 10) return value.toFixed(2);
  if (value < 100) return value.toFixed(1);
  return value.toFixed(0);
}

export function renderLines(
  metricsData: ServiceMetricsObject | ServiceMetricsObject[] | null,
  color?: string
): React.JSX.Element[] {
  if (metricsData) {
    const graphs: React.JSX.Element[] = [];
    let i = 0;

    getData(metricsData).forEach((line: ServiceMetricsObject, idx: number) => {
      graphs.push(
        <Area
          key={i++}
          type="linear"
          dataKey={line.quantile.toString()}
          stroke={color || COLORS[idx]}
          strokeWidth={2}
          fill={color || COLORS[idx]}
          fillOpacity={0.1}
          connectNulls={false}
          isAnimationActive={false}
        />
      );
    });

    return graphs;
  }

  return [];
}

export function calculateNumericTicks(xDomain: number[]): number[] {
  const [start, end] = xDomain;
  const count = 7;
  const step = (end - start) / (count - 1);

  return Array.from({ length: count }, (_, i) => start + step * i);
}

function ServiceGraphImpl({
  width,
  yDomain,
  showHorizontalLines,
  showLegend,
  loading,
  metricsData,
  marginClassName,
  name,
  error,
  xDomain,
  color,
  yAxisTickFormat,
}: TProps): React.JSX.Element {
  if (loading || !xDomain || xDomain[0] === undefined || xDomain[1] === undefined)
    return (
      <Placeholder name={name} marginClassName={marginClassName} width={width} height={HEIGHT}>
        <LoadingIndicator centered />
      </Placeholder>
    );

  if (error)
    return (
      <Placeholder name={name} marginClassName={marginClassName} width={width} height={HEIGHT}>
        Could not fetch data
      </Placeholder>
    );

  if (metricsData === null)
    return (
      <Placeholder name={name} marginClassName={marginClassName} width={width} height={HEIGHT}>
        No Data
      </Placeholder>
    );

  const data = getMetricsData(metricsData);
  const effectiveYDomain = yDomain || calculateYDomain(data);

  const legendFormatter = (value: string): React.JSX.Element => {
    const dataVal = getData(metricsData);
    const foundIdx = dataVal.findIndex(d => d.quantile.toString() === value);
    if (foundIdx === -1) return <span>N/A</span>;
    const quantile = dataVal[foundIdx]?.quantile;
    if (quantile == null) return <span>N/A</span>;
    return <span>{quantile * 100}th</span>;
  };

  const formatYAxisTickWrapper = (value: number): string => formatYAxisTick(value, name, yAxisTickFormat);

  const tooltipFormatter = (value: number | string | undefined, uname: string | undefined) => {
    if (value === undefined) {
      return ['N/A'];
    }
    const numValue = typeof value === 'string' ? Number(value) : value;
    if (!showLegend) {
      return [formatYAxisTickWrapper(numValue)];
    }
    const formattedName = uname !== undefined ? Number(uname) * 100 : 0;
    return [formatYAxisTickWrapper(numValue), `P${formattedName}`];
  };

  return (
    <Placeholder name={name} marginClassName={marginClassName} width={width} height={HEIGHT}>
      <ResponsiveContainer width="100%" height={HEIGHT}>
        <AreaChart data={data} margin={{ top: 20, bottom: 55, left: 0, right: 0 }}>
          <XAxis
            domain={xDomain}
            tickFormatter={tickFormat}
            dataKey="x"
            className="graph-x-axis"
            tickLine={{ className: 'graph-axis' }}
            axisLine={{ className: 'graph-axis' }}
            height={30}
            type="number"
            ticks={calculateNumericTicks(xDomain)}
            tickMargin={4}
            tick={{ dx: 0, dy: 4 }}
          />
          <YAxis
            domain={effectiveYDomain}
            tickFormatter={formatYAxisTickWrapper}
            className="graph-y-axis"
            tickLine={{ className: 'graph-axis' }}
            axisLine={{ className: 'graph-axis' }}
            width={45}
            ticks={calculateYAxisTicks(effectiveYDomain)}
            tickMargin={4}
            tick={{ dx: -4, dy: 0 }}
          />
          <CartesianGrid horizontal={showHorizontalLines} vertical={false} />

          {renderLines(metricsData, color)}

          <Tooltip
            contentStyle={{ fontSize: '0.625rem' }}
            labelFormatter={formatTooltipTime as never}
            formatter={tooltipFormatter as never}
          />

          {showLegend && (
            <Legend
              align="left"
              verticalAlign="bottom"
              height={10}
              iconType="plainline"
              formatter={legendFormatter}
            />
          )}
        </AreaChart>
      </ResponsiveContainer>
    </Placeholder>
  );
}

export default ServiceGraphImpl;
