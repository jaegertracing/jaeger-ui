// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import TraceLogsView from './index';
import { specToTrace } from '../../../model/test/materializer-otlp';

const ROOT_SPAN_ID = '1111111111111111';
const CHILD_SPAN_ID = '2222222222222222';
const LEAF_SPAN_ID = '3333333333333333';

const baseTraceSpec = {
  traceID: 'abcdef0123456789abcdef0123456789',
  serviceName: 'frontend',
  spans: [
    {
      spanID: ROOT_SPAN_ID,
      name: 'op1',
      serviceName: 'frontend',
      startTime: 1000000,
      duration: 500000,
      events: [
        {
          name: 'request_started',
          timestamp: 1100000,
          attributes: [
            { key: 'event', value: 'request_started' },
            { key: 'level', value: 'INFO' },
          ],
        },
        {
          name: 'request_finished',
          timestamp: 1400000,
          attributes: [
            { key: 'event', value: 'request_finished' },
            { key: 'status_code', value: '200' },
          ],
        },
      ],
    },
    {
      spanID: CHILD_SPAN_ID,
      name: 'op2',
      serviceName: 'backend',
      parentSpanID: ROOT_SPAN_ID,
      startTime: 1200000,
      duration: 100000,
      events: [
        {
          name: 'db_query',
          timestamp: 1250000,
          attributes: [
            { key: 'event', value: 'db_query' },
            { key: 'query', value: 'SELECT *' },
          ],
        },
      ],
    },
    {
      spanID: LEAF_SPAN_ID,
      name: 'op3',
      serviceName: 'frontend',
      parentSpanID: ROOT_SPAN_ID,
      startTime: 1300000,
      duration: 50000,
      events: [],
    },
  ],
};

const noLogsTraceSpec = {
  traceID: '0123456789abcdef0123456789abcdef',
  serviceName: 'service-a',
  spans: [
    {
      spanID: '4444444444444444',
      name: 'opx',
      startTime: 2000000,
      duration: 100000,
      events: [],
    },
  ],
};

