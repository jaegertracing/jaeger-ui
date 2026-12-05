// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { useMemo } from 'react';

import { fetchedState } from '../../constants';
import { useTraces } from '../../hooks/useTraceLoading';
import { traceToTraceSummary } from '../../model/trace-summary';
import { toApiError } from '../../types/api-error';
import type { ApiError } from '../../types/api-error';
import type { TraceSummary } from '../../types/trace-summary';
import type { TUrlState } from './url';

/** A trace the URL asked for that could not be loaded, e.g. one that has aged out of storage. */
export type TTraceLookupError = {
  traceID: string;
  error: ApiError;
};

export type TUrlTraces = {
  summaries: TraceSummary[];
  errors: TTraceLookupError[];
  loading: boolean;
};

/**
 * The trace IDs a /search URL asks for, deduplicated and in URL order.
 *
 * Both URL forms reach this list: `?traceID=a&traceID=b`, and the span deep link
 * `?span=<spanIDs>@<traceID>`, whose trace IDs getUrlState() collects into traceID.
 * Quality Metrics and the details tables still build both forms through ExamplesLink.
 */
export function traceIDsFromUrlState(urlState: TUrlState | null): string[] {
  const ids = urlState?.traceID;
  if (!ids) return [];
  return [...new Set((Array.isArray(ids) ? ids : [ids]).filter(Boolean))];
}

/**
 * Load the traces a /search URL names by ID, as search results.
 *
 * The v3 search endpoint takes service, operation and time filters only — FindTraceSummariesRequest
 * has no trace-ID field — so a listed ID is fetched with the same per-ID query the trace page uses
 * and summarised here. An ID that cannot be loaded is returned in `errors` instead of being dropped,
 * so that a trace missing from storage is visible rather than silently absent.
 */
export function useUrlTraces(traceIDs: string[]): TUrlTraces {
  const fetchedTraces = useTraces(traceIDs);

  return useMemo(() => {
    const summaries: TraceSummary[] = [];
    const errors: TTraceLookupError[] = [];
    let loading = false;

    traceIDs.forEach(traceID => {
      const fetched = fetchedTraces.get(traceID);
      // An ID whose query has not reported yet carries no state; it is still on its way.
      if (!fetched || fetched.state === fetchedState.LOADING || !fetched.state) {
        loading = true;
        return;
      }
      if (fetched.state === fetchedState.ERROR) {
        errors.push({ traceID, error: toApiError(fetched.error) });
        return;
      }
      if (fetched.data) summaries.push(traceToTraceSummary(fetched.data));
    });

    return { summaries, errors, loading };
  }, [traceIDs, fetchedTraces]);
}
