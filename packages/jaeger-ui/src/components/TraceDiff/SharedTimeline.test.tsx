// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import TraceDiff from './TraceDiff';
import SharedTimeline from './SharedTimeline';
import { jaegerClient } from '../../api/v3/client';
import { populateTraceCache } from '../../hooks/useTraceLoading';
import { specToWireOTLP, wireOTLPToTrace } from '../../model/test/materializer-otlp';
import { queryClient } from '../../query/app-query-client';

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

function renderTimeline(
  initialEntry: string,
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
) {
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

afterEach(() => {
  queryClient.clear();
});

it('uses a cached legacy ID even when a normalized alias comes first', () => {
  populateTraceCache({ ...wireOTLPToTrace(wire), traceID: 'ABCD', traceName: 'Imported checkout' });
  renderTimeline('/trace/abcd...ABCD?view=timeline', queryClient);
  expect(jaegerClient.fetchTrace).not.toHaveBeenCalled();
  expect(screen.getByText(/Imported checkout/)).toBeTruthy();
  expect(screen.getAllByRole('img')).toHaveLength(1);
});

it('keeps the retained trace expanded when navigation removes another trace', () => {
  const otherID = '1234'.padStart(32, '0');
  populateTraceCache(wireOTLPToTrace(wire));
  populateTraceCache({ ...wireOTLPToTrace(wire), traceID: otherID });
  renderTimeline('/trace/1234...abcd?view=timeline', queryClient);
  for (const button of screen.getAllByRole('button', { name: 'Show spans (1)' })) {
    fireEvent.click(button);
  }
  expect(screen.getAllByRole('img')).toHaveLength(4);
  fireEvent.click(screen.getByText('Select trace'));
  expect(screen.queryByRole('region', { name: `Trace ${otherID}` })).toBeNull();
  const retained = screen.getByRole('region', { name: `Trace ${traceID}` });
  expect(within(retained).getAllByRole('img')).toHaveLength(2);
});

it('shows the remaining spans when an update removes the current page', async () => {
  const trace = wireOTLPToTrace(wire);
  const spans = Array.from({ length: 101 }, (_, i) => ({
    ...trace.spans[0],
    spanID: String(i + 1),
    name: `step ${i + 1}`,
  }));
  populateTraceCache({ ...trace, spans });
  renderTimeline('/trace/abcd...?view=timeline', queryClient);
  fireEvent.click(screen.getByRole('button', { name: 'Show spans (101)' }));
  fireEvent.click(screen.getByText('2'));
  expect(screen.getByText(/step 101$/)).toBeTruthy();
  populateTraceCache(trace);
  await screen.findByText(/: pay$/);
  expect(screen.queryByText(/step 101$/)).toBeNull();
  expect(screen.queryByText('2')).toBeNull();
});
