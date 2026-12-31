// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';

import SpanBar from './SpanBar';
import { createViewedBoundsFunc } from './utils';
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

  describe('critical path segments', () => {
    const renderSections = (sections, getViewedBounds) => {
      const criticalPath = sections.map(([sectionStart, sectionEnd]) => ({
        spanID: 'span',
        sectionStart,
        sectionEnd,
      }));
      const span = { ...props.span, events: [] };
      render(
        <SpanBar {...props} span={span} criticalPath={criticalPath} getViewedBounds={getViewedBounds} />
      );
      return screen.queryAllByTestId('SpanBar--criticalPath').map(({ style }) => ({
        left: Number(parseFloat(style.left).toFixed(3)),
        width: Number(parseFloat(style.width).toFixed(3)),
      }));
    };
    const viewOf = (viewStart, viewEnd) =>
      createViewedBoundsFunc({ min: 0, max: 100000, viewStart, viewEnd });

    it('keeps sections with a visible gap apart, in time order', () => {
      expect(
        renderSections(
          [
            [50000, 60000],
            [10000, 20000],
          ],
          viewOf(0, 1)
        )
      ).toEqual([
        { left: 10, width: 10 },
        { left: 50, width: 10 },
      ]);
    });

    it('joins sections that are too close to be told apart, also when one contains another', () => {
      expect(
        renderSections(
          [
            [10000, 30000],
            [15000, 20000],
            [30010, 40000],
          ],
          viewOf(0, 1)
        )
      ).toEqual([{ left: 10, width: 30 }]);
    });

    it('separates joined sections when the view is zoomed in', () => {
      const sections = [
        [10000, 10010],
        [10020, 10030],
      ];
      expect(renderSections(sections, viewOf(0.1, 0.11))).toHaveLength(2);
    });

    it('leaves out sections outside the view', () => {
      const sections = [
        [0, 1000],
        [50000, 51000],
        [99000, 100000],
      ];
      expect(renderSections(sections, viewOf(0.4, 0.6))).toHaveLength(1);
    });

    it('limits the number of elements for a bar with a large number of sections', () => {
      const sections = Array.from({ length: 80000 }, (_, i) => [i * 1.25, i * 1.25 + 1]);
      expect(renderSections(sections, viewOf(0, 1))).toHaveLength(1);
    });
  });
});
