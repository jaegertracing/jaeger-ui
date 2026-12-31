// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import SpanGraph from './index';
import CanvasSpanGraph from './CanvasSpanGraph';
import TickLabels from './TickLabels';
import ViewingLayer from './ViewingLayer';
import { specToTrace } from '../../../../model/test/materializer-otlp';
import * as canvasSpanGraphModule from './CanvasSpanGraph';

const mockUseSpanColorGroup = vi.hoisted(() => vi.fn());
vi.mock('../../../../hooks/useSpanColorGroup', () => ({ useSpanColorGroup: mockUseSpanColorGroup }));
const byServiceName = span => span.resource.serviceName;
const bySpanID = span => `group-${span.spanID}`;

vi.mock('./CanvasSpanGraph', () => mockDefault(jest.fn(() => <div data-testid="CanvasSpanGraph" />)));
vi.mock('./TickLabels', () => mockDefault(jest.fn(() => <div data-testid="TickLabels" />)));
vi.mock('./ViewingLayer', () => mockDefault(jest.fn(() => <div data-testid="ViewingLayer" />)));

describe('<SpanGraph>', () => {
  const trace = specToTrace({
    traceID: '00000000000000000000000000000001',
    serviceName: 'service-one',
    spans: [
      { spanID: '0000000000000001', name: 'op-A', startTime: 100, duration: 50 },
      {
        spanID: '0000000000000002',
        name: 'op-B',
        parentSpanID: '0000000000000001',
        startTime: 110,
        duration: 20,
      },
      {
        spanID: '0000000000000003',
        name: 'op-C',
        parentSpanID: '0000000000000001',
        serviceName: 'service-two',
        startTime: 120,
        duration: 30,
      },
    ],
  });
  const defaultProps = {
    trace,
    updateViewRangeTime: jest.fn(),
    updateNextViewRangeTime: jest.fn(),
    viewRange: {
      time: { current: [0, 1] },
    },
  };

  beforeEach(() => {
    mockUseSpanColorGroup.mockReturnValue(byServiceName);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('renders a <CanvasSpanGraph />', () => {
    render(<SpanGraph {...defaultProps} />);
    expect(screen.getByTestId('CanvasSpanGraph')).toBeInTheDocument();
  });

  it('renders a <TickLabels />', () => {
    render(<SpanGraph {...defaultProps} />);
    expect(screen.getByTestId('TickLabels')).toBeInTheDocument();
  });

  it('renders a <ViewingLayer />', () => {
    render(<SpanGraph {...defaultProps} />);
    expect(screen.getByTestId('ViewingLayer')).toBeInTheDocument();
  });

  it('returns a <div> if a trace is not provided', () => {
    const { container } = render(<SpanGraph {...defaultProps} trace={null} />);
    expect(container.querySelector('div')).toBeTruthy();
  });

  it('passes the same numTicks to TickLabels and ViewingLayer', () => {
    render(<SpanGraph {...defaultProps} />);
    const expectedTicks = 4;

    const [tickLabelsProps] = TickLabels.mock.calls[0];
    const [viewingLayerProps] = ViewingLayer.mock.calls[0];
    expect(tickLabelsProps).toEqual(expect.objectContaining({ numTicks: expectedTicks }));
    expect(viewingLayerProps).toEqual(expect.objectContaining({ numTicks: expectedTicks }));
  });

  it('passes correct items to CanvasSpanGraph', () => {
    render(<SpanGraph {...defaultProps} />);
    const expectedItems = trace.spans.map(span => ({
      valueOffset: span.relativeStartTime,
      valueWidth: span.duration,
      colorKey: span.resource.serviceName,
    }));

    const [canvasProps] = CanvasSpanGraph.mock.calls[0];
    expect(canvasProps).toEqual(
      expect.objectContaining({
        valueWidth: trace.duration,
        items: expectedItems,
      })
    );
  });

  it('colors the items by the key that the configured color group gives each span', () => {
    mockUseSpanColorGroup.mockReturnValue(bySpanID);
    render(<SpanGraph {...defaultProps} />);

    const [canvasProps] = CanvasSpanGraph.mock.calls[0];
    expect(canvasProps.items.map(item => item.colorKey)).toEqual(trace.spans.map(bySpanID));
  });

  it('uses memoization and does not regenerate items if props unchanged', () => {
    const { rerender } = render(<SpanGraph {...defaultProps} />);

    const firstCall = canvasSpanGraphModule.default.mock.calls[0];
    expect(firstCall).toBeDefined();
    const firstItems = firstCall[0].items;

    rerender(<SpanGraph {...defaultProps} />);

    const secondCall =
      canvasSpanGraphModule.default.mock.calls[canvasSpanGraphModule.default.mock.calls.length - 1];
    expect(secondCall).toBeDefined();
    const secondItems = secondCall[0].items;

    expect(secondItems).toBe(firstItems);
  });
});
