// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';

import SpanBar from './SpanBar';
import { makeAttributes } from '../../../model/attributes';

describe('<SpanBar>', () => {
  const shortLabel = 'omg-so-awesome';
  const longLabel = 'omg-awesome-long-label';

  const props = {
    longLabel,
    shortLabel,
    color: '#fff',
    hintSide: 'right',
    viewEnd: 1,
    viewStart: 0,
    getViewedBounds: s => {
      // Event entries
      if (s === 10) {
        return { start: 0.1, end: 0.1 };
      }
      if (s === 20) {
        return { start: 0.2, end: 0.2 };
      }
      return { error: 'error' };
    },
    rpc: {
      viewStart: 0.25,
      viewEnd: 0.75,
      color: '#000',
    },
    traceStartTime: 0,
    span: {
      spanId: 'test-span',
      traceId: 'test-trace',
      name: 'test-op',
      startTime: 0,
      duration: 100,
      attributes: [],
      resource: {
        serviceName: 'test-service',
        attributes: [],
      },
      warnings: null,
      events: [
        {
          timestamp: 10,
          attributes: [
            { key: 'message', value: 'oh the log message' },
            { key: 'something', value: 'else' },
          ],
        },
        {
          timestamp: 10,
          attributes: [
            { key: 'message', value: 'oh the second log message' },
            { key: 'something', value: 'different' },
          ],
        },
        {
          timestamp: 20,
          attributes: [
            { key: 'message', value: 'oh the next log message' },
            { key: 'more', value: 'stuff' },
          ],
        },
      ],
    },
  };

  it('renders without exploding', () => {
    render(<SpanBar {...props} />);
    const labelElm = screen.getByText(shortLabel);
    expect(labelElm).toBeInTheDocument();
    expect(screen.queryByText(longLabel)).toBeNull();
    fireEvent.mouseOver(labelElm);
    expect(screen.getByText(longLabel)).toBeInTheDocument();
    expect(screen.queryByText(shortLabel)).toBeNull();
    fireEvent.mouseOut(labelElm);
    expect(screen.getByText(shortLabel)).toBeInTheDocument();
    expect(screen.queryByText(longLabel)).toBeNull();
  });

  it('event markers count', () => {
    // 3 event entries, two grouped together with the same timestamp
    render(<SpanBar {...props} />);
    expect(screen.getAllByTestId('SpanBar--logMarker').length).toEqual(2);
  });

  describe('popover of an event marker', () => {
    const events = props.span.events.map(event => ({
      ...event,
      attributes: makeAttributes(event.attributes),
    }));
    const popoverProps = { ...props, span: { ...props.span, events } };

    it('shows the events of the marker under a header with their count, and no event can be opened', async () => {
      render(<SpanBar {...popoverProps} />);
      fireEvent.mouseEnter(screen.getAllByTestId('SpanBar--logMarker')[0]);

      const count = await screen.findByText('Logs (2)');
      expect(count.closest('.EventMarkerPopover--header')).not.toBeNull();
      const popoverContent = count.closest('.EventMarkerPopover');
      expect(popoverContent).toHaveTextContent('oh the log message');
      expect(popoverContent).toHaveTextContent('oh the second log message');
      expect(popoverContent).not.toHaveTextContent('oh the next log message');
      expect(popoverContent).toHaveTextContent('Log timestamps are relative to the start time');
      expect(within(popoverContent).queryByRole('switch')).toBeNull();
      expect(within(popoverContent).queryByRole('button')).toBeNull();
    });

    it('calls the events of the marker Events with the OpenTelemetry terms', async () => {
      render(<SpanBar {...popoverProps} useOtelTerms />);
      fireEvent.mouseEnter(screen.getAllByTestId('SpanBar--logMarker')[1]);

      expect(await screen.findByText('Events (1)')).toBeInTheDocument();
    });
  });

  it('Critical Path is rendered', () => {
    const newProps = {
      ...props,
      criticalPath: [
        {
          spanId: 'Test-SpanId',
          section_start: 10,
          section_end: 20,
        },
      ],
      getViewedBounds: () => ({ start: 0.1, end: 0.5 }),
    };
    const wrapper = render(<SpanBar {...newProps} />);
    expect(wrapper.getAllByTestId('SpanBar--criticalPath').length).toEqual(1);
  });

  it('Critical Path tooltip is visible on hover', () => {
    const newProps = {
      ...props,
      criticalPath: [
        {
          spanId: 'Test-SpanId',
          section_start: 10,
          section_end: 20,
        },
      ],
      getViewedBounds: () => ({ start: 0.1, end: 0.5 }),
    };
    render(<SpanBar {...newProps} />);

    const criticalPathEl = screen.getByTestId('SpanBar--criticalPath');
    fireEvent.mouseEnter(criticalPathEl);

    const criticalPathTooltip = screen.getByRole('tooltip');
    expect(criticalPathTooltip.textContent).toMatch(
      'A segment on the critical path of the overall trace/request/workflow.'
    );
  });

  it('Critical Path tooltip closes when the pointer leaves the element that was hovered', async () => {
    const newProps = {
      ...props,
      criticalPath: [
        {
          spanId: 'Test-SpanId',
          section_start: 10,
          section_end: 20,
        },
      ],
      getViewedBounds: () => ({ start: 0.1, end: 0.5 }),
    };
    render(<SpanBar {...newProps} />);

    const criticalPathEl = screen.getByTestId('SpanBar--criticalPath');
    fireEvent.mouseEnter(criticalPathEl);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    // The browser sends mouseleave only to the element that received mouseenter, so the
    // segment must still be that element.
    expect(screen.getByTestId('SpanBar--criticalPath')).toBe(criticalPathEl);
    fireEvent.mouseLeave(criticalPathEl);
    // jsdom runs no CSS transition, so a closed tooltip stays in the document in its leave motion.
    await waitFor(() => expect(document.querySelector('.ant-tooltip').className).toMatch(/-leave/));
  });
});
