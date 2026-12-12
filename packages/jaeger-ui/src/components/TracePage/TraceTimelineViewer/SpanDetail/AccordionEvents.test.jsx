// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom';

import EventList from './AccordionEvents';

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

  it('observes content and dispatches detail-measure on resize when spanID is set', () => {
    let observerCallback;
    const mockObserve = vi.fn();
    const mockDisconnect = vi.fn();
    const mockResizeObserver = vi.fn().mockImplementation(function (cb) {
      observerCallback = cb;
      this.observe = mockObserve;
      this.disconnect = mockDisconnect;
    });
    vi.stubGlobal('ResizeObserver', mockResizeObserver);

    const originalDispatchEvent = window.dispatchEvent;
    const mockDispatchEvent = vi.fn();
    window.dispatchEvent = mockDispatchEvent;

    const manyLogs = Array.from({ length: 5 }, (_, i) => ({
      timestamp: 10 + i,
      name: 'event',
      attributes: [{ key: 'message', value: `event ${i}` }],
    }));
    const propsWithSpanID = {
      ...defaultProps,
      events: manyLogs,
      currentViewRangeTime: [0.0, 1.0],
      initialVisibleCount: 3,
      spanID: 'test-span-123',
    };
    const { unmount } = render(<EventList {...propsWithSpanID} />);

    expect(mockObserve).toHaveBeenCalled();

    act(() => {
      observerCallback();
    });

    expect(mockDispatchEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'jaeger:detail-measure',
        detail: { spanID: 'test-span-123' },
      })
    );

    unmount();
    expect(mockDisconnect).toHaveBeenCalled();

    window.dispatchEvent = originalDispatchEvent;
    vi.unstubAllGlobals();
  });

  it('dispatches list-resize on resize when spanID is not set', () => {
    let observerCallback;
    const mockResizeObserver = vi.fn().mockImplementation(function (cb) {
      observerCallback = cb;
      this.observe = vi.fn();
      this.disconnect = vi.fn();
    });
    vi.stubGlobal('ResizeObserver', mockResizeObserver);

    const originalDispatchEvent = window.dispatchEvent;
    const mockDispatchEvent = vi.fn();
    window.dispatchEvent = mockDispatchEvent;

    const manyLogs = Array.from({ length: 5 }, (_, i) => ({
      timestamp: 10 + i,
      name: 'event',
      attributes: [{ key: 'message', value: `event ${i}` }],
    }));
    const propsWithoutSpanID = {
      ...defaultProps,
      events: manyLogs,
      currentViewRangeTime: [0.0, 1.0],
      initialVisibleCount: 3,
      spanID: undefined,
    };
    render(<EventList {...propsWithoutSpanID} />);

    act(() => {
      observerCallback();
    });

    expect(mockDispatchEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'jaeger:list-resize' }));

    window.dispatchEvent = originalDispatchEvent;
    vi.unstubAllGlobals();
  });

  it('does not observe a static list', () => {
    const mockObserve = vi.fn();
    const mockResizeObserver = vi.fn().mockImplementation(function () {
      this.observe = mockObserve;
      this.disconnect = vi.fn();
    });
    vi.stubGlobal('ResizeObserver', mockResizeObserver);

    render(<EventList {...defaultProps} onItemToggle={undefined} />);
    expect(mockObserve).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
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
