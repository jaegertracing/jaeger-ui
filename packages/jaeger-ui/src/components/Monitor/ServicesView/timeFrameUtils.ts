// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import queryString from 'query-string';

import { ONE_HOUR_MS, TIME_RANGE_OPTIONS, lookbackFromDuration } from '../../../utils/time-range-options';
import { convertToTimeUnit } from '../../../utils/date';
import prefixUrl from '../../../utils/prefix-url';
import type { Microseconds } from '../../../types/units';

export { ONE_HOUR_MS };
const MAX_MONITOR_TIMEFRAME = 48 * ONE_HOUR_MS;

export const timeFrameOptions = TIME_RANGE_OPTIONS.filter(
  ({ valueMs }) => valueMs <= MAX_MONITOR_TIMEFRAME
).map(({ label, valueMs }) => ({ label, value: valueMs }));

export const getLoopbackInterval = (interval?: number) => {
  if (interval === undefined) return '';
  const timeFrameObj = timeFrameOptions.find(t => t.value === interval);
  if (timeFrameObj === undefined) return '';
  return timeFrameObj.label.toLowerCase();
};

export const yAxisTickFormat = (timeInMS: number, displayTimeUnit: string) =>
  convertToTimeUnit(timeInMS * 1000, displayTimeUnit);

// Search page link for the traces behind a service (or one of its operations)
// in the selected timeframe. endTime and lookback are in milliseconds.
// Not built with SearchTracePage's getUrl, which cuts long URLs and could drop service or start.
export const getSearchTracesUrl = (
  service: string | undefined,
  endTime: number,
  lookback: number,
  operation?: string
) =>
  prefixUrl(
    `/search?${queryString.stringify({
      end: `${endTime}000`,
      limit: 20,
      lookback: lookbackFromDuration((lookback * 1000) as Microseconds),
      operation,
      service,
      start: `${endTime - lookback}000`,
    })}`
  );
