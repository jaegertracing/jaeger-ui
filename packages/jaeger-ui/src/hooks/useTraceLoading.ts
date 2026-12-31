// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { useMemo } from 'react';
import { useQuery, useQueries, UseQueryResult } from '@tanstack/react-query';
import { jaegerClient } from '../api/v3/client';
import { transformOtelTrace } from '../api/v3/parser';
import { fetchedState } from '../constants';
import { queryClient } from '../query/app-query-client';
import { FetchedTrace } from '../types';
import type { IOtelTrace } from '../types/otel';
import { toTraceIdHex } from '../utils/trace-id';

const TRACE_QUERY_KEY = (id: string) => ['trace', id] as const;

export function getCachedTrace(id: string): IOtelTrace | undefined {
  return queryClient.getQueryData<IOtelTrace>(TRACE_QUERY_KEY(id));
}

export function populateTraceCache(trace: IOtelTrace): void {
  queryClient.setQueryData(TRACE_QUERY_KEY(trace.traceID), trace);
}

// Jaeger may return a partial trace. The user can reload it from the Incomplete warning;
// replacing trace data automatically would disrupt the current trace view.
export function reloadBackendTrace(traceId: string): Promise<void> {
  const canonicalId = getCachedTrace(traceId)?.traceID ?? traceId;
  return queryClient.invalidateQueries({
    refetchType: 'active',
    predicate: query =>
      query.queryKey[0] === 'trace' &&
      (query.queryKey[1] === traceId ||
        query.queryKey[1] === canonicalId ||
        (query.state.data as IOtelTrace | undefined)?.traceID === canonicalId),
  });
}

export function useTrace(traceId: string): UseQueryResult<IOtelTrace> {
  return useQuery({
    queryKey: TRACE_QUERY_KEY(traceId),
    queryFn: async ({ signal }) => {
      const response = await jaegerClient.fetchTrace(toTraceIdHex(traceId), signal);
      const otel = transformOtelTrace(response);
      if (!otel) {
        throw new Error('Invalid trace data received.');
      }
      if (otel.traceID !== traceId) {
        queryClient.setQueryData(TRACE_QUERY_KEY(otel.traceID), otel);
      }
      return otel;
    },
    staleTime: Infinity,
    structuralSharing: false,
  });
}

// TODO: useTraces returns Map<string, FetchedTrace> (legacy shape) while useTrace returns
// UseQueryResult<IOtelTrace>. Callers (TraceDiff, DDG) still expect FetchedTrace, so align
// both hooks to return UseQueryResult<IOtelTrace> once those callers are migrated.
export function useTraces(ids: string[]): Map<string, FetchedTrace> {
  // Keep the combiner stable across equivalent ID arrays. React Query recomputes
  // the map when the query results change, including transitions to or from no IDs.
  const idsKey = JSON.stringify(ids);
  const combine = useMemo(() => {
    const keys: string[] = JSON.parse(idsKey);
    return (results: UseQueryResult<IOtelTrace>[]) => {
      const traces = new Map<string, FetchedTrace>();
      keys.forEach((id, i) => {
        const result = results[i];
        if (!result || result.isPending) {
          traces.set(id, { id, state: fetchedState.LOADING });
        } else if (result.data) {
          traces.set(id, { id, data: result.data, state: fetchedState.DONE });
        } else if (result.isError) {
          traces.set(id, { id, state: fetchedState.ERROR, error: result.error as FetchedTrace['error'] });
        } else {
          traces.set(id, { id });
        }
      });
      return traces;
    };
  }, [idsKey]);
  return useQueries({
    queries: ids.map(id => ({
      queryKey: TRACE_QUERY_KEY(id),
      queryFn: async ({ signal }) => {
        const response = await jaegerClient.fetchTrace(toTraceIdHex(id), signal);
        const otel = transformOtelTrace(response);
        if (!otel) {
          throw new Error('Invalid trace data received.');
        }
        if (otel.traceID !== id) {
          queryClient.setQueryData(TRACE_QUERY_KEY(otel.traceID), otel);
        }
        return otel;
      },
      staleTime: Infinity,
      structuralSharing: false,
    })),
    combine,
  });
}
