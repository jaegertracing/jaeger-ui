// Copyright (c) 2021 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import memoizeOne from 'memoize-one';
import queryString from 'query-string';
import { matchPath } from 'react-router-dom';

import prefixUrl from '../../utils/prefix-url';
import { MetricFilters, spanKinds } from '../../types/metrics';
import { timeFrameOptions } from './ServicesView/timeFrameUtils';

export const ROUTE_PATH = prefixUrl('/monitor');

const VALID_SPAN_KINDS: spanKinds[] = ['client', 'server', 'internal', 'producer', 'consumer'];

export function matches(path: string) {
  return Boolean(matchPath(ROUTE_PATH, path));
}

export type TMonitorUrlParams = {
  service: string;
  spanKind: spanKinds;
  timeframe: number;
  /** Replaces every `filter` parameter. When omitted, those in the current URL are kept. */
  filters?: MetricFilters;
};

export function getUrl(params?: TMonitorUrlParams, currentSearch = ''): string {
  if (!params) return ROUTE_PATH;

  const merged: queryString.ParsedQuery<string | number> = {
    ...queryString.parse(currentSearch),
    service: params.service,
    spanKind: params.spanKind,
    timeframe: params.timeframe,
  };
  if (params.filters) {
    // An empty array adds no parameter.
    merged.filter = Object.entries(params.filters).map(([name, value]) => `${name}:${value}`);
  }

  return `${ROUTE_PATH}?${queryString.stringify(merged)}`;
}

export type TMonitorUrlState = {
  service?: string;
  spanKind?: spanKinds;
  timeframe?: number;
  /** Set whenever the URL has a `filter` parameter, even if none of them can be parsed. */
  filters?: MetricFilters;
};

const firstValue = (value: string | (string | null)[] | null): string | null =>
  Array.isArray(value) ? value[0] : value;

// Each parameter is `key:value`. Dimension names have no colon, values may have one.
const parseFilters = (params: (string | null)[]): MetricFilters => {
  const entries = new Map<string, string>();
  params.forEach(param => {
    const separator = param?.indexOf(':') ?? -1;
    if (!param || separator < 1 || separator === param.length - 1) return;
    const name = param.slice(0, separator);
    if (!entries.has(name)) entries.set(name, param.slice(separator + 1));
  });
  return Object.fromEntries(entries);
};

export const getUrlState = memoizeOne(function getUrlState(search: string): TMonitorUrlState {
  const { service, spanKind, timeframe, filter } = queryString.parse(search);
  const rv: TMonitorUrlState = {};

  const serviceValue = firstValue(service);
  if (serviceValue) rv.service = serviceValue;

  const spanKindValue = firstValue(spanKind);
  if (spanKindValue && VALID_SPAN_KINDS.includes(spanKindValue as spanKinds)) {
    rv.spanKind = spanKindValue as spanKinds;
  }

  const timeframeValue = firstValue(timeframe);
  if (timeframeValue != null && /^\d+$/.test(timeframeValue)) {
    const parsed = Number(timeframeValue);
    if (Number.isFinite(parsed) && timeFrameOptions.some(option => option.value === parsed)) {
      rv.timeframe = parsed;
    }
  }

  if (filter !== undefined) {
    rv.filters = parseFilters(Array.isArray(filter) ? filter : [filter]);
  }

  return rv;
});
