// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { QueryClient, queryOptions, skipToken, useQueries, useQueryClient } from '@tanstack/react-query';
import queryString from 'query-string';

import { jaegerClient } from '../api/v3/client';
import getDecorationPresentation, { TDecoration } from '../model/path-agnostic-decorations';
import { TPadEntry } from '../model/path-agnostic-decorations/types';
import {
  getAtPath,
  supplantPath,
  supplantUrl,
  TFilledPath,
} from '../model/path-agnostic-decorations/template';
import { useConfig } from './useConfig';

async function fetchSummary(
  client: QueryClient,
  url: string,
  path: TFilledPath,
  maximumKey: readonly string[]
): Promise<TPadEntry> {
  // Different services and decorations can extract different paths from one response.
  const response = await client.fetchQuery({
    queryKey: ['decoration-response', url],
    queryFn: async () => {
      try {
        return { data: await jaegerClient.fetchDecoration(url) };
      } catch (error) {
        return { error: (error as Error)?.message || String(error) };
      }
    },
    staleTime: Infinity,
    retry: false,
  });
  const value: TPadEntry =
    'error' in response
      ? `Unable to fetch decoration: ${response.error}`
      : (getAtPath(response.data, path, `\`${path.text}\` not found in response`) as TPadEntry);
  // The maximum is the largest numeric value seen for this scope and tier during the session.
  // Update it once per response so readers observe a number instead of scanning every summary query.
  if (typeof value === 'number' && value > (client.getQueryData<number>(maximumKey) ?? -Infinity)) {
    client.setQueryData(maximumKey, value);
  }
  return value;
}

export default function usePathAgnosticDecoration({
  service,
  operation,
  search = '',
}: {
  service: string;
  operation?: string | string[] | null;
  search?: string;
}): TDecoration {
  const client = useQueryClient();
  const { decoration } = queryString.parse(search);
  const decorationID = (Array.isArray(decoration) ? decoration[0] : decoration) || undefined;
  const schema = useConfig().pathAgnosticDecorations?.find(s => s.id === decorationID);
  const op = typeof operation === 'string' ? operation : undefined;
  const withOp = Boolean(op && schema?.opSummaryUrl && schema.opSummaryPath);
  // Include the config in the key so a reused ID cannot expose values from another endpoint.
  const scopeKey = JSON.stringify([
    decorationID,
    schema?.summaryUrl,
    schema?.summaryPath,
    schema?.opSummaryUrl,
    schema?.opSummaryPath,
  ]);
  // Disabled queries still create cache entries, so register none without a decoration.
  const tiers = !schema ? [] : withOp ? ['withOp', 'withoutOp'] : ['withoutOp'];
  const summaries = useQueries({
    queries: tiers.map(tier => {
      const isOperation = tier === 'withOp';
      const url =
        schema &&
        supplantUrl(isOperation ? schema.opSummaryUrl! : schema.summaryUrl, {
          service,
          operation: op,
        });
      const path =
        schema &&
        supplantPath(isOperation ? schema.opSummaryPath! : schema.summaryPath, {
          service,
          operation: op,
        });
      return {
        queryKey: ['decoration-summary', scopeKey, tier, service, isOperation ? op : undefined],
        queryFn: () => fetchSummary(client, url!, path!, ['decoration-maximum', scopeKey, tier]),
        enabled: Boolean(schema) && (isOperation || !withOp),
        staleTime: Infinity,
        gcTime: Infinity,
        retry: false,
      };
    }),
  });
  const maxima = useQueries({
    queries: tiers.map(tier =>
      queryOptions<number>({
        queryKey: ['decoration-maximum', scopeKey, tier],
        queryFn: skipToken,
        initialData: -Infinity,
        staleTime: Infinity,
        gcTime: Infinity,
      })
    ),
  });
  const serviceIndex = tiers.length - 1;
  const operationValue = withOp ? summaries[0].data : undefined;
  // Falsy operation values fall back to a cached service value.
  return getDecorationPresentation({
    service,
    operation,
    decorationID,
    decorationValue: operationValue || summaries[serviceIndex]?.data,
    decorationMax: maxima[operationValue ? 0 : serviceIndex]?.data,
  });
}
