// Copyright (c) 2026 The Jaeger Authors.
// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter, createMemoryRouter, RouterProvider, useLocation } from 'react-router-dom';
import userEvent from '@testing-library/user-event';

import ResultItem from './ResultItem';
import * as markers from './ResultItem.markers';
import { specToTrace } from '../../../model/test/materializer-otlp';
import { traceToTraceSummary } from '../../../model/trace-summary';
import * as tracking from './index.track';
import getConfig from '../../../utils/config/get-config';
import defaultConfig from '../../../constants/default-config';
import type { TraceSummary } from '../../../types/trace-summary';
import type { Microseconds } from '../../../types/units';

vi.mock('../../../utils/config/get-config', () => mockDefault(vi.fn(() => ({}))));

// Helper function to wrap component with Router
const renderWithRouter = (ui: React.ReactElement) => {
  return render(ui, { wrapper: MemoryRouter });
};

let traceSummary: TraceSummary;

beforeEach(() => {
  vi.mocked(getConfig).mockReturnValue({ ...defaultConfig });
  const trace = specToTrace({
    traceID: '0123456789abcdef0123456789abcdef',
    serviceName: 'frontend',
    spans: [
      { spanID: 'root', name: 'GET /orders', kind: 'server', startTime: 1000, duration: 500 },
      {
        spanID: 'child',
        parentSpanID: 'root',
        serviceName: 'backend',
        name: 'fetch-orders',
        startTime: 1100,
        duration: 250,
      },
    ],
  });
  traceSummary = traceToTraceSummary(trace);
});

it.each([
  ['12h', '3:04:05 pm'],
  ['24h', '15:04:05'],
] as const)('renders the complete start time in %s format', (timeFormat, expected) => {
  vi.mocked(getConfig).mockReturnValue({ ...defaultConfig, timeFormat });
  const startTime = (new Date(2026, 9, 15, 15, 4, 5).getTime() * 1000) as Microseconds;
  const { container } = renderWithRouter(
    <ResultItem
      traceSummary={{ ...traceSummary, startTime }}
      durationPercent={50}
      linkTo={{ pathname: '/' }}
      toggleComparison={() => {}}
      isInDiffCohort={false}
      disableComparision={false}
    />
  );

  expect(container.querySelector('.ub-tx-right-align')).toHaveTextContent(expected);
});

it('<ResultItem /> should render base case correctly', () => {
  renderWithRouter(
    <ResultItem
      traceSummary={traceSummary}
      durationPercent={50}
      linkTo={{ pathname: '/' }}
      toggleComparison={() => {}}
      isInDiffCohort={false}
      disableComparision={false}
    />
  );
  expect(screen.getByTestId(markers.NUM_SPANS)).toHaveTextContent(`${traceSummary.spanCount} Spans`);
  const serviceTagsContainer = screen.getByTestId(markers.SERVICE_TAGS);
  const serviceTags = serviceTagsContainer.querySelectorAll('li > .ServicePills--tag');
  expect(serviceTags).toHaveLength(traceSummary.services.length);
});

it('<ResultItem /> should not render any ServiceTags when there are no services', () => {
  renderWithRouter(
    <ResultItem
      traceSummary={{ ...traceSummary, services: [] }}
      durationPercent={50}
      linkTo={{ pathname: '/' }}
      toggleComparison={() => {}}
      isInDiffCohort={false}
      disableComparision={false}
    />
  );
  const serviceTagsContainer = screen.getByTestId(markers.SERVICE_TAGS);
  const serviceTags = serviceTagsContainer.querySelectorAll('li > .ServicePills--tag');
  expect(serviceTags).toHaveLength(0);
});

it('<ResultItem /> should render error icon on ServiceTags that have an error span', () => {
  // Assume the summary has at least one service.
  expect(traceSummary.services.length).toBeGreaterThan(0);
  const targetService = traceSummary.services[0];

  // Mark the first service as having errors.
  const summaryWithError: TraceSummary = {
    ...traceSummary,
    errorSpanCount: 1,
    services: traceSummary.services.map((s, i) => (i === 0 ? { ...s, errorSpanCount: 1 } : s)),
  };

  renderWithRouter(
    <ResultItem
      traceSummary={summaryWithError}
      durationPercent={50}
      linkTo={{ pathname: '/' }}
      toggleComparison={() => {}}
      isInDiffCohort={false}
      disableComparision={false}
    />
  );

  const serviceTagsContainer = screen.getByTestId(markers.SERVICE_TAGS);
  const errorTag = Array.from(serviceTagsContainer.querySelectorAll('li > .ServicePills--tag')).find(tag =>
    tag.textContent?.includes(targetService.name)
  );

  expect(errorTag).toBeDefined();
  expect(errorTag!.querySelector('.ServicePills--errorIcon')).toBeInTheDocument();
});

