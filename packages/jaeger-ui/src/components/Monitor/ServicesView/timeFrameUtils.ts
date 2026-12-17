// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { ONE_HOUR_MS, TIME_RANGE_OPTIONS } from '../../../utils/time-range-options';
import { convertToTimeUnit } from '../../../utils/date';
import { getUrl } from '../../SearchTracePage/url';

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

/**
 * Builds the /search URL used by the Monitor tab's "View traces" links.
 * All params are encoded by getUrl, and lookback is taken from TIME_RANGE_OPTIONS
 * so it is always a value the search page accepts.
 */
export const getSearchTracesUrl = ({
  service,
  operation,
  endTime,
  timeFrame,
}: {
  service?: string;
  operation?: string;
  endTime: number;
  timeFrame: number;
}) =>
  getUrl({
    end: `${endTime}000`,
    limit: '20',
    lookback: TIME_RANGE_OPTIONS.find(({ valueMs }) => valueMs === timeFrame)?.lookback,
    operation,
    service,
    start: `${endTime - timeFrame}000`,
  });
