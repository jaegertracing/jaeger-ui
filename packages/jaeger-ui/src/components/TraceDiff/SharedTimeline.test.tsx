// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';

import SharedTimeline from './SharedTimeline';
import { jaegerClient } from '../../api/v3/client';
import { specToWireOTLP } from '../../model/test/spec-to-wire-otlp';

vi.mock('../../api/v3/client');

it('fetches equivalent trace IDs once so a failed duplicate cannot show a spurious error', async () => {
  const traceID = 'abcd'.padStart(32, '0');
  const wire = specToWireOTLP({
    traceID,
    serviceName: 'checkout',
    spans: [{ spanID: '0000000000000001', name: 'pay', startTime: 100, duration: 50 }],
  });
  const fetchTrace = vi.mocked(jaegerClient.fetchTrace);
  fetchTrace.mockResolvedValueOnce(wire).mockRejectedValue(new Error('Duplicate request'));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <SharedTimeline cohort={['ABCD', 'abcd', traceID]} />
      </MemoryRouter>
    </QueryClientProvider>
  );

  await screen.findByRole('region', { name: `Trace ${traceID}` });
  expect(fetchTrace).toHaveBeenCalledTimes(1);
  expect(fetchTrace.mock.calls[0][0]).toBe(traceID);
  expect(screen.queryByRole('alert')).toBeNull();
});
