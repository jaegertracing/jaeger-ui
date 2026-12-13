// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';

import EventList from './EventList';

const mockAccordionAttributes = jest.fn();
vi.mock('./AccordionAttributes', () =>
  mockDefault(props => {
    mockAccordionAttributes(props);
    return (
      <div data-testid="event-item" onClick={props.onToggle}>
        LogItem
      </div>
    );
  })
);

describe('<EventList>', () => {
  const events = [
    {
      timestamp: 10,
      name: 'event',
      attributes: [
        { key: 'message', value: 'oh the event message' },
        { key: 'something', value: 'else' },
      ],
    },
    {
      timestamp: 20,
      name: 'event',
      attributes: [
        { key: 'message', value: 'oh the next event message' },
        { key: 'more', value: 'stuff' },
      ],
    },
  ];

  const defaultInRangeLogs = [events[0]];
  const defaultInRangeLogsCount = defaultInRangeLogs.length;
  const defaultTotalCount = events.length;
  const inRangeCountText = `${defaultInRangeLogsCount} of ${defaultTotalCount}`;
  const defaultProps = {
    events,
    onItemToggle: jest.fn(),
    openedItems: new Set([events[1]]),
    timestamp: 5,
    traceDuration: 100,
    currentViewRangeTime: [0.0, 0.12],
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders without crashing', () => {
    render(<EventList {...defaultProps} />);
    expect(screen.getByText(inRangeCountText)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /show all/i })).toBeInTheDocument();
  });

  it('shows neither a count nor a range control when every event is in the view range', () => {
    render(<EventList {...defaultProps} currentViewRangeTime={[0.0, 1.0]} />);
    expect(screen.getAllByTestId('event-item')).toHaveLength(defaultTotalCount);
    expect(screen.queryByText(/\d+ of \d+/)).toBeNull();
    expect(screen.queryByRole('button', { name: /show all|show in range/i })).toBeNull();
  });

  it('shows every event when it is static, also an event outside the view range, and has no range control', () => {
    render(<EventList {...defaultProps} onItemToggle={undefined} />);
    expect(screen.getAllByTestId('event-item')).toHaveLength(defaultTotalCount);
    expect(screen.queryByText(/\d+ of \d+/)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows event items', () => {
    render(<EventList {...defaultProps} />);
    const items = screen.getAllByTestId('event-item');
    expect(items.length).toBe(defaultInRangeLogsCount);
  });

  it('calls onItemToggle when a event item is toggled', () => {
    render(<EventList {...defaultProps} />);
    const items = screen.getAllByTestId('event-item');

    items.forEach((item, index) => {
      fireEvent.click(item);
      expect(defaultProps.onItemToggle).toHaveBeenCalledWith(defaultInRangeLogs[index]);
    });
  });

  it('propagates isOpen to event items correctly', () => {
    render(<EventList {...defaultProps} />);
    expect(mockAccordionAttributes).toHaveBeenCalledTimes(defaultInRangeLogsCount);
    expect(mockAccordionAttributes.mock.calls[0][0].isOpen).toBe(
      defaultProps.openedItems.has(defaultInRangeLogs[0])
    );
  });

  it('shows all events when "show all" is clicked', () => {
    render(<EventList {...defaultProps} />);
    fireEvent.click(screen.getByRole('button', { name: /show all/i }));
    expect(screen.queryByText(inRangeCountText)).toBeNull();
    const items = screen.getAllByTestId('event-item');
    expect(items.length).toBe(defaultTotalCount);
    expect(screen.getByRole('button', { name: /show in range/i })).toBeInTheDocument();
  });

  it('displays in-range events again when "show in range" is clicked', () => {
    render(<EventList {...defaultProps} />);
    fireEvent.click(screen.getByRole('button', { name: /show all/i }));
    fireEvent.click(screen.getByRole('button', { name: /show in range/i }));
    expect(screen.getByText(inRangeCountText)).toBeInTheDocument();
    const items = screen.getAllByTestId('event-item');
    expect(items.length).toBe(defaultInRangeLogsCount);
    expect(screen.getByRole('button', { name: /show all/i })).toBeInTheDocument();
  });

  it('shows more events on "show N more" and fewer again on "show fewer"', () => {
    const manyLogs = Array.from({ length: 5 }, (_, i) => ({
      timestamp: 10 + i,
      name: 'event',
      attributes: [{ key: 'message', value: `event ${i}` }],
    }));
    render(
      <EventList
        {...defaultProps}
        events={manyLogs}
        currentViewRangeTime={[0.0, 1.0]}
        initialVisibleCount={3}
      />
    );
    expect(screen.getAllByTestId('event-item')).toHaveLength(3);

    fireEvent.click(screen.getByRole('button', { name: 'show 2 more' }));
    expect(screen.getAllByTestId('event-item')).toHaveLength(5);

    fireEvent.click(screen.getByRole('button', { name: 'show fewer' }));
    expect(screen.getAllByTestId('event-item')).toHaveLength(3);
  });

  it('counts only the events inside the view range in "show N more"', () => {
    const manyLogs = Array.from({ length: 5 }, (_, i) => ({
      timestamp: 10 + i,
      name: 'event',
      attributes: [{ key: 'message', value: `event ${i}` }],
    }));
    // The view range ends at 5 + 0.085 * 100 = 13.5, so the event at 14 is outside it.
    render(
      <EventList
        {...defaultProps}
        events={manyLogs}
        currentViewRangeTime={[0.0, 0.085]}
        initialVisibleCount={3}
      />
    );
    expect(screen.getByText('4 of 5')).toBeInTheDocument();
    expect(screen.getAllByTestId('event-item')).toHaveLength(3);

    fireEvent.click(screen.getByRole('button', { name: 'show 1 more' }));
    expect(screen.getAllByTestId('event-item')).toHaveLength(4);
  });

  it('states what the timestamps are relative to above the range line and the first event', () => {
    render(<EventList {...defaultProps} />);
    const timestampNote = screen.getByText(
      'Log timestamps are relative to the start time of the full trace.'
    );
    const precedes = other =>
      Boolean(timestampNote.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING);

    expect(precedes(screen.getByText(inRangeCountText))).toBe(true);
    expect(precedes(screen.getAllByTestId('event-item')[0])).toBe(true);
  });

  describe('span-relative timestamps', () => {
    const spanStartTime = (3600 + 44 * 60) * 1000 * 1000;

    it('switches between trace and span time without opening an event', () => {
      const lateEvents = [10000, 20000].map(offset => ({
        timestamp: spanStartTime + offset,
        name: 'event',
        attributes: [],
      }));
      render(
        <EventList
          {...defaultProps}
          events={lateEvents}
          timestamp={0}
          spanStartTime={spanStartTime}
          traceDuration={spanStartTime + 100000}
          currentViewRangeTime={[0, 1]}
        />
      );

      const labels = () => mockAccordionAttributes.mock.calls.map(([props]) => props.label);
      expect(labels()).toEqual(['1h 44m', '1h 44m']);

      mockAccordionAttributes.mockClear();
      fireEvent.click(screen.getByRole('button', { name: 'relative to span' }));
      expect(labels()).toEqual(['10ms', '20ms']);
      expect(screen.getByText(/relative to the start time of this span/i)).toBeInTheDocument();
      expect(defaultProps.onItemToggle).not.toHaveBeenCalled();

      mockAccordionAttributes.mockClear();
      fireEvent.click(screen.getByRole('button', { name: 'relative to trace' }));
      expect(labels()).toEqual(['1h 44m', '1h 44m']);
      expect(screen.getByText(/relative to the start time of the full trace/i)).toBeInTheDocument();
    });

    it('still filters by the trace timeline in span-relative mode', () => {
      render(<EventList {...defaultProps} spanStartTime={10} />);

      fireEvent.click(screen.getByRole('button', { name: 'relative to span' }));
      expect(screen.getByText(inRangeCountText)).toBeInTheDocument();
      expect(screen.getAllByTestId('event-item')).toHaveLength(defaultInRangeLogsCount);

      fireEvent.click(screen.getByRole('button', { name: 'show all' }));
      expect(screen.getAllByTestId('event-item')).toHaveLength(defaultTotalCount);
      fireEvent.click(screen.getByRole('button', { name: 'show in range' }));
      expect(screen.getAllByTestId('event-item')).toHaveLength(defaultInRangeLogsCount);
    });

    it('shows negative, zero and positive offsets from the span start', () => {
      const eventsAroundStart = [-10000, 0, 20000].map(offset => ({
        timestamp: spanStartTime + offset,
        name: 'event',
        attributes: [],
      }));
      render(
        <EventList
          {...defaultProps}
          events={eventsAroundStart}
          currentViewRangeTime={undefined}
          spanStartTime={spanStartTime}
        />
      );

      mockAccordionAttributes.mockClear();
      fireEvent.click(screen.getByRole('button', { name: 'relative to span' }));
      expect(mockAccordionAttributes.mock.calls.map(([props]) => props.label)).toEqual([
        '-10ms',
        '0μs',
        '20ms',
      ]);
    });

    it('offers the control only for interactive lists with a span start', () => {
      const { rerender } = render(<EventList {...defaultProps} />);
      expect(screen.queryByRole('button', { name: 'relative to span' })).toBeNull();

      rerender(<EventList {...defaultProps} spanStartTime={0} onItemToggle={undefined} />);
      expect(screen.queryByRole('button', { name: 'relative to span' })).toBeNull();

      rerender(<EventList {...defaultProps} spanStartTime={0} />);
      expect(screen.getByRole('button', { name: 'relative to span' })).toBeInTheDocument();
    });
  });

  it('is interactive when it has a handler for its items', () => {
    render(<EventList {...defaultProps} />);

    expect(mockAccordionAttributes).toHaveBeenCalledTimes(defaultInRangeLogsCount);

    mockAccordionAttributes.mock.calls.forEach(callArgs => {
      const childProps = callArgs[0];
      expect(childProps.interactive).toBe(true);
      expect(childProps.onToggle).toBeInstanceOf(Function);
    });
  });

  it('is static without a handler for its items: it has no "show N more" button and no event can be opened', () => {
    const manyLogs = Array.from({ length: 5 }, (_, i) => ({
      timestamp: 10 + i,
      name: 'event',
      attributes: [{ key: 'message', value: `event ${i}` }],
    }));
    const { onItemToggle: _unused, ...staticProps } = defaultProps;
    render(
      <EventList
        {...staticProps}
        events={manyLogs}
        currentViewRangeTime={[0.0, 1.0]}
        initialVisibleCount={3}
      />
    );

    expect(screen.getAllByTestId('event-item')).toHaveLength(5);
    expect(screen.queryByRole('button', { name: /show \d+ more/i })).toBeNull();
    mockAccordionAttributes.mock.calls.forEach(callArgs => {
      const childProps = callArgs[0];
      expect(childProps.interactive).toBe(false);
      expect(childProps.onToggle).toBeNull();
    });
  });
});

describe('<EventList> OTEL specifics', () => {
  const events = [
    {
      timestamp: 10,
      name: 'otel-event-name',
      attributes: [],
    },
  ];

  const defaultProps = {
    events,
    onItemToggle: jest.fn(),
    timestamp: 0,
    traceDuration: 100,
    currentViewRangeTime: [0.0, 1.0],
    useOtelTerms: true,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('includes event name in label when useOtelTerms is true', () => {
    render(<EventList {...defaultProps} />);
    expect(mockAccordionAttributes).toHaveBeenCalledWith(
      expect.objectContaining({
        label: expect.stringContaining('otel-event-name'),
      })
    );
  });

  it('passes correct props for events with no attributes', () => {
    render(<EventList {...defaultProps} />);
    expect(mockAccordionAttributes).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [],
        interactive: true,
      })
    );
  });
});
