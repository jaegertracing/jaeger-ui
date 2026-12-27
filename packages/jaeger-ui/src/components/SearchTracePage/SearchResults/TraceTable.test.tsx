// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import TraceTable from './TraceTable';
import * as orderBy from './order-by';
import { toOrderBy, fromOrderBy } from './sort';
import type { Microseconds } from '../../../types/units';
import { useSearchResultsStore } from './store.search-results';
import { formatDisplayTime, STANDARD_DATETIME_FORMAT } from '../../../utils/date';
import defaultConfig from '../../../constants/default-config';
import getConfig from '../../../utils/config/get-config';

vi.mock('../../../utils/config/get-config', () => mockDefault(vi.fn(() => ({}))));

const FIXED_START_TIME = 1700000000000000 as Microseconds;
const FIXED_LOCAL_START_TIME = (new Date(2026, 9, 15, 15, 4, 5, 123).getTime() * 1000) as Microseconds;

const makeTrace = (id: string, errorSpanCount = 0) => ({
  traceID: id,
  traceName: `Trace ${id}`,
  rootServiceName: 'service-a',
  rootOperationName: 'op-a',
  startTime: FIXED_START_TIME,
  duration: 1000 as Microseconds,
  spanCount: 3,
  errorSpanCount,
  orphanSpanCount: 0,
  services: [{ name: 'service-a', spanCount: 3, errorSpanCount }],
});

const mockTraces = [makeTrace('a'), makeTrace('b'), makeTrace('c'), makeTrace('d', 2), makeTrace('e')];

const defaultProps = {
  traceSummaries: mockTraces,
  maxTraceDuration: 1000 as Microseconds,
  getLink: (traceID: string) => ({ pathname: `/trace/${traceID}` }),
  disableComparisons: true,
  cohortIds: new Set<string>(),
  uploadedTraceIDs: new Set<string>(),
  toggleComparison: vi.fn(),
};

