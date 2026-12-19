// Copyright (c) 2021 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

type AvailableServiceMetrics = 'service_call_rate' | 'service_latencies' | 'service_error_rate';
type AvailableOpsMetrics =
  | 'service_operation_call_rate'
  | 'service_operation_latencies'
  | 'service_operation_error_rate';

export type spanKinds = 'unspecified' | 'internal' | 'server' | 'client' | 'producer' | 'consumer';

export type MetricsAPIQueryParams = {
  quantile: number;
  groupByOperation?: boolean;
  endTs: number;
  lookback: number;
  step: number;
  ratePer: number;
  spanKind: spanKinds;
  /** `key:value` strings, sent as repeated `filter` parameters. All of them must match. */
  filter?: string[];
};

/** A filterable dimension that the operator configured on the metrics backend. */
export type MetricDimension = {
  name: string;
  displayName?: string;
  /** Allowed values. Omitted for free-text dimensions. */
  values?: string[];
};

/** Selected value per dimension name. */
export type MetricFilters = Record<string, string>;

type LableObject = {
  name: string;
  value: string;
};

export type MetricPointObject = {
  gaugeValue: {
    doubleValue: number;
  };
  timestamp: string;
};

export type MetricObject = {
  labels: LableObject[];
  metricPoints: MetricPointObject[];
};

type MetricsAPIServiceResponseData<T = AvailableServiceMetrics, U = 0.95> = {
  name: T;
  type: 'GAUGE';
  help: string;
  metrics: MetricObject[];
  quantile: U;
};

type MetricsAPIOpsResponseData<T = AvailableOpsMetrics> = {
  name: T;
  type: 'GAUGE';
  help: string;
  metrics: MetricObject[];
  quantile: number;
};

export type MetricsAPIResponse<TGroupByOperation extends boolean = false> = TGroupByOperation extends true
  ? MetricsAPIOpsResponseData
  : MetricsAPIServiceResponseData<AvailableServiceMetrics, number>;

export type Points = {
  x: number;
  y: number | null;
};

type DataAvg = {
  service_operation_call_rate: null | number;
  service_operation_error_rate: null | number;
  service_operation_latencies: null | number;
};

export type OpsDataPoints = {
  service_operation_call_rate: Points[];
  service_operation_error_rate: Points[];
  service_operation_latencies: Points[];
  avg: DataAvg;
};

export type ServiceOpsMetrics = {
  dataPoints: OpsDataPoints;
  errRates: number;
  impact: number;
  latency: number;
  name: string;
  requests: number;
  key: number;
};

export type ServiceMetricsObject = {
  serviceName: string;
  quantile: number;
  max: number;
  metricPoints: Points[];
};

export type ServiceMetrics = {
  service_latencies: null | ServiceMetricsObject[];
  service_call_rate: null | ServiceMetricsObject;
  service_error_rate: null | ServiceMetricsObject;
};
