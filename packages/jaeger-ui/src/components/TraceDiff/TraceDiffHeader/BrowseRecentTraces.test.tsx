// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';

import BrowseRecentTraces from './BrowseRecentTraces';
import { jaegerClient } from '../../../api/v3/client';
import { DEFAULT_LIMIT, DEFAULT_LOOKBACK } from '../../../constants/search-form';
import type { TraceSummary } from '../../../types/trace-summary';
import type { Microseconds } from '../../../types/units';

vi.mock('../../../api/v3/client', () => ({
  jaegerClient: {
    fetchServices: vi.fn(),
    fetchSpanNames: vi.fn(),
    fetchTraceSummaries: vi.fn(),
  },
}));

const mockedClient = vi.mocked(jaegerClient);

function makeTraceSummary(overrides: Partial<TraceSummary> = {}): TraceSummary {
  const nowUs = Date.now() * 1000;
  return {
    traceID: '1234567890abcdef1234567890abcdef',
    traceName: 'frontend: GET /checkout',
    rootServiceName: 'frontend',
    rootOperationName: 'GET /checkout',
    startTime: (nowUs - 5 * 60 * 1000 * 1000) as Microseconds,
    duration: 135842 as Microseconds,
    spanCount: 12,
    errorSpanCount: 0,
    services: [{ name: 'frontend', spanCount: 12, errorSpanCount: 0 }],
    ...overrides,
  };
}

function renderWithQueryClient(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
  return {
    queryClient,
    ...render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>),
  };
}

async function selectDropdownOption(
  user: ReturnType<typeof userEvent.setup>,
  label: string,
  optionText: string
) {
  const combobox = screen.getByLabelText(label);
  await user.click(combobox);
  const field = combobox.closest('.BrowseRecentTraces--field') as HTMLElement;
  const option = await within(field).findByTitle(optionText);
  await user.click(option);
}

