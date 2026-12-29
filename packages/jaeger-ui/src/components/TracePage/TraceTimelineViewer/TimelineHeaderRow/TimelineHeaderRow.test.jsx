// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';

import TimelineHeaderRow from './TimelineHeaderRow';
import { createTimelineScaleForTrace, getCollapsedTickLabels } from '../collapsedGaps';

vi.mock('../TimelineRow', () => {
  const TimelineRowMock = ({ children, className }) => (
    <div className={className || 'TimelineRow'}>{children}</div>
  );
  TimelineRowMock.Cell = ({ width, children, className }) => (
    <div className={`TimelineRow--cellMock ${className || ''}`} data-width={width}>
      {children}
    </div>
  );
  return {
    default: TimelineRowMock,
  };
});

vi.mock('./TimelineViewingLayer', () => ({
  default: ({ boundsInvalidator, viewRangeTime }) => (
    <div
      data-testid="timeline-viewing-layer"
      data-bounds-invalidator={boundsInvalidator}
      data-view-range-time={JSON.stringify(viewRangeTime)}
    />
  ),
}));

vi.mock('../Ticks', () => ({
  default: ({ numTicks, startTime, endTime, showLabels, tickLabels }) => (
    <div
      data-tick-labels={tickLabels ? JSON.stringify(tickLabels) : undefined}
      data-testid="ticks"
      data-num-ticks={numTicks}
      data-start-time={startTime}
      data-end-time={endTime}
      data-show-labels={showLabels ? 'true' : 'false'}
    />
  ),
}));

vi.mock('./TimelineCollapser', () => ({
  default: () => <div data-testid="timeline-collapser" />,
}));

