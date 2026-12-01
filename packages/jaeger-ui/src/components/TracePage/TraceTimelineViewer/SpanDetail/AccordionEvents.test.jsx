// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom';

import AccordionEvents from './AccordionEvents';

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

describe('<AccordionEvents>', () => {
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
  const defaultProps = {
    events,
    isOpen: false,
    onItemToggle: jest.fn(),
    onToggle: jest.fn(),
    openedItems: new Set([events[1]]),
    timestamp: 5,
    traceDuration: 100,
    currentViewRangeTime: [0.0, 0.12],
    interactive: true,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders without crashing', () => {
    render(<AccordionEvents {...defaultProps} />);
    const header = screen.getByRole('switch');
    expect(header).toHaveTextContent(`Logs (${defaultInRangeLogsCount} of ${defaultTotalCount})`);
    expect(screen.getByRole('button', { name: /show all/i })).toBeInTheDocument();
  });

  it('hides event items when not expanded', () => {
    render(<AccordionEvents {...defaultProps} />);
    expect(screen.queryByTestId('event-item')).not.toBeInTheDocument();
  });

  it('shows event items when expanded', () => {
    render(<AccordionEvents {...defaultProps} isOpen />);
    const items = screen.getAllByTestId('event-item');
    expect(items.length).toBe(defaultInRangeLogsCount);
  });

  it('calls onItemToggle when a event item is toggled', () => {
    render(<AccordionEvents {...defaultProps} isOpen />);
    const items = screen.getAllByTestId('event-item');

    items.forEach((item, index) => {
      fireEvent.click(item);
      expect(defaultProps.onItemToggle).toHaveBeenCalledWith(defaultInRangeLogs[index]);
    });
  });

  it('propagates isOpen to event items correctly', () => {
    render(<AccordionEvents {...defaultProps} isOpen />);
    expect(mockAccordionAttributes).toHaveBeenCalledTimes(defaultInRangeLogsCount);
    expect(mockAccordionAttributes.mock.calls[0][0].isOpen).toBe(
      defaultProps.openedItems.has(defaultInRangeLogs[0])
    );
  });

  it('calls onToggle when the header is clicked', () => {
    render(<AccordionEvents {...defaultProps} />);
    fireEvent.click(screen.getByRole('switch'));
    expect(defaultProps.onToggle).toHaveBeenCalled();
  });

  it('shows all events when "show all" is clicked', () => {
    render(<AccordionEvents {...defaultProps} isOpen />);
    fireEvent.click(screen.getByRole('button', { name: /show all/i }));
    expect(screen.getByRole('switch')).toHaveTextContent(`Logs (${defaultTotalCount})`);
    const items = screen.getAllByTestId('event-item');
    expect(items.length).toBe(defaultTotalCount);
    expect(screen.getByRole('button', { name: /show in range/i })).toBeInTheDocument();
  });

  it('displays in-range events again when "show in range" is clicked', () => {
    render(<AccordionEvents {...defaultProps} isOpen />);
    fireEvent.click(screen.getByRole('button', { name: /show all/i }));
    fireEvent.click(screen.getByRole('button', { name: /show in range/i }));
    expect(screen.getByRole('switch')).toHaveTextContent(
      `Logs (${defaultInRangeLogsCount} of ${defaultTotalCount})`
    );
    const items = screen.getAllByTestId('event-item');
    expect(items.length).toBe(defaultInRangeLogsCount);
    expect(screen.getByRole('button', { name: /show all/i })).toBeInTheDocument();
  });

  it('does not toggle the accordion when the event range controls are clicked', () => {
    render(<AccordionEvents {...defaultProps} isOpen />);

    fireEvent.click(screen.getByRole('button', { name: /show all/i }));
    expect(defaultProps.onToggle).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /show in range/i }));
    expect(defaultProps.onToggle).not.toHaveBeenCalled();
  });

  it('shows more events on "show more" and fewer again on "show less"', () => {
    const manyLogs = Array.from({ length: 5 }, (_, i) => ({
      timestamp: 10 + i,
      name: 'event',
      attributes: [{ key: 'message', value: `event ${i}` }],
    }));
    render(
      <AccordionEvents
        {...defaultProps}
        events={manyLogs}
        currentViewRangeTime={[0.0, 1.0]}
        initialVisibleCount={3}
        isOpen
      />
    );
    expect(screen.getAllByTestId('event-item')).toHaveLength(3);

    fireEvent.click(screen.getByRole('button', { name: /show more/i }));
    expect(screen.getAllByTestId('event-item')).toHaveLength(5);

    fireEvent.click(screen.getByRole('button', { name: /show less/i }));
    expect(screen.getAllByTestId('event-item')).toHaveLength(3);
  });

  it('is interactive by default', () => {
    const { interactive: _unused, ...propsWithoutInteractive } = defaultProps;
    render(<AccordionEvents {...propsWithoutInteractive} isOpen />);

    const header = screen.getByRole('switch');
    expect(header).toBeInTheDocument();
    fireEvent.click(header);
    expect(propsWithoutInteractive.onToggle).toHaveBeenCalledTimes(1);
    expect(mockAccordionAttributes).toHaveBeenCalledTimes(defaultInRangeLogsCount);

    mockAccordionAttributes.mock.calls.forEach(callArgs => {
      const childProps = callArgs[0];
      expect(childProps.interactive).toBe(true);
      expect(childProps.onToggle).toBeInstanceOf(Function);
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
    const { unmount } = render(<AccordionEvents {...propsWithSpanID} isOpen />);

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
    render(<AccordionEvents {...propsWithoutSpanID} isOpen />);

    act(() => {
      observerCallback();
    });

    expect(mockDispatchEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'jaeger:list-resize' }));

    window.dispatchEvent = originalDispatchEvent;
    vi.unstubAllGlobals();
  });

  it('does not observe when accordion is closed', () => {
    const mockObserve = vi.fn();
    const mockResizeObserver = vi.fn().mockImplementation(function () {
      this.observe = mockObserve;
      this.disconnect = vi.fn();
    });
    vi.stubGlobal('ResizeObserver', mockResizeObserver);

    render(<AccordionEvents {...defaultProps} isOpen={false} />);
    expect(mockObserve).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
  });

  describe('span-relative timestamps', () => {
    const longTraceStart = 0;
    const oneHourFortyFourMin = (1 * 3600 + 44 * 60) * 1000 * 1000;
    const longTraceEvents = [
      {
        timestamp: oneHourFortyFourMin + 10 * 1000,
        name: 'log-1',
        attributes: [{ key: 'message', value: 'first' }],
      },
      {
        timestamp: oneHourFortyFourMin + 20 * 1000,
        name: 'log-2',
        attributes: [{ key: 'message', value: 'second' }],
      },
    ];

    it('defaults to trace-relative timestamps and toggles to span-relative without toggling accordion', () => {
      render(
        <AccordionEvents
          {...defaultProps}
          events={longTraceEvents}
          timestamp={longTraceStart}
          spanStartTime={oneHourFortyFourMin}
          traceDuration={oneHourFortyFourMin + 100 * 1000}
          currentViewRangeTime={[0, 1]}
          isOpen
        />
      );

      expect(mockAccordionAttributes.mock.calls.map(c => c[0].label)).toEqual(['1h 44m', '1h 44m']);
      expect(screen.getByText(/relative to the start time of the full trace/i)).toBeInTheDocument();

      const toggleBtn = screen.getByRole('button', { name: /relative to span/i });
      expect(toggleBtn).toHaveAttribute('aria-pressed', 'false');

      mockAccordionAttributes.mockClear();
      fireEvent.click(toggleBtn);

      expect(defaultProps.onToggle).not.toHaveBeenCalled();
      expect(mockAccordionAttributes.mock.calls.map(c => c[0].label)).toEqual(['10ms', '20ms']);
      expect(screen.getByText(/relative to the start time of this span/i)).toBeInTheDocument();

      const backToggleBtn = screen.getByRole('button', { name: /relative to trace/i });
      expect(backToggleBtn).toHaveAttribute('aria-pressed', 'true');

      mockAccordionAttributes.mockClear();
      fireEvent.click(backToggleBtn);

      expect(defaultProps.onToggle).not.toHaveBeenCalled();
      expect(mockAccordionAttributes.mock.calls.map(c => c[0].label)).toEqual(['1h 44m', '1h 44m']);
      expect(screen.getByText(/relative to the start time of the full trace/i)).toBeInTheDocument();
    });

    it('keeps timeline range filtering trace-relative when span-relative timestamps are enabled', () => {
      render(<AccordionEvents {...defaultProps} spanStartTime={8} isOpen />);

      fireEvent.click(screen.getByRole('button', { name: /relative to span/i }));

      expect(screen.getByRole('switch')).toHaveTextContent(
        `Logs (${defaultInRangeLogsCount} of ${defaultTotalCount})`
      );
      expect(screen.getAllByTestId('event-item')).toHaveLength(defaultInRangeLogsCount);

      fireEvent.click(screen.getByRole('button', { name: /show all/i }));
      expect(screen.getAllByTestId('event-item')).toHaveLength(defaultTotalCount);
    });

    it('handles zero and negative offsets relative to spanStartTime', () => {
      const edgeEvents = [
        { timestamp: 1000000, name: 'before', attributes: [] },
        { timestamp: 6000000, name: 'exact', attributes: [] },
        { timestamp: 6000500, name: 'after', attributes: [] },
      ];
      render(
        <AccordionEvents
          {...defaultProps}
          events={edgeEvents}
          timestamp={0}
          spanStartTime={6000000}
          traceDuration={10000000}
          currentViewRangeTime={[0, 1]}
          isOpen
        />
      );

      mockAccordionAttributes.mockClear();
      fireEvent.click(screen.getByRole('button', { name: /relative to span/i }));

      expect(mockAccordionAttributes.mock.calls.map(c => c[0].label)).toEqual(['-5s', '0μs', '500μs']);
    });

    it('does not render relative toggle when spanStartTime is omitted or non-interactive', () => {
      const { rerender } = render(<AccordionEvents {...defaultProps} isOpen />);
      expect(screen.queryByRole('button', { name: /relative to span/i })).not.toBeInTheDocument();

      rerender(<AccordionEvents {...defaultProps} spanStartTime={8} interactive={false} isOpen />);
      expect(screen.queryByRole('button', { name: /relative to span/i })).not.toBeInTheDocument();
    });
  });
});

describe('<AccordionEvents> OTEL specifics', () => {
  const events = [
    {
      timestamp: 10,
      name: 'otel-event-name',
      attributes: [],
    },
  ];

  const defaultProps = {
    events,
    isOpen: true,
    onItemToggle: jest.fn(),
    onToggle: jest.fn(),
    timestamp: 0,
    traceDuration: 100,
    currentViewRangeTime: [0.0, 1.0],
    interactive: true,
    useOtelTerms: true,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('includes event name in label when useOtelTerms is true', () => {
    render(<AccordionEvents {...defaultProps} />);
    expect(mockAccordionAttributes).toHaveBeenCalledWith(
      expect.objectContaining({
        label: expect.stringContaining('otel-event-name'),
      })
    );
  });

  it('passes correct props for events with no attributes', () => {
    render(<AccordionEvents {...defaultProps} />);
    expect(mockAccordionAttributes).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [],
        interactive: true,
      })
    );
  });
});