describe('BrowseRecentTraces', () => {
  const selectTrace = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockedClient.fetchServices.mockResolvedValue(['backend', 'frontend']);
    mockedClient.fetchSpanNames.mockResolvedValue([
      { name: 'GET /checkout', spanKind: 'server' },
      { name: 'GET /checkout', spanKind: 'internal' },
      { name: 'POST /orders', spanKind: 'server' },
    ]);
    mockedClient.fetchTraceSummaries.mockResolvedValue([]);
  });

  it('prompts to select a service and does not fetch operations or traces eagerly', async () => {
    renderWithQueryClient(<BrowseRecentTraces isOpen selectTrace={selectTrace} />);

    expect(screen.getByText('Select a service to browse recent traces.')).toBeInTheDocument();
    expect(screen.getByLabelText('Operation')).toBeDisabled();

    await waitFor(() => expect(mockedClient.fetchServices).toHaveBeenCalledTimes(1));
    expect(mockedClient.fetchSpanNames).not.toHaveBeenCalled();
    expect(mockedClient.fetchTraceSummaries).not.toHaveBeenCalled();
  });

  it('loads operations and recent traces when a service is selected', async () => {
    const user = userEvent.setup();
    const olderTrace = makeTraceSummary({
      traceID: 'aaaaaaaaaaaaaaaa1111111111111111',
      traceName: 'frontend: GET /home',
      startTime: ((Date.now() - 20 * 60 * 1000) * 1000) as Microseconds,
      duration: 42000 as Microseconds,
      errorSpanCount: 0,
    });
    const newerTrace = makeTraceSummary({
      traceID: 'bbbbbbbbbbbbbbbb2222222222222222',
      traceName: 'frontend: POST /orders',
      startTime: ((Date.now() - 2 * 60 * 1000) * 1000) as Microseconds,
      duration: 1840000 as Microseconds,
      errorSpanCount: 2,
    });
    mockedClient.fetchTraceSummaries.mockResolvedValue([olderTrace, newerTrace]);

    renderWithQueryClient(<BrowseRecentTraces isOpen selectTrace={selectTrace} />);
    await waitFor(() => expect(mockedClient.fetchServices).toHaveBeenCalledTimes(1));

    await selectDropdownOption(user, 'Service', 'frontend');

    await waitFor(() => expect(mockedClient.fetchSpanNames).toHaveBeenCalledWith('frontend'));
    await waitFor(() => expect(mockedClient.fetchTraceSummaries).toHaveBeenCalledTimes(1));

    const queryArg = mockedClient.fetchTraceSummaries.mock.calls[0][0];
    expect(queryArg.service).toBe('frontend');
    expect(queryArg.operation).toBeUndefined();
    expect(queryArg.lookback).toBe(DEFAULT_LOOKBACK);
    expect(queryArg.limit).toBe(DEFAULT_LIMIT);
    const windowMs = (Number(queryArg.end) - Number(queryArg.start)) / 1000;
    expect(windowMs).toBeGreaterThanOrEqual(59 * 60 * 1000);
    expect(windowMs).toBeLessThanOrEqual(61 * 60 * 1000);

    // Rows are sorted newest first
    const rows = await screen.findAllByRole('button', { name: /frontend:/ });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('bbbbbbb');
    expect(rows[0]).toHaveTextContent('frontend: POST /orders');
    expect(rows[0]).toHaveTextContent('1.84s');
    expect(rows[0]).toHaveTextContent('2 errors');

    expect(rows[1]).toHaveTextContent('aaaaaaa');
    expect(rows[1]).toHaveTextContent('frontend: GET /home');
    expect(rows[1]).toHaveTextContent('42ms');
    expect(rows[1]).not.toHaveTextContent(/error/i);

    // Operations dropdown is enabled and deduplicated
    expect(screen.getByLabelText('Operation')).toBeEnabled();
    await user.click(screen.getByLabelText('Operation'));
    const opField = screen.getByLabelText('Operation').closest('.BrowseRecentTraces--field') as HTMLElement;
    await waitFor(() => expect(opField.querySelector('.ant-select-dropdown')).toBeInTheDocument());
    const opDropdown = opField.querySelector('.ant-select-dropdown') as HTMLElement;
    expect(within(opDropdown).getByTitle('All Operations')).toBeInTheDocument();
    expect(within(opDropdown).getAllByTitle('GET /checkout')).toHaveLength(1);
    expect(within(opDropdown).getByTitle('POST /orders')).toBeInTheDocument();
  });

  it('filters trace summaries when an operation is selected', async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<BrowseRecentTraces isOpen selectTrace={selectTrace} />);
    await waitFor(() => expect(mockedClient.fetchServices).toHaveBeenCalledTimes(1));

    await selectDropdownOption(user, 'Service', 'frontend');
    await waitFor(() => expect(mockedClient.fetchSpanNames).toHaveBeenCalledWith('frontend'));
    await waitFor(() => expect(mockedClient.fetchTraceSummaries).toHaveBeenCalledTimes(1));

    await selectDropdownOption(user, 'Operation', 'POST /orders');

    await waitFor(() => expect(mockedClient.fetchTraceSummaries).toHaveBeenCalledTimes(2));
    expect(mockedClient.fetchTraceSummaries.mock.calls[1][0]).toMatchObject({
      service: 'frontend',
      operation: 'POST /orders',
      lookback: DEFAULT_LOOKBACK,
      limit: DEFAULT_LIMIT,
    });
  });

  it('resets operation to All Operations when switching services', async () => {
    const user = userEvent.setup();
    renderWithQueryClient(<BrowseRecentTraces isOpen selectTrace={selectTrace} />);
    await waitFor(() => expect(mockedClient.fetchServices).toHaveBeenCalledTimes(1));

    await selectDropdownOption(user, 'Service', 'frontend');
    await waitFor(() => expect(mockedClient.fetchSpanNames).toHaveBeenCalledWith('frontend'));
    await selectDropdownOption(user, 'Operation', 'POST /orders');
    await waitFor(() =>
      expect(mockedClient.fetchTraceSummaries).toHaveBeenLastCalledWith(
        expect.objectContaining({ service: 'frontend', operation: 'POST /orders' })
      )
    );

    await selectDropdownOption(user, 'Service', 'backend');
    await waitFor(() =>
      expect(mockedClient.fetchTraceSummaries).toHaveBeenLastCalledWith(
        expect.objectContaining({ service: 'backend', operation: undefined })
      )
    );
  });

  it('calls selectTrace with the full trace ID when a row is clicked', async () => {
    const user = userEvent.setup();
    const fullTraceId = 'deadbeef0123456789abcdef01234567';
    mockedClient.fetchTraceSummaries.mockResolvedValue([
      makeTraceSummary({ traceID: fullTraceId, traceName: 'frontend: GET /checkout' }),
    ]);

    renderWithQueryClient(<BrowseRecentTraces isOpen selectTrace={selectTrace} />);
    await waitFor(() => expect(mockedClient.fetchServices).toHaveBeenCalledTimes(1));

    await selectDropdownOption(user, 'Service', 'frontend');

    const row = await screen.findByRole('button', { name: /frontend: GET \/checkout/ });
    await user.click(row);

    expect(selectTrace).toHaveBeenCalledTimes(1);
    expect(selectTrace).toHaveBeenCalledWith(fullTraceId);
  });

  it('shows a loading spinner while trace summaries are loading', async () => {
    const user = userEvent.setup();
    let resolveSummaries!: (value: TraceSummary[]) => void;
    mockedClient.fetchTraceSummaries.mockReturnValue(
      new Promise(resolve => {
        resolveSummaries = resolve;
      })
    );

    renderWithQueryClient(<BrowseRecentTraces isOpen selectTrace={selectTrace} />);
    await waitFor(() => expect(mockedClient.fetchServices).toHaveBeenCalledTimes(1));

    await selectDropdownOption(user, 'Service', 'frontend');

    expect(await screen.findByText('Loading recent traces...')).toBeInTheDocument();

    resolveSummaries([]);
    expect(await screen.findByText('No recent traces found')).toBeInTheDocument();
  });

  it('shows an empty message when no recent traces are returned', async () => {
    const user = userEvent.setup();
    mockedClient.fetchTraceSummaries.mockResolvedValue([]);

    renderWithQueryClient(<BrowseRecentTraces isOpen selectTrace={selectTrace} />);
    await waitFor(() => expect(mockedClient.fetchServices).toHaveBeenCalledTimes(1));

    await selectDropdownOption(user, 'Service', 'frontend');

    expect(await screen.findByText('No recent traces found')).toBeInTheDocument();
  });

  it('shows an error alert when trace summaries fail to load', async () => {
    const user = userEvent.setup();
    mockedClient.fetchTraceSummaries.mockRejectedValue(new Error('Trace summaries unavailable'));

    renderWithQueryClient(<BrowseRecentTraces isOpen selectTrace={selectTrace} />);
    await waitFor(() => expect(mockedClient.fetchServices).toHaveBeenCalledTimes(1));

    await selectDropdownOption(user, 'Service', 'frontend');

    expect(await screen.findByRole('alert')).toHaveTextContent('Trace summaries unavailable');
  });

  it('shows an error alert when services fail to load', async () => {
    mockedClient.fetchServices.mockRejectedValue(new Error('Services API failed'));

    renderWithQueryClient(<BrowseRecentTraces isOpen selectTrace={selectTrace} />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Services API failed');
  });

  it('shows an error alert when operations fail to load', async () => {
    const user = userEvent.setup();
    mockedClient.fetchSpanNames.mockRejectedValue(new Error('Operations API failed'));

    renderWithQueryClient(<BrowseRecentTraces isOpen selectTrace={selectTrace} />);
    await waitFor(() => expect(mockedClient.fetchServices).toHaveBeenCalledTimes(1));

    await selectDropdownOption(user, 'Service', 'frontend');

    expect(await screen.findByRole('alert')).toHaveTextContent('Operations API failed');
  });

  it('refetches stale trace summaries when reopened without losing selection', async () => {
    const user = userEvent.setup();
    const initialTrace = makeTraceSummary({
      traceID: '11111111111111111111111111111111',
      traceName: 'frontend: GET /initial',
    });
    const refreshedTrace = makeTraceSummary({
      traceID: '22222222222222222222222222222222',
      traceName: 'frontend: POST /orders',
    });
    mockedClient.fetchTraceSummaries
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([initialTrace])
      .mockResolvedValueOnce([refreshedTrace]);

    const { queryClient, rerender } = renderWithQueryClient(
      <BrowseRecentTraces isOpen selectTrace={selectTrace} />
    );
    await waitFor(() => expect(mockedClient.fetchServices).toHaveBeenCalledTimes(1));

    await selectDropdownOption(user, 'Service', 'frontend');
    await waitFor(() => expect(mockedClient.fetchSpanNames).toHaveBeenCalledWith('frontend'));
    await waitFor(() => expect(mockedClient.fetchTraceSummaries).toHaveBeenCalledTimes(1));

    await selectDropdownOption(user, 'Operation', 'POST /orders');

    expect(await screen.findByRole('button', { name: /frontend: GET \/initial/ })).toBeInTheDocument();
    expect(mockedClient.fetchTraceSummaries).toHaveBeenCalledTimes(2);

    // Close the popover while data is still fresh
    rerender(
      <QueryClientProvider client={queryClient}>
        <BrowseRecentTraces isOpen={false} selectTrace={selectTrace} />
      </QueryClientProvider>
    );

    // Reopening while fresh should not trigger a refetch
    rerender(
      <QueryClientProvider client={queryClient}>
        <BrowseRecentTraces isOpen selectTrace={selectTrace} />
      </QueryClientProvider>
    );
    expect(mockedClient.fetchTraceSummaries).toHaveBeenCalledTimes(2);

    // Close again and mark the cached query stale without immediately refetching
    rerender(
      <QueryClientProvider client={queryClient}>
        <BrowseRecentTraces isOpen={false} selectTrace={selectTrace} />
      </QueryClientProvider>
    );
    await queryClient.invalidateQueries({ queryKey: ['traceDiffRecentTraces'], refetchType: 'none' });
    expect(mockedClient.fetchTraceSummaries).toHaveBeenCalledTimes(2);

    // Reopen popover: should refetch with the preserved service and operation
    rerender(
      <QueryClientProvider client={queryClient}>
        <BrowseRecentTraces isOpen selectTrace={selectTrace} />
      </QueryClientProvider>
    );

    await waitFor(() => expect(mockedClient.fetchTraceSummaries).toHaveBeenCalledTimes(3));
    expect(mockedClient.fetchTraceSummaries).toHaveBeenLastCalledWith(
      expect.objectContaining({ service: 'frontend', operation: 'POST /orders' })
    );
    expect(await screen.findByRole('button', { name: /frontend: POST \/orders/ })).toBeInTheDocument();
  });

  it('shows "Unknown" when a trace summary has no start time', async () => {
    const user = userEvent.setup();
    const recentTrace = makeTraceSummary({
      traceID: 'aaaaaaaaaaaaaaaa1111111111111111',
      traceName: 'frontend: GET /recent',
      startTime: ((Date.now() - 2 * 60 * 1000) * 1000) as Microseconds,
    });
    const noStartTimeTrace = makeTraceSummary({
      traceID: 'bbbbbbbbbbbbbbbb2222222222222222',
      traceName: 'frontend: GET /missing-start',
      startTime: 0 as Microseconds,
    });
    mockedClient.fetchTraceSummaries.mockResolvedValue([noStartTimeTrace, recentTrace]);

    renderWithQueryClient(<BrowseRecentTraces isOpen selectTrace={selectTrace} />);
    await waitFor(() => expect(mockedClient.fetchServices).toHaveBeenCalledTimes(1));

    await selectDropdownOption(user, 'Service', 'frontend');

    const rows = await screen.findAllByRole('button', { name: /frontend:/ });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('frontend: GET /recent');
    expect(rows[1]).toHaveTextContent('frontend: GET /missing-start');
    expect(rows[1]).toHaveTextContent('Unknown');
  });
});
