// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { jaegerClient } from '../api/v3/client';
import { useMetricDimensions } from './useMetricDimensions';

describe('useMetricDimensions', () => {
  let queryClient: QueryClient;

  const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) =>
    React.createElement(QueryClientProvider, { client: queryClient }, children);

  beforeEach(() => {
    // The client retries by default, so the hook has to turn retries off itself.
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: 3, retryDelay: 0 } } });
  });

  afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
  });

  it('returns the advertised dimensions', async () => {
    const dimensions = [{ name: 'deployment.environment', values: ['prod'] }];
    const fetchSpy = vi.spyOn(jaegerClient, 'fetchMetricDimensions').mockResolvedValue(dimensions);

    const { result } = renderHook(() => useMetricDimensions(), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(dimensions);
    expect(fetchSpy).toHaveBeenCalledWith(expect.any(AbortSignal));
  });

  it('fails after a single attempt', async () => {
    const fetchSpy = vi.spyOn(jaegerClient, 'fetchMetricDimensions').mockRejectedValue(new Error('501'));

    const { result } = renderHook(() => useMetricDimensions(), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.isPending).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
