// Copyright (c) 2018 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import queryString from 'query-string';

import prefixUrl from '../../../utils/prefix-url';

import type { LocationState } from '../../../types';
import type { SpanDetailPanelMode } from '../../../types/config';

export const ROUTE_PATH = prefixUrl('/trace/:id');

export type LayoutOverrides = {
  timelineBarsVisible: boolean | null;
  detailPanelMode: SpanDetailPanelMode | null;
};

const layoutParamNames = {
  timelineBarsVisible: 'timeline',
  detailPanelMode: 'sidebar',
} as const;

// Returns the first value when the query repeats the parameter.
export function firstParamValue(search: string, name: string): string | null | undefined {
  const value = queryString.parse(search)[name];
  return Array.isArray(value) ? value[0] : value;
}

export function parseOnOff(value: string | null | undefined): boolean | null {
  return value === 'on' ? true : value === 'off' ? false : null;
}

export function stringifyOnOff(value: boolean): string {
  return value ? 'on' : 'off';
}

export function parseLayoutSettingsFromUrl(search: string): LayoutOverrides {
  const sidebar = firstParamValue(search, 'sidebar');
  return {
    timelineBarsVisible: parseOnOff(firstParamValue(search, 'timeline')),
    detailPanelMode: sidebar === 'inline' || sidebar === 'sidepanel' ? sidebar : null,
  };
}

export function stringifyLayoutSettings(settings: Partial<LayoutOverrides>): Record<string, string> {
  const params: Record<string, string> = {};
  if (settings.timelineBarsVisible != null) {
    params.timeline = stringifyOnOff(settings.timelineBarsVisible);
  }
  if (settings.detailPanelMode != null) params.sidebar = settings.detailPanelMode;
  return params;
}

// Preserve whether the caller supplied a leading question mark.
// Removing a parameter sorts the remaining keys and normalizes their encoding.
// If no targeted parameter is present, return the original query unchanged.
function stripLayoutParams(search: string, names: readonly string[]): string {
  const params = queryString.parse(search);
  if (!names.some(name => Object.hasOwn(params, name))) return search;
  names.forEach(name => delete params[name]);
  const result = queryString.stringify(params);
  return result && search.startsWith('?') ? `?${result}` : result;
}

export function stripLayoutSettings(search: string): string {
  return stripLayoutParams(search, Object.values(layoutParamNames));
}

// Remove one layout parameter while preserving the other query parameters.
export function stripLayoutSettingParam(search: string, key: keyof LayoutOverrides): string {
  return stripLayoutParams(search, [layoutParamNames[key]]);
}

function buildTraceQuery(uiFind?: string, settings?: Partial<LayoutOverrides>): string {
  return queryString.stringify({
    ...(uiFind ? { uiFind } : {}),
    ...(settings ? stringifyLayoutSettings(settings) : {}),
  });
}

export function getUrl(id: string, uiFind?: string, settings?: Partial<LayoutOverrides>): string {
  const traceUrl = prefixUrl(`/trace/${encodeURIComponent(id)}`);
  const search = buildTraceQuery(uiFind, settings);
  return search ? `${traceUrl}?${search}` : traceUrl;
}

// Navigation descriptor for links that point to the trace page.
// Distinct from React Router's Location, which represents where you currently are.
export type TracePageLink = {
  // URL path to the trace page, e.g. /trace/abc123
  pathname: string;
  // Raw query string without the leading '?'. Absent when there are no search or layout parameters.
  search?: string;
  // Out-of-band router state, not visible in the URL.
  // Currently carries fromSearch so TracePageHeader can render the back-to-search button.
  state?: LocationState;
};

export function getTracePageLink(
  id: string,
  state?: LocationState,
  uiFind?: string,
  settings?: Partial<LayoutOverrides>
): TracePageLink {
  const link: TracePageLink = { state, pathname: getUrl(id) };
  const search = buildTraceQuery(uiFind, settings);
  if (search) link.search = search;
  return link;
}
