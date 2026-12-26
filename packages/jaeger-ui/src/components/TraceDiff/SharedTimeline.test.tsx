// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';

import TraceDiff from './TraceDiff';
import SharedTimeline from './SharedTimeline';
import { jaegerClient } from '../../api/v3/client';
import { specToWireOTLP } from '../../model/test/spec-to-wire-otlp';

vi.mock('../../api/v3/client');

const traceID = 'abcd'.padStart(32, '0');
const wire = specToWireOTLP({
  traceID,
  serviceName: 'checkout',
  spans: [{ spanID: '0000000000000001', name: 'pay', startTime: 100, duration: 50 }],
});

beforeEach(() => {
  vi.mocked(jaegerClient.fetchTrace).mockReset();
});

it('fetches equivalent trace IDs once so a failed duplicate cannot show a spurious error', async () => {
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

function renderTimeline(initialEntry: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Link to="/trace/...?view=timeline">Clear selection</Link>
        <Link to="/trace/abcd...?view=timeline">Select trace</Link>
        <Routes>
          <Route path="/trace/:id" element={<TraceDiff />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

it('removes expanded rows when navigation clears the timeline', async () => {
  vi.mocked(jaegerClient.fetchTrace).mockResolvedValue(wire);
  renderTimeline('/trace/abcd...?view=timeline');
  fireEvent.click(await screen.findByRole('button', { name: 'Show spans (1)' }));
  expect(screen.getAllByRole('img')).toHaveLength(2);
  fireEvent.click(screen.getByText('Clear selection'));
  expect(screen.getByText(/Select traces from the search results/)).toBeTruthy();
  expect(screen.queryByRole('region', { name: `Trace ${traceID}` })).toBeNull();
  expect(screen.queryByRole('img')).toBeNull();
});

it('shows loading and results when navigating away from an empty timeline', async () => {
  vi.mocked(jaegerClient.fetchTrace).mockResolvedValue(wire);
  renderTimeline('/trace/...?view=timeline');
  fireEvent.click(screen.getByText('Select trace'));
  expect(screen.getByRole('status').textContent).toContain(traceID);
  await screen.findByRole('region', { name: `Trace ${traceID}` });
});
