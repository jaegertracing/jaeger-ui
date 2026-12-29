// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { useQuery, UseQueryResult } from '@tanstack/react-query';
import { jaegerClient } from '../api/v3/client';
import type { MetricDimension } from '../types/metrics';

/** The filterable dimensions of the metrics backend (`GET /api/metrics/dimensions`). */
export function useMetricDimensions(): UseQueryResult<MetricDimension[]> {
  return useQuery({
    queryKey: ['metricDimensions'],
    queryFn: ({ signal }) => jaegerClient.fetchMetricDimensions(signal),
    // Older and disabled backends fail permanently (404, 501), and a retry would
    // hold back a filtered view that is waiting for this answer.
    retry: false,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}