describe('<TimelineHeaderRow>', () => {
  const nameColumnWidth = 0.25;
  const props = {
    nameColumnWidth,
    duration: 1234,
    numTicks: 5,
    onCollapseAll: jest.fn(),
    onCollapseOne: jest.fn(),
    onColummWidthChange: jest.fn(),
    onSidePanelWidthChange: jest.fn(),
    onExpandAll: jest.fn(),
    onExpandOne: jest.fn(),
    resizerMax: 0.85,
    timelineBarsVisible: true,
    updateNextViewRangeTime: jest.fn(),
    updateViewRangeTime: jest.fn(),
    viewRangeTime: {
      current: [0.1, 0.9],
    },
  };

  it('renders without exploding', () => {
    const { container } = render(<TimelineHeaderRow {...props} />);
    expect(container.querySelector('.TimelineHeaderRow')).toBeInTheDocument();
  });

  it('propagates the name column width', () => {
    const { container } = render(<TimelineHeaderRow {...props} />);
    const cells = container.querySelectorAll('.TimelineRow--cellMock');

    expect(cells[0]).toHaveAttribute('data-width', nameColumnWidth.toString());
    expect(cells[1]).toHaveAttribute('data-width', (1 - nameColumnWidth).toString());
  });

  it('renders the title', () => {
    render(<TimelineHeaderRow {...props} />);
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('Service & Operation');
  });

  it('renders "Span Name" in the title when useOtelTerms is true', () => {
    render(<TimelineHeaderRow {...props} useOtelTerms />);
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('Service & Span Name');
  });

  it('renders the TimelineViewingLayer', () => {
    render(<TimelineHeaderRow {...props} />);
    const viewingLayer = screen.getByTestId('timeline-viewing-layer');

    expect(viewingLayer).toBeInTheDocument();
    expect(viewingLayer).toHaveAttribute('data-bounds-invalidator', nameColumnWidth.toString());
    expect(viewingLayer).toHaveAttribute('data-view-range-time', JSON.stringify(props.viewRangeTime));
  });

  it('renders the Ticks', () => {
    render(<TimelineHeaderRow {...props} />);
    const ticks = screen.getByTestId('ticks');
    const [viewStart, viewEnd] = props.viewRangeTime.current;

    expect(ticks).toBeInTheDocument();
    expect(ticks).toHaveAttribute('data-num-ticks', props.numTicks.toString());
    expect(ticks).toHaveAttribute('data-start-time', (viewStart * props.duration).toString());
    expect(ticks).toHaveAttribute('data-end-time', (viewEnd * props.duration).toString());
    expect(ticks).toHaveAttribute('data-show-labels', 'true');
  });

  it('renders the VerticalResizer', () => {
    render(<TimelineHeaderRow {...props} />);
    const resizer = screen.getByTestId('vertical-resizer');

    expect(resizer).toBeInTheDocument();
    expect(resizer.querySelector('.VerticalResizer--dragger')).toHaveStyle({ left: '25%' });
  });

  describe('side panel visible', () => {
    const sidePanelWidth = 0.3;
    const sidePanelProps = {
      ...props,
      sidePanelVisible: true,
      sidePanelWidth,
      sidePanelTitle: <span>title of the side panel</span>,
      resizerMax: 1 - sidePanelWidth,
    };

    it('renders the side panel title in the side panel header cell', () => {
      const { container } = render(<TimelineHeaderRow {...sidePanelProps} />);
      const cell = container.querySelector('.TimelineHeaderRow--sidePanelCell');
      expect(cell).toContainElement(screen.getByText('title of the side panel'));
    });

    it.each([true, false])('places dividers after the side-panel header with bars visible=%s', visible => {
      const { container } = render(<TimelineHeaderRow {...sidePanelProps} timelineBarsVisible={visible} />);
      const cell = container.querySelector('.TimelineHeaderRow--sidePanelCell');
      for (const resizer of screen.getAllByTestId('vertical-resizer')) {
        expect(cell.compareDocumentPosition(resizer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      }
    });

    it('renders no side panel title when the side panel is hidden', () => {
      render(<TimelineHeaderRow {...sidePanelProps} sidePanelVisible={false} />);
      expect(screen.queryByText('title of the side panel')).toBeNull();
    });

    it.each([0.3, 0.56])('places the side-panel divider on the column boundary at width %s', width => {
      render(<TimelineHeaderRow {...sidePanelProps} sidePanelWidth={width} />);
      const resizers = screen.getAllByTestId('vertical-resizer');
      expect(resizers).toHaveLength(2);
      expect(resizers[0]).not.toHaveClass('is-flipped');
      expect(resizers[1]).not.toHaveClass('is-flipped');
      expect(parseFloat(resizers[1].querySelector('.VerticalResizer--dragger').style.left)).toBeCloseTo(
        (1 - width) * 100
      );
    });

    it('keeps an exact-boundary drag active across a header rerender', () => {
      const onSidePanelWidthChange = vi.fn();
      const { rerender } = render(
        <TimelineHeaderRow {...sidePanelProps} onSidePanelWidthChange={onSidePanelWidthChange} />
      );
      const resizer = screen.getAllByTestId('vertical-resizer')[1];
      resizer.getBoundingClientRect = () => ({ left: 0, width: 1000 });
      const dragger = resizer.querySelector('.VerticalResizer--dragger');
      fireEvent.mouseDown(dragger, { clientX: 700, button: 0 });
      rerender(<TimelineHeaderRow {...sidePanelProps} onSidePanelWidthChange={onSidePanelWidthChange} />);
      fireEvent.mouseMove(window, { clientX: 600 });
      expect(resizer).toHaveClass('isDraggingLeft');
      fireEvent.mouseUp(window, { clientX: 600 });
      expect(onSidePanelWidthChange).toHaveBeenCalledTimes(1);
      expect(onSidePanelWidthChange.mock.calls[0][0]).toBeCloseTo(0.4);
    });

    it.each([
      [0.25, 0.6, 0.4],
      [0.25, 0.1, 0.7],
      [0.4, 0.1, 0.55],
      [0.4, 0.95, 0.2],
    ])(
      'drags with name width %s to boundary %s and commits panel width %s',
      (nameWidth, target, expected) => {
        const onSidePanelWidthChange = vi.fn();
        const { rerender } = render(
          <TimelineHeaderRow
            {...sidePanelProps}
            nameColumnWidth={nameWidth}
            sidePanelWidth={0.3}
            onSidePanelWidthChange={onSidePanelWidthChange}
          />
        );
        const resizer = screen.getAllByTestId('vertical-resizer')[1];
        resizer.getBoundingClientRect = () => ({ left: 120, width: 1000 });
        const dragger = resizer.querySelector('.VerticalResizer--dragger');
        fireEvent.mouseDown(dragger, { clientX: 820, button: 0 });
        fireEvent.mouseMove(window, { clientX: 120 + target * 1000 });
        expect(onSidePanelWidthChange).not.toHaveBeenCalled();
        const boundary = 1 - expected;
        expect(parseFloat(dragger.style.left)).toBeCloseTo(Math.min(0.7, boundary) * 100);
        fireEvent.mouseUp(window, { clientX: 120 + target * 1000 });
        expect(onSidePanelWidthChange).toHaveBeenCalledTimes(1);
        expect(onSidePanelWidthChange.mock.calls[0][0]).toBeCloseTo(expected);
        rerender(
          <TimelineHeaderRow
            {...sidePanelProps}
            nameColumnWidth={nameWidth}
            sidePanelWidth={expected}
            onSidePanelWidthChange={onSidePanelWidthChange}
          />
        );
        expect(parseFloat(dragger.style.left)).toBeCloseTo(boundary * 100);
      }
    );

    it.each([
      [true, 0.3, 0.65],
      [false, 0.75, 0.8],
    ])(
      'keeps name-column dragging active with bars visible=%s',
      (timelineBarsVisible, sidePanelWidth, resizerMax) => {
        const onColummWidthChange = vi.fn();
        render(
          <TimelineHeaderRow
            {...sidePanelProps}
            timelineBarsVisible={timelineBarsVisible}
            sidePanelWidth={sidePanelWidth}
            resizerMax={resizerMax}
            onColummWidthChange={onColummWidthChange}
          />
        );
        const resizer = screen.getAllByTestId('vertical-resizer')[0];
        resizer.getBoundingClientRect = () => ({ left: 120, width: 1000 });
        const dragger = resizer.querySelector('.VerticalResizer--dragger');
        for (const [target, expected] of [
          [0, 0.15],
          [0.4, 0.4],
          [1, resizerMax],
        ]) {
          fireEvent.mouseDown(dragger, { clientX: 370, button: 0 });
          fireEvent.mouseMove(window, { clientX: 120 + target * 1000 });
          fireEvent.mouseUp(window, { clientX: 120 + target * 1000 });
          expect(onColummWidthChange).toHaveBeenLastCalledWith(expected);
        }
      }
    );
  });

  it('renders the TimelineCollapser', () => {
    render(<TimelineHeaderRow {...props} />);
    expect(screen.getByTestId('timeline-collapser')).toBeInTheDocument();
  });

  describe('tree-only mode (timelineBarsVisible=false)', () => {
    // In tree-only mode TraceTimelineViewer passes nameColumnWidth=1 (name fills the main area).
    const barsHiddenProps = { ...props, timelineBarsVisible: false, nameColumnWidth: 1 };

    it('does not render the Ticks', () => {
      render(<TimelineHeaderRow {...barsHiddenProps} />);
      expect(screen.queryByTestId('ticks')).not.toBeInTheDocument();
    });

    it('does not render the TimelineViewingLayer', () => {
      render(<TimelineHeaderRow {...barsHiddenProps} />);
      expect(screen.queryByTestId('timeline-viewing-layer')).not.toBeInTheDocument();
    });

    it('does not render the VerticalResizer when sidePanel is hidden', () => {
      render(<TimelineHeaderRow {...barsHiddenProps} />);
      expect(screen.queryByTestId('vertical-resizer')).not.toBeInTheDocument();
    });

    it('renders the name column at full width', () => {
      const { container } = render(<TimelineHeaderRow {...barsHiddenProps} />);
      const cells = container.querySelectorAll('.TimelineRow--cellMock');
      expect(cells).toHaveLength(1);
      expect(cells[0]).toHaveAttribute('data-width', '1');
    });

    describe('with side panel visible', () => {
      const treeOnlySidePanelProps = {
        ...barsHiddenProps,
        sidePanelVisible: true,
        nameColumnWidth: 0.25,
        sidePanelWidth: 0.75,
        sidePanelTitle: <span>title of the side panel</span>,
        resizerMax: 0.8,
      };

      it('renders only the name-column resizer (the side-panel divider is gated on bars)', () => {
        render(<TimelineHeaderRow {...treeOnlySidePanelProps} />);
        const resizers = screen.getAllByTestId('vertical-resizer');
        expect(resizers).toHaveLength(1);
        expect(resizers[0]).not.toHaveClass('is-flipped');
      });
    });
  });

  describe('custom attribute columns', () => {
    const attributeColumns = [
      { key: 'http.method', width: 0.1 },
      { key: 'customer.id', width: 0.15 },
    ];

    it('renders attribute column cells, adjusts timeline width and viewing-layer boundsInvalidator, and handles remove', () => {
      const onRemoveAttributeColumn = vi.fn();
      const { container } = render(
        <TimelineHeaderRow
          {...props}
          attributeColumns={attributeColumns}
          onRemoveAttributeColumn={onRemoveAttributeColumn}
        />
      );

      const cells = container.querySelectorAll('.TimelineRow--cellMock');
      expect(cells).toHaveLength(4);
      expect(cells[0]).toHaveAttribute('data-width', '0.25');
      expect(cells[1]).toHaveAttribute('data-width', '0.1');
      expect(cells[2]).toHaveAttribute('data-width', '0.15');
      expect(Number(cells[3].getAttribute('data-width'))).toBeCloseTo(0.5);

      expect(screen.getByText('http.method')).toBeInTheDocument();
      expect(screen.getByText('customer.id')).toBeInTheDocument();
      expect(
        Number(screen.getByTestId('timeline-viewing-layer').getAttribute('data-bounds-invalidator'))
      ).toBeCloseTo(0.5);

      fireEvent.click(screen.getByRole('button', { name: 'Remove http.method column' }));
      expect(onRemoveAttributeColumn).toHaveBeenCalledWith('http.method');
    });

    it('resizes an attribute column via its right-edge divider when timeline bars are visible', () => {
      const onAttributeColumnWidthChange = vi.fn();
      render(
        <TimelineHeaderRow
          {...props}
          attributeColumns={attributeColumns}
          onAttributeColumnWidthChange={onAttributeColumnWidthChange}
        />
      );

      // Resizers: [0] = name column (0.25), [1] = http.method (0.35), [2] = customer.id (0.50)
      const resizers = screen.getAllByTestId('vertical-resizer');
      expect(resizers).toHaveLength(3);
      const httpResizer = resizers[1];
      httpResizer.getBoundingClientRect = () => ({ left: 0, width: 1000 });
      const dragger = httpResizer.querySelector('.VerticalResizer--dragger');

      fireEvent.mouseDown(dragger, { clientX: 350, button: 0 });
      fireEvent.mouseMove(window, { clientX: 430 });
      fireEvent.mouseUp(window, { clientX: 430 });

      expect(onAttributeColumnWidthChange).toHaveBeenCalledTimes(1);
      expect(onAttributeColumnWidthChange.mock.calls[0][0]).toBe('http.method');
      expect(onAttributeColumnWidthChange.mock.calls[0][1]).toBeCloseTo(0.18);
    });

    it('resizes an attribute column via its left-edge divider in tree-only mode without side panel', () => {
      const onAttributeColumnWidthChange = vi.fn();
      render(
        <TimelineHeaderRow
          {...props}
          timelineBarsVisible={false}
          nameColumnWidth={0.75}
          attributeColumns={attributeColumns}
          onAttributeColumnWidthChange={onAttributeColumnWidthChange}
        />
      );

      // Name column is 0.75; http.method spans [0.75, 0.85]; customer.id spans [0.85, 1.00]
      const resizers = screen.getAllByTestId('vertical-resizer');
      expect(resizers).toHaveLength(2);
      const customerResizer = resizers[1];
      customerResizer.getBoundingClientRect = () => ({ left: 0, width: 1000 });
      const dragger = customerResizer.querySelector('.VerticalResizer--dragger');

      fireEvent.mouseDown(dragger, { clientX: 850, button: 0 });
      fireEvent.mouseMove(window, { clientX: 800 });
      fireEvent.mouseUp(window, { clientX: 800 });

      expect(onAttributeColumnWidthChange).toHaveBeenCalledTimes(1);
      expect(onAttributeColumnWidthChange.mock.calls[0][0]).toBe('customer.id');
      expect(onAttributeColumnWidthChange.mock.calls[0][1]).toBeCloseTo(0.2);
    });

    it('resizes an attribute column when side panel is visible and timeline bars are hidden', () => {
      const onAttributeColumnWidthChange = vi.fn();
      render(
        <TimelineHeaderRow
          {...props}
          timelineBarsVisible={false}
          sidePanelVisible
          sidePanelWidth={0.65}
          sidePanelTitle={<span>Span Details</span>}
          nameColumnWidth={0.25}
          attributeColumns={[{ key: 'http.method', width: 0.1 }]}
          onAttributeColumnWidthChange={onAttributeColumnWidthChange}
        />
      );

      // Resizers: [0] = name column (0.25), [1] = http.method right edge (0.35)
      const resizers = screen.getAllByTestId('vertical-resizer');
      expect(resizers).toHaveLength(2);
      const httpResizer = resizers[1];
      httpResizer.getBoundingClientRect = () => ({ left: 0, width: 1000 });
      const dragger = httpResizer.querySelector('.VerticalResizer--dragger');

      fireEvent.mouseDown(dragger, { clientX: 350, button: 0 });
      fireEvent.mouseMove(window, { clientX: 400 });
      fireEvent.mouseUp(window, { clientX: 400 });

      expect(onAttributeColumnWidthChange).toHaveBeenCalledTimes(1);
      expect(onAttributeColumnWidthChange.mock.calls[0][0]).toBe('http.method');
      expect(onAttributeColumnWidthChange.mock.calls[0][1]).toBeCloseTo(0.15);
    });
  });

  describe('with collapsed gaps', () => {
    // Spans cover 0-20µs and 1000-1010µs of a 1010µs trace; the gap between them is collapsed.
    const scale = createTimelineScaleForTrace({
      spans: [
        { startTime: 0, endTime: 20 },
        { startTime: 1000, endTime: 1010 },
      ],
      startTime: 0,
      endTime: 1010,
    });

    it('labels the page tear with the skipped duration', () => {
      render(
        <TimelineHeaderRow
          {...props}
          duration={1010}
          viewRangeTime={{ current: [0, 1] }}
          timelineScale={scale}
        />
      );
      expect(screen.getByTestId('collapsed-gap')).toHaveTextContent('980μs skipped');
    });

    it('says how many gaps are too narrow for a marker, so the collapsed timeline never looks linear', () => {
      // 300 one-microsecond spans a second apart: at full view each of the 299 gaps is drawn
      // narrower than a marker, so none gets one.
      const spans = Array.from({ length: 300 }, (_, i) => ({ startTime: i * 1e6, endTime: i * 1e6 + 1 }));
      const duration = 299 * 1e6 + 1;
      const manyGaps = createTimelineScaleForTrace({ spans, startTime: 0, endTime: duration });
      const { rerender } = render(
        <TimelineHeaderRow
          {...props}
          duration={duration}
          viewRangeTime={{ current: [0, 1] }}
          timelineScale={manyGaps}
        />
      );
      expect(screen.queryByTestId('collapsed-gap')).not.toBeInTheDocument();
      expect(screen.getByRole('note')).toHaveTextContent(
        '+299 gaps too narrow to draw, 4m 59s skipped; zoom in to see them'
      );

      // Zoomed in to a few of them, they are wide enough for markers and the note goes away.
      const viewEnd = manyGaps.fromDisplay(0.01);
      rerender(
        <TimelineHeaderRow
          {...props}
          duration={duration}
          viewRangeTime={{ current: [0, viewEnd] }}
          timelineScale={manyGaps}
        />
      );
      expect(screen.getAllByTestId('collapsed-gap').length).toBeGreaterThan(0);
      expect(screen.queryByRole('note')).not.toBeInTheDocument();
    });

    it('draws the page tear under the cursor guide and the drag selection', () => {
      render(
        <TimelineHeaderRow
          {...props}
          duration={1010}
          viewRangeTime={{ current: [0, 1] }}
          timelineScale={scale}
        />
      );
      const tear = screen.getByTestId('collapsed-gap');
      const viewingLayer = screen.getByTestId('timeline-viewing-layer');
      // Later siblings paint on top, so the viewing layer must come after the tear.
      expect(tear.compareDocumentPosition(viewingLayer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('draws no page tear without a scale', () => {
      render(<TimelineHeaderRow {...props} />);
      expect(screen.queryByTestId('collapsed-gap')).not.toBeInTheDocument();
    });

    it('passes the collapsed tick labels to the Ticks', () => {
      render(
        <TimelineHeaderRow
          {...props}
          duration={1010}
          viewRangeTime={{ current: [0, 1] }}
          timelineScale={scale}
        />
      );
      expect(screen.getByTestId('ticks')).toHaveAttribute(
        'data-tick-labels',
        JSON.stringify(getCollapsedTickLabels(scale, 0, 1, 1010, props.numTicks))
      );
    });

    it('passes no tick labels without a scale', () => {
      render(<TimelineHeaderRow {...props} />);
      expect(screen.getByTestId('ticks')).not.toHaveAttribute('data-tick-labels');
    });
  });
});