it('passes router state to destination route when linkTo is a TracePageLink', async () => {
  function Destination() {
    const location = useLocation();
    return <div data-testid="state">{JSON.stringify(location.state)}</div>;
  }

  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: (
          <ResultItem
            traceSummary={traceSummary}
            durationPercent={50}
            linkTo={{ pathname: '/trace/abc', state: { fromSearch: '/search?service=foo' } }}
            toggleComparison={() => {}}
            isInDiffCohort={false}
            disableComparision={false}
          />
        ),
      },
      { path: '/trace/:id', element: <Destination /> },
    ],
    { initialEntries: ['/'] }
  );

  const user = userEvent.setup();
  render(<RouterProvider router={router} />);

  // ResultItem renders two Links (ResultItemTitle + the body row); click the first one
  await user.click(screen.getAllByRole('link')[0]);

  expect(screen.getByTestId('state')).toHaveTextContent(
    JSON.stringify({ fromSearch: '/search?service=foo' })
  );
});

it('renders Uploaded tag when isUploaded is true', () => {
  renderWithRouter(
    <ResultItem
      traceSummary={traceSummary}
      durationPercent={50}
      linkTo={{ pathname: '/' }}
      toggleComparison={() => {}}
      isInDiffCohort={false}
      disableComparision={false}
      isUploaded
    />
  );
  expect(screen.getByText('Uploaded')).toBeInTheDocument();
});

it.each([
  ['suggests a reload of an incomplete trace from the backend', false, true],
  ['makes no reload suggestion for an incomplete uploaded trace', true, false],
])('%s', async (_title, isUploaded, hasReloadSuggestion) => {
  renderWithRouter(
    <ResultItem
      traceSummary={{ ...traceSummary, orphanSpanCount: 3 }}
      durationPercent={50}
      linkTo={{ pathname: '/' }}
      toggleComparison={() => {}}
      isInDiffCohort={false}
      disableComparision={false}
      isUploaded={isUploaded}
    />
  );

  fireEvent.mouseEnter(screen.getByText('Incomplete'));
  const tooltip = await screen.findByRole('tooltip');
  expect(tooltip).toHaveTextContent('3 spans have missing parent spans.');
  expect(tooltip.textContent?.includes('reloading the trace')).toBe(hasReloadSuggestion);
});

it('does not render Uploaded tag when isUploaded is false', () => {
  renderWithRouter(
    <ResultItem
      traceSummary={traceSummary}
      durationPercent={50}
      linkTo={{ pathname: '/' }}
      toggleComparison={() => {}}
      isInDiffCohort={false}
      disableComparision={false}
      isUploaded={false}
    />
  );
  expect(screen.queryByText('Uploaded')).not.toBeInTheDocument();
});

it('calls trackConversions on click', () => {
  const spy = vi.spyOn(tracking, 'trackConversions');
  renderWithRouter(
    <ResultItem
      traceSummary={traceSummary}
      durationPercent={50}
      linkTo={{ pathname: '/' }}
      toggleComparison={() => {}}
      isInDiffCohort={false}
      disableComparision={false}
    />
  );
  const buttons = screen.getAllByRole('button');
  buttons[0].click();
  expect(spy).toHaveBeenCalledWith(tracking.EAltViewActions.Traces);
});

it('<ResultItem /> hides span tag when spanCount is undefined', () => {
  const summary: TraceSummary = {
    ...traceSummary,
    spanCount: undefined,
    errorSpanCount: undefined,
    orphanSpanCount: undefined,
  };
  renderWithRouter(
    <ResultItem
      traceSummary={summary}
      durationPercent={50}
      linkTo={{ pathname: '/' }}
      toggleComparison={() => {}}
      isInDiffCohort={false}
      disableComparision={false}
    />
  );
  expect(screen.queryByTestId(markers.NUM_SPANS)).not.toBeInTheDocument();
});
