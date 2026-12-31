// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { useMemo } from 'react';
import { hashKey, useQuery, useQueries, UseQueryResult } from '@tanstack/react-query';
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

// Only uploads are written here. An upload replaces the cached copy, which may be about to expire or
// still be loading from the backend. The new copy never expires, so it stays for as long as the upload
// registry lists it; useClearUploadedTraces drops both.
export function populateTraceCache(trace: IOtelTrace): void {
  const queryKey = TRACE_QUERY_KEY(trace.traceID);
  const queryCache = queryClient.getQueryCache();
  // Looked up by hash, because removeQueries() scans the whole cache and a file can hold many traces.
  const cached = queryCache.get(hashKey(queryKey));
  if (cached) queryCache.remove(cached);
  queryCache.build(queryClient, { queryKey, gcTime: Infinity });
  queryClient.setQueryData(queryKey, trace);
  // setOptions moves each page that shows the trace to the new copy. It also takes the page out of the
  // old list, so loop over a copy of that list.
  cached?.observers.slice().forEach(page => page.setOptions(page.options));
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
  const results = useQueries({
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
  });

  // useQueries returns a new array reference every render. Key the memo on the stable
  // signals for each result: the data object reference (stable when unchanged), the
  // error reference, and the status string. This avoids rebuilding the Map on renders
  // where no query result actually changed.
  return useMemo(
    () =>
      new Map(
        ids.map((id, i) => {
          const r = results[i];
          if (!r || r.isPending) {
            return [id, { id, state: fetchedState.LOADING }] as [string, FetchedTrace];
          }
          if (r.data) {
            return [id, { id, data: r.data, state: fetchedState.DONE }] as [string, FetchedTrace];
          }
          if (r.isError) {
            return [id, { id, state: fetchedState.ERROR, error: r.error as any }] as [string, FetchedTrace];
          }
          return [id, { id }] as [string, FetchedTrace];
        })
      ),
    // oxlint-disable-next-line react/exhaustive-deps
    [...ids, ...results.map(r => r.status), ...results.map(r => r.data), ...results.map(r => r.error)]
  );
}