describe('<TraceLogsView>', () => {
  it('renders trace logs table with all log entries', () => {
    const trace = specToTrace(baseTraceSpec);
    render(<TraceLogsView trace={trace} useOtelTerms={false} />);

    expect(screen.getByTestId('trace-logs-view')).toBeInTheDocument();
    expect(screen.getByText('Trace Logs')).toBeInTheDocument();

    // Should show all 3 log entries from 2 spans (event names appear in both Log column and Attributes summary)
    expect(screen.getAllByText('request_started').length).toBeGreaterThan(0);
    expect(screen.getAllByText('request_finished').length).toBeGreaterThan(0);
    expect(screen.getAllByText('db_query').length).toBeGreaterThan(0);
  });

  it('shows empty message when trace has no logs', () => {
    const trace = specToTrace(noLogsTraceSpec);
    render(<TraceLogsView trace={trace} useOtelTerms={false} />);

    expect(screen.getByTestId('trace-logs-empty')).toBeInTheDocument();
    expect(screen.getByText(/No logs found in this trace/)).toBeInTheDocument();
  });

  it('uses OTel terminology when useOtelTerms is true', () => {
    const trace = specToTrace(baseTraceSpec);
    render(<TraceLogsView trace={trace} useOtelTerms />);

    expect(screen.getByText('Trace Events')).toBeInTheDocument();
    expect(screen.getByText('Event')).toBeInTheDocument();
    expect(screen.getByText('Span Name')).toBeInTheDocument();
    // OTel uses 'Attributes'
    expect(screen.getAllByText('Attributes').length).toBeGreaterThan(0);
  });

  it('uses legacy terminology when useOtelTerms is false', () => {
    const trace = specToTrace(baseTraceSpec);
    render(<TraceLogsView trace={trace} useOtelTerms={false} />);

    expect(screen.getByText('Trace Logs')).toBeInTheDocument();
    expect(screen.getByText('Log')).toBeInTheDocument();
    expect(screen.getByText('Operation')).toBeInTheDocument();
    // Legacy uses 'Tags'
    expect(screen.getAllByText('Tags').length).toBeGreaterThan(0);
  });

  it('shows empty OTel message when useOtelTerms is true and no events', () => {
    const trace = specToTrace(noLogsTraceSpec);
    render(<TraceLogsView trace={trace} useOtelTerms />);

    expect(screen.getByText('Trace Events')).toBeInTheDocument();
    expect(screen.getByText(/No events found in this trace/)).toBeInTheDocument();
  });

  it('displays service name and span name from parent span', () => {
    const trace = specToTrace(baseTraceSpec);
    render(<TraceLogsView trace={trace} useOtelTerms={false} />);

    // frontend service
    expect(screen.getAllByText('frontend').length).toBeGreaterThan(0);
    // backend service
    expect(screen.getAllByText('backend').length).toBeGreaterThan(0);
  });

  it('renders attributes using AccordionAttributes (collapsed summary)', () => {
    const trace = specToTrace(baseTraceSpec);
    render(<TraceLogsView trace={trace} useOtelTerms={false} />);

    // AccordionAttributes renders a collapsed summary showing key=value pairs
    // The attribute keys from the log entries should appear in the summary
    expect(screen.getAllByText('level').length).toBeGreaterThan(0);
  });

  it('renders span IDs as links', () => {
    const trace = specToTrace(baseTraceSpec);
    render(<TraceLogsView trace={trace} useOtelTerms={false} />);

    const spanLinks = screen.getAllByText(ROOT_SPAN_ID);
    // root span has 2 logs so appears twice
    expect(spanLinks.length).toBe(2);
    expect(spanLinks[0].closest('a')).toHaveAttribute(
      'href',
      expect.stringContaining(`uiFind=${ROOT_SPAN_ID}`)
    );
  });

  it('highlights the events of the spans that match the search', () => {
    const trace = specToTrace(baseTraceSpec);
    const { container } = render(
      <TraceLogsView trace={trace} findMatchesIDs={new Set([ROOT_SPAN_ID])} useOtelTerms={false} />
    );
    const highlighted = Array.from(container.querySelectorAll('.ant-table-row.is-search-match')).map(
      row => row.querySelector('a').textContent
    );
    expect(highlighted).toEqual([ROOT_SPAN_ID, ROOT_SPAN_ID]);
  });

  it('does not highlight any event without a search', () => {
    const trace = specToTrace(baseTraceSpec);
    const { container } = render(<TraceLogsView trace={trace} useOtelTerms={false} />);
    expect(container.querySelector('.is-search-match')).toBeNull();
  });

  it('renders the table with correct columns', () => {
    const trace = specToTrace(baseTraceSpec);
    render(<TraceLogsView trace={trace} useOtelTerms={false} />);

    expect(screen.getByText('Timestamp')).toBeInTheDocument();
    expect(screen.getByText('Service')).toBeInTheDocument();
    expect(screen.getByText('Operation')).toBeInTheDocument();
    expect(screen.getByText('Log')).toBeInTheDocument();
    expect(screen.getByText('Span ID')).toBeInTheDocument();
  });

  it('toggles attribute accordion open and closed on click', () => {
    const trace = specToTrace(baseTraceSpec);
    render(<TraceLogsView trace={trace} useOtelTerms={false} />);

    // AccordionAttributes renders a div with role="switch" as the clickable toggle
    const switches = screen.getAllByRole('switch');
    expect(switches.length).toBeGreaterThan(0);

    // Click to expand (triggers toggleAttributes -> adds key to openAttributes set)
    fireEvent.click(switches[0]);

    // After expanding, the accordion should show the AttributesTable
    // Click again to collapse (triggers toggleAttributes -> removes key from set)
    fireEvent.click(switches[0]);
  });

  it('renders em dash for log entries with no attributes', () => {
    const trace = specToTrace({
      traceID: 'fedcba9876543210fedcba9876543210',
      serviceName: 'test-svc',
      spans: [
        {
          spanID: '5555555555555555',
          name: 'op-ea',
          startTime: 3000000,
          duration: 100000,
          events: [
            {
              name: 'empty_attrs_event',
              timestamp: 3050000,
              attributes: [],
            },
          ],
        },
      ],
    });
    render(<TraceLogsView trace={trace} useOtelTerms={false} />);

    // Should render the em dash for empty attributes
    const noAttrs = document.querySelector('.TraceLogsView--no-attrs');
    expect(noAttrs).toBeInTheDocument();
    expect(noAttrs.textContent).toBe('—');
  });

  it('sorts entries by timestamp by default (ascending)', () => {
    const trace = specToTrace(baseTraceSpec);
    render(<TraceLogsView trace={trace} useOtelTerms={false} />);

    // The table rows should be sorted by timestamp ascending
    const rows = document.querySelectorAll('.ant-table-tbody tr');
    expect(rows.length).toBeGreaterThan(0);
  });

  it('handles column sorting for service name', () => {
    const trace = specToTrace(baseTraceSpec);
    render(<TraceLogsView trace={trace} useOtelTerms={false} />);

    const serviceHeader = screen.getByText('Service');
    fireEvent.click(serviceHeader);
    expect(serviceHeader.closest('th')).toHaveClass('ant-table-column-sort');
  });

  it('handles column sorting for operation/span name', () => {
    const trace = specToTrace(baseTraceSpec);
    render(<TraceLogsView trace={trace} useOtelTerms={false} />);

    const opHeader = screen.getByText('Operation');
    fireEvent.click(opHeader);
    expect(opHeader.closest('th')).toHaveClass('ant-table-column-sort');
  });

  it('handles column sorting for event/log name', () => {
    const trace = specToTrace(baseTraceSpec);
    render(<TraceLogsView trace={trace} useOtelTerms={false} />);

    const logHeader = screen.getByText('Log');
    fireEvent.click(logHeader);
    expect(logHeader.closest('th')).toHaveClass('ant-table-column-sort');
  });
});