describe('TraceTable', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useSearchResultsStore.setState({ startTimeDisplay: 'absolute', sortBy: orderBy.MOST_RECENT });
  });

  it('renders correct row count for a 5-trace fixture', () => {
    render(
      <MemoryRouter>
        <TraceTable {...defaultProps} />
      </MemoryRouter>
    );
    const rows = screen.getAllByText(/Trace [a-e]/);
    expect(rows).toHaveLength(5);
  });

  it('only warns for a positive orphan count and suggests reloading a backend trace', async () => {
    const traces = [
      makeTrace('a'),
      { ...makeTrace('b'), orphanSpanCount: undefined },
      { ...makeTrace('c'), orphanSpanCount: 2 },
    ];
    render(
      <MemoryRouter>
        <TraceTable {...defaultProps} traceSummaries={traces} />
      </MemoryRouter>
    );
    const warning = screen.getByRole('img', { name: 'Incomplete trace' });
    expect(screen.getByRole('row', { name: /Trace c/ })).toContainElement(warning);
    fireEvent.mouseEnter(warning);
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent('2 spans have missing parent spans');
    expect(tooltip).toHaveTextContent('reloading');
  });

  it('explains an incomplete upload without suggesting a reload', async () => {
    render(
      <MemoryRouter>
        <TraceTable
          {...defaultProps}
          traceSummaries={[{ ...makeTrace('a'), orphanSpanCount: 1 }]}
          uploadedTraceIDs={new Set(['a'])}
        />
      </MemoryRouter>
    );
    fireEvent.focus(screen.getByRole('img', { name: 'Incomplete trace' }));
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent('1 span has missing parent span');
    expect(tooltip).not.toHaveTextContent('reloading');
  });

  it('shows correct error count for traces with errored spans', () => {
    const { container } = render(
      <MemoryRouter>
        <TraceTable {...defaultProps} />
      </MemoryRouter>
    );
    const rows = container.querySelectorAll('tbody tr');
    const traceD = Array.from(rows).find(r => r.textContent?.includes('Trace d'));
    expect(traceD).toBeTruthy();
    const cells = traceD!.querySelectorAll('td');
    const errorsCell = cells[3];
    expect(within(errorsCell as HTMLElement).getByText('2')).toBeInTheDocument();
  });

  it('rows are keyboard-accessible with tabIndex and respond to Enter/Space', () => {
    const { container } = render(
      <MemoryRouter>
        <TraceTable {...defaultProps} />
      </MemoryRouter>
    );
    const firstRow = container.querySelector('tbody tr')!;
    expect(firstRow.getAttribute('tabindex')).toBe('0');
    // Click and keydown should not throw
    fireEvent.click(firstRow.querySelectorAll('td')[1]);
    fireEvent.keyDown(firstRow, { key: 'Enter' });
    fireEvent.keyDown(firstRow, { key: ' ' });
  });

  it('renders comparison checkboxes when comparisons are enabled', () => {
    const toggleComparison = vi.fn();
    const { container } = render(
      <MemoryRouter>
        <TraceTable {...defaultProps} disableComparisons={false} toggleComparison={toggleComparison} />
      </MemoryRouter>
    );
    const checkboxes = container.querySelectorAll('input[type="checkbox"]');
    expect(checkboxes).toHaveLength(mockTraces.length);
  });

  it('renders comparison checkboxes with accessible aria-label', () => {
    render(
      <MemoryRouter>
        <TraceTable {...defaultProps} disableComparisons={false} />
      </MemoryRouter>
    );
    mockTraces.forEach(trace => {
      expect(
        screen.getByRole('checkbox', { name: `Select trace ${trace.traceName} for comparison` })
      ).toBeInTheDocument();
    });
  });

  it('renders comparison checkbox aria-label with traceID when traceName is empty', () => {
    const traces = [{ ...mockTraces[0], traceID: '1234567890abcdef', traceName: '' }];
    render(
      <MemoryRouter>
        <TraceTable {...defaultProps} traceSummaries={traces} disableComparisons={false} />
      </MemoryRouter>
    );
    expect(
      screen.getByRole('checkbox', { name: 'Select trace 1234567890abcdef for comparison' })
    ).toBeInTheDocument();
  });

  it('does not render comparison checkboxes when comparisons are disabled', () => {
    const { container } = render(
      <MemoryRouter>
        <TraceTable {...defaultProps} disableComparisons={true} />
      </MemoryRouter>
    );
    const checkboxes = container.querySelectorAll('input[type="checkbox"]');
    expect(checkboxes).toHaveLength(0);
  });

  it('toggles comparison when the compare cell is clicked', () => {
    const toggleComparison = vi.fn();
    const { container } = render(
      <MemoryRouter>
        <TraceTable {...defaultProps} disableComparisons={false} toggleComparison={toggleComparison} />
      </MemoryRouter>
    );
    // Click the <td> — the whole cell triggers the toggle, not just the checkbox input
    const firstCell = container.querySelector('tbody tr td')!;
    fireEvent.click(firstCell);
    expect(toggleComparison).toHaveBeenCalled();
  });

  it('falls back to traceID when traceName is empty', () => {
    const traces = [{ ...mockTraces[0], traceName: '' }];
    render(
      <MemoryRouter>
        <TraceTable {...defaultProps} traceSummaries={traces} />
      </MemoryRouter>
    );
    expect(screen.getByText(mockTraces[0].traceID)).toBeInTheDocument();
  });

  it('shows error icon in service pill when service has error spans', () => {
    const traces = [makeTrace('x', 3)];
    const { container } = render(
      <MemoryRouter>
        <TraceTable {...defaultProps} traceSummaries={traces} />
      </MemoryRouter>
    );
    expect(container.querySelector('svg')).toBeInTheDocument();
  });
});

