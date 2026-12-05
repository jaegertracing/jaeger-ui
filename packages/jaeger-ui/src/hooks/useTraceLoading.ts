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
import { isUploadedTrace } from '../components/SearchTracePage/useUploadedTraces';

const TRACE_QUERY_KEY = (id: string) => ['trace', id] as const;

/**
 * Cache a trace fetched under an alias of its ID under the canonical one as well, so a later
 * request for the canonical ID is a hit.
 *
 * An uploaded trace is left alone: FileLoader owns that entry and the rest of the UI reports the
 * trace as an upload, so replacing its data with the backend's would show one trace's data while
 * the trace page still withholds the reload action an upload has no use for. The fetch itself
 * cannot be prevented from here — it may already have been in flight when the upload arrived.
 */
function cacheCanonicalCopy(requestedId: string, otel: IOtelTrace): void {
  if (otel.traceID === requestedId || isUploadedTrace(otel.traceID)) return;
  queryClient.setQueryData(TRACE_QUERY_KEY(otel.traceID), otel);
}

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
      cacheCanonicalCopy(traceId, otel);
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
        cacheCanonicalCopy(id, otel);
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
  // oxlint-disable-next-line react/exhaustive-deps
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