describe('Start Time display toggle', () => {
  beforeEach(() => {
    vi.mocked(getConfig).mockReturnValue({ ...defaultConfig });
    localStorage.clear();
    useSearchResultsStore.setState({ startTimeDisplay: 'absolute', sortBy: orderBy.MOST_RECENT });
  });

  it('renders absolute formatted time by default', () => {
    render(
      <MemoryRouter>
        <TraceTable {...defaultProps} />
      </MemoryRouter>
    );
    expect(screen.getAllByText(formatDisplayTime(FIXED_START_TIME, STANDARD_DATETIME_FORMAT))).toHaveLength(
      mockTraces.length
    );
  });

  it.each([
    [undefined, 'October 15 2026, 15:04:05.123'],
    ['24h', 'October 15 2026, 15:04:05.123'],
    ['12h', 'October 15 2026, 3:04:05.123 pm'],
  ] as const)('formats absolute start time according to timeFormat=%s', (timeFormat, expectedTimestamp) => {
    vi.mocked(getConfig).mockReturnValue({ ...defaultConfig, timeFormat });
    const traces = [{ ...makeTrace('t1'), startTime: FIXED_LOCAL_START_TIME }];
    render(
      <MemoryRouter>
        <TraceTable {...defaultProps} traceSummaries={traces} />
      </MemoryRouter>
    );

    expect(screen.getByText(expectedTimestamp)).toBeInTheDocument();
  });

  it.each([
    [undefined, 'October 15 2026, 15:04:05.123'],
    ['24h', 'October 15 2026, 15:04:05.123'],
    ['12h', 'October 15 2026, 3:04:05.123 pm'],
  ] as const)(
    'shows the configured %s absolute timestamp in the tooltip when relative display is selected',
    async (timeFormat, expectedTooltip) => {
      vi.mocked(getConfig).mockReturnValue({ ...defaultConfig, timeFormat });
      useSearchResultsStore.setState({ startTimeDisplay: 'relative', sortBy: orderBy.MOST_RECENT });
      const traces = [{ ...makeTrace('t1'), startTime: FIXED_LOCAL_START_TIME }];
      const { container } = render(
        <MemoryRouter>
          <TraceTable {...defaultProps} traceSummaries={traces} />
        </MemoryRouter>
      );

      expect(screen.queryByText(expectedTooltip)).not.toBeInTheDocument();
      const cells = container.querySelectorAll('tbody tr td');
      const startTimeSpan = cells[cells.length - 1]?.querySelector('span');
      expect(startTimeSpan).toBeTruthy();
      fireEvent.mouseEnter(startTimeSpan!);

      expect(await screen.findByRole('tooltip')).toHaveTextContent(expectedTooltip);
    }
  );

  it('switches to relative time when the header toggle is clicked', () => {
    render(
      <MemoryRouter>
        <TraceTable {...defaultProps} />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Toggle start time format' }));
    expect(
      screen.queryByText(formatDisplayTime(FIXED_START_TIME, STANDARD_DATETIME_FORMAT))
    ).not.toBeInTheDocument();
    expect(useSearchResultsStore.getState().startTimeDisplay).toBe('relative');
  });

  it('clicking the toggle does not trigger column sorting', () => {
    render(
      <MemoryRouter>
        <TraceTable {...defaultProps} />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Toggle start time format' }));
    expect(useSearchResultsStore.getState().sortBy).toBe(orderBy.MOST_RECENT);
  });

  it('persists the preference to localStorage', () => {
    render(
      <MemoryRouter>
        <TraceTable {...defaultProps} />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Toggle start time format' }));
    const stored = JSON.parse(localStorage.getItem('jaeger.search-results.mode') ?? '{}');
    expect(stored.state.startTimeDisplay).toBe('relative');
  });
});

describe('sort onChange wiring', () => {
  beforeEach(() => {
    useSearchResultsStore.setState({ sortBy: orderBy.MOST_RECENT });
  });

  it('updates the store sortBy when a sortable column header is clicked', () => {
    render(
      <MemoryRouter>
        <TraceTable {...defaultProps} />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByText('Spans'));
    expect(useSearchResultsStore.getState().sortBy).toBe(orderBy.LEAST_SPANS);
  });

  it('flips sort direction instead of deactivating when AntD fires cancel', () => {
    // Start with descend on spans (MOST_SPANS).
    // Clicking the active column triggers AntD's cancel event (order=undefined,
    // columnKey=undefined). Our onChange handler intercepts this and flips
    // descend→ascend, producing LEAST_SPANS instead of falling back to MOST_RECENT.
    useSearchResultsStore.setState({ sortBy: orderBy.MOST_SPANS });
    render(
      <MemoryRouter>
        <TraceTable {...defaultProps} />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByText('Spans'));
    expect(useSearchResultsStore.getState().sortBy).toBe(orderBy.LEAST_SPANS);
  });
});

describe('toOrderBy', () => {
  it('maps traceName+ascend to TRACE_NAME_ASC', () => {
    expect(toOrderBy('traceName', 'ascend')).toBe(orderBy.TRACE_NAME_ASC);
  });

  it('maps traceName+descend to TRACE_NAME_DESC', () => {
    expect(toOrderBy('traceName', 'descend')).toBe(orderBy.TRACE_NAME_DESC);
  });

  it('maps spans+descend to MOST_SPANS', () => {
    expect(toOrderBy('spans', 'descend')).toBe(orderBy.MOST_SPANS);
  });

  it('maps spans+ascend to LEAST_SPANS', () => {
    expect(toOrderBy('spans', 'ascend')).toBe(orderBy.LEAST_SPANS);
  });

  it('maps errors+descend to MOST_ERRORS', () => {
    expect(toOrderBy('errors', 'descend')).toBe(orderBy.MOST_ERRORS);
  });

  it('maps errors+ascend to LEAST_ERRORS', () => {
    expect(toOrderBy('errors', 'ascend')).toBe(orderBy.LEAST_ERRORS);
  });

  it('maps duration+descend to LONGEST_FIRST', () => {
    expect(toOrderBy('duration', 'descend')).toBe(orderBy.LONGEST_FIRST);
  });

  it('maps duration+ascend to SHORTEST_FIRST', () => {
    expect(toOrderBy('duration', 'ascend')).toBe(orderBy.SHORTEST_FIRST);
  });

  it('maps startTime+descend to MOST_RECENT', () => {
    expect(toOrderBy('startTime', 'descend')).toBe(orderBy.MOST_RECENT);
  });

  it('maps startTime+ascend to OLDEST_FIRST', () => {
    expect(toOrderBy('startTime', 'ascend')).toBe(orderBy.OLDEST_FIRST);
  });

  it('returns MOST_RECENT when order is cleared', () => {
    expect(toOrderBy('spans', undefined)).toBe(orderBy.MOST_RECENT);
    expect(toOrderBy('duration', undefined)).toBe(orderBy.MOST_RECENT);
    expect(toOrderBy(undefined, undefined)).toBe(orderBy.MOST_RECENT);
  });
});

describe('fromOrderBy', () => {
  it('maps TRACE_NAME_ASC to traceName+ascend', () => {
    expect(fromOrderBy(orderBy.TRACE_NAME_ASC)).toEqual({ key: 'traceName', order: 'ascend' });
  });

  it('maps TRACE_NAME_DESC to traceName+descend', () => {
    expect(fromOrderBy(orderBy.TRACE_NAME_DESC)).toEqual({ key: 'traceName', order: 'descend' });
  });

  it('maps MOST_SPANS to spans+descend', () => {
    expect(fromOrderBy(orderBy.MOST_SPANS)).toEqual({ key: 'spans', order: 'descend' });
  });

  it('maps LEAST_SPANS to spans+ascend', () => {
    expect(fromOrderBy(orderBy.LEAST_SPANS)).toEqual({ key: 'spans', order: 'ascend' });
  });

  it('maps MOST_ERRORS to errors+descend', () => {
    expect(fromOrderBy(orderBy.MOST_ERRORS)).toEqual({ key: 'errors', order: 'descend' });
  });

  it('maps LEAST_ERRORS to errors+ascend', () => {
    expect(fromOrderBy(orderBy.LEAST_ERRORS)).toEqual({ key: 'errors', order: 'ascend' });
  });

  it('maps LONGEST_FIRST to duration+descend', () => {
    expect(fromOrderBy(orderBy.LONGEST_FIRST)).toEqual({ key: 'duration', order: 'descend' });
  });

  it('maps SHORTEST_FIRST to duration+ascend', () => {
    expect(fromOrderBy(orderBy.SHORTEST_FIRST)).toEqual({ key: 'duration', order: 'ascend' });
  });

  it('maps OLDEST_FIRST to startTime+ascend', () => {
    expect(fromOrderBy(orderBy.OLDEST_FIRST)).toEqual({ key: 'startTime', order: 'ascend' });
  });
  it('maps MOST_RECENT to startTime+descend', () => {
    expect(fromOrderBy(orderBy.MOST_RECENT)).toEqual({ key: 'startTime', order: 'descend' });
  });

  it('throws an error for an unknown sort value', () => {
    expect(() => fromOrderBy('unknown-sort-value' as any)).toThrowError('Unhandled OrderBy value');
  });
});

describe('column suppression for unsupported backends', () => {
  const makeUnsupportedTrace = (id: string) => ({
    traceID: id,
    traceName: `Trace ${id}`,
    rootServiceName: 'svc',
    rootOperationName: 'op',
    startTime: FIXED_START_TIME,
    duration: 1000 as Microseconds,
    spanCount: 10,
    errorSpanCount: undefined,
    orphanSpanCount: undefined,
    services: [],
  });

  const makeNoSpanCountTrace = (id: string) => ({
    ...makeUnsupportedTrace(id),
    spanCount: undefined,
  });

  it('hides the Errors column when all summaries have undefined errorSpanCount', () => {
    const traces = [makeUnsupportedTrace('u1'), makeUnsupportedTrace('u2')];
    render(
      <MemoryRouter>
        <TraceTable {...defaultProps} traceSummaries={traces} />
      </MemoryRouter>
    );
    expect(screen.queryByText('Errors')).not.toBeInTheDocument();
  });

  it('hides the Services column when all summaries have empty services', () => {
    const traces = [makeUnsupportedTrace('u1'), makeUnsupportedTrace('u2')];
    render(
      <MemoryRouter>
        <TraceTable {...defaultProps} traceSummaries={traces} />
      </MemoryRouter>
    );
    expect(screen.queryByText('Services')).not.toBeInTheDocument();
  });

  it('shows the Errors column and renders - for unsupported rows in mixed results', () => {
    const supported = makeTrace('s1', 2);
    const unsupported = makeUnsupportedTrace('u1');
    render(
      <MemoryRouter>
        <TraceTable {...defaultProps} traceSummaries={[supported, unsupported]} />
      </MemoryRouter>
    );
    expect(screen.getByText('Errors')).toBeInTheDocument();
    const rows = document.querySelectorAll('tbody tr');
    const unsupportedRow = Array.from(rows).find(r => r.textContent?.includes('Trace u1'));
    expect(unsupportedRow).toBeTruthy();
    // Find the Errors column index from the header, then check same index in the data row
    const headers = Array.from(document.querySelectorAll('thead th'));
    const errorsIndex = headers.findIndex(h => h.textContent?.includes('Errors'));
    expect(errorsIndex).toBeGreaterThan(-1);
    const cells = unsupportedRow!.querySelectorAll('td');
    expect(cells[errorsIndex].textContent).toBe('-');
  });

  it('hides the Spans column when all summaries have undefined spanCount', () => {
    const traces = [makeNoSpanCountTrace('u1'), makeNoSpanCountTrace('u2')];
    render(
      <MemoryRouter>
        <TraceTable {...defaultProps} traceSummaries={traces} />
      </MemoryRouter>
    );
    expect(screen.queryByText('Spans')).not.toBeInTheDocument();
  });

  it('shows the Spans column and renders - for rows without spanCount in mixed results', () => {
    const supported = makeTrace('s1', 0);
    const noSpanCount = makeNoSpanCountTrace('u1');
    render(
      <MemoryRouter>
        <TraceTable {...defaultProps} traceSummaries={[supported, noSpanCount]} />
      </MemoryRouter>
    );
    expect(screen.getByText('Spans')).toBeInTheDocument();
    const headers = Array.from(document.querySelectorAll('thead th'));
    const spansIndex = headers.findIndex(h => h.textContent?.includes('Spans'));
    expect(spansIndex).toBeGreaterThan(-1);
    const rows = document.querySelectorAll('tbody tr');
    const row = Array.from(rows).find(r => r.textContent?.includes('Trace u1'));
    expect(row).toBeTruthy();
    expect(row!.querySelectorAll('td')[spansIndex].textContent).toBe('-');
  });

  it('shows both columns when at least one summary has services and errorSpanCount', () => {
    const supported = makeTrace('s1', 0);
    const unsupported = makeUnsupportedTrace('u1');
    render(
      <MemoryRouter>
        <TraceTable {...defaultProps} traceSummaries={[supported, unsupported]} />
      </MemoryRouter>
    );
    expect(screen.getByText('Services')).toBeInTheDocument();
    expect(screen.getByText('Errors')).toBeInTheDocument();
  });
});
