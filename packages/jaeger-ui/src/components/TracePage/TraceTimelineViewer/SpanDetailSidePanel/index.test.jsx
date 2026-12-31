// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';

import SpanDetailSidePanel from './index';
import SpanDetail from '../SpanDetail';
import DetailState from '../SpanDetail/DetailState';
import * as track from '../store.track';
import { specToTrace } from '../../../../model/test/materializer-otlp';

const traceSpec = {
  traceID: 'abcdef0123456789abcdef0123456789',
  serviceName: 'service-one',
  spans: [
    { spanID: '1111111111111111', name: 'op-root', startTime: 100, duration: 50 },
    {
      spanID: '2222222222222222',
      name: 'op-child-a',
      parentSpanID: '1111111111111111',
      startTime: 110,
      duration: 20,
    },
    {
      spanID: '3333333333333333',
      name: 'op-child-b',
      parentSpanID: '1111111111111111',
      startTime: 120,
      duration: 30,
    },
  ],
};

vi.mock('../SpanDetail', () =>
  mockDefault(
    jest.fn(({ span, focusSpan, linksGetter }) => {
      linksGetter([], 0);
      return (
        <div data-testid="span-detail-mock" data-span-id={span.spanID}>
          <button
            data-testid="focus-span-button"
            type="button"
            onClick={() => focusSpan(span.parentSpan.spanID)}
          />
        </div>
      );
    })
  )
);

vi.mock('../../../../model/link-patterns', () => mockDefault(jest.fn(() => [])));
vi.mock('../../../../utils/update-ui-find');
vi.mock('../store.track');

const mockZustandState = vi.hoisted(() => ({
  detailStates: new Map(),
  focusedSubtreeSpanID: null,
  setFocusedSubtreeSpanID: vi.fn(),
  detailLogItemToggle: jest.fn(),
  detailProcessToggle: jest.fn(),
  detailTabSelect: jest.fn(),
  detailTagsToggle: jest.fn(),
  detailWarningsToggle: jest.fn(),
  focusUiFindMatches: jest.fn(),
}));

vi.mock('../store', async importOriginal => {
  const actual = await importOriginal();
  return {
    ...actual,
    useTraceTimelineStore: Object.assign(selector => selector(mockZustandState), {
      getState: () => mockZustandState,
    }),
  };
});

describe('<SpanDetailSidePanel>', () => {
  let trace;
  let baseProps;

  beforeEach(() => {
    trace = specToTrace(traceSpec);
    baseProps = {
      trace,
      span: trace.spans[0],
      currentViewRangeTime: [0, 1],
      useOtelTerms: false,
    };
    // reset Zustand mock state
    mockZustandState.detailStates = new Map();
    mockZustandState.focusedSubtreeSpanID = null;
    vi.clearAllMocks();
    Object.values(mockZustandState).forEach(v => typeof v === 'function' && v.mockReset?.());
  });

  it('renders without crashing', () => {
    render(<SpanDetailSidePanel {...baseProps} />, { wrapper: MemoryRouter });
    expect(screen.getByTestId('span-detail-mock')).toBeInTheDocument();
  });

  it('shows the span it is given, with the detail state that the store holds for that span', () => {
    const secondSpan = trace.spans[1];
    const detailState = new DetailState();
    mockZustandState.detailStates = new Map([[secondSpan.spanID, detailState]]);
    render(<SpanDetailSidePanel {...baseProps} span={secondSpan} />, { wrapper: MemoryRouter });
    expect(screen.getByTestId('span-detail-mock').dataset.spanId).toBe(secondSpan.spanID);
    expect(SpanDetail.mock.lastCall[0].detailState).toBe(detailState);
  });

  it('clears subtree focus before navigating to an ancestor', () => {
    const [root, child] = trace.spans;
    mockZustandState.focusedSubtreeSpanID = child.spanID;
    render(<SpanDetailSidePanel {...baseProps} span={child} />, { wrapper: MemoryRouter });
    fireEvent.click(screen.getByTestId('focus-span-button'));
    expect(mockZustandState.setFocusedSubtreeSpanID).toHaveBeenCalledWith(null);
    expect(mockZustandState.focusUiFindMatches).toHaveBeenCalledWith(trace, root.spanID, false);
    expect(mockZustandState.setFocusedSubtreeSpanID.mock.invocationCallOrder[0]).toBeLessThan(
      mockZustandState.focusUiFindMatches.mock.invocationCallOrder[0]
    );
  });

  it('tracks each section toggle before updating the store', () => {
    render(<SpanDetailSidePanel {...baseProps} />, { wrapper: MemoryRouter });
    const props = SpanDetail.mock.lastCall[0];
    const { spanID } = trace.spans[0];
    const logItem = { name: 'log' };
    const cases = [
      [props.attributesToggle, track.trackDetailTagsToggle, mockZustandState.detailTagsToggle],
      [props.resourceToggle, track.trackDetailProcessToggle, mockZustandState.detailProcessToggle],
    ];
    cases.forEach(([toggle, tracker, storeAction]) => {
      toggle(spanID);
      expect(tracker).toHaveBeenCalledWith(spanID);
      expect(storeAction).toHaveBeenCalledWith(spanID);
      expect(tracker.mock.invocationCallOrder[0]).toBeLessThan(storeAction.mock.invocationCallOrder[0]);
    });

    props.eventItemToggle(spanID, logItem);
    expect(track.trackDetailLogItemToggle).toHaveBeenCalledWith(spanID, logItem);
    expect(mockZustandState.detailLogItemToggle).toHaveBeenCalledWith(spanID, logItem);
    expect(track.trackDetailLogItemToggle.mock.invocationCallOrder[0]).toBeLessThan(
      mockZustandState.detailLogItemToggle.mock.invocationCallOrder[0]
    );
  });

  it('gives SpanDetail the store action that records the chosen tab', () => {
    render(<SpanDetailSidePanel {...baseProps} />, { wrapper: MemoryRouter });
    SpanDetail.mock.lastCall[0].tabSelect(trace.spans[0].spanID, 'links');
    expect(mockZustandState.detailTabSelect).toHaveBeenCalledWith(trace.spans[0].spanID, 'links');
  });

  it('passes eventsInitialVisibleCount={10} to SpanDetail', () => {
    render(<SpanDetailSidePanel {...baseProps} />, { wrapper: MemoryRouter });
    const props = SpanDetail.mock.lastCall[0];
    expect(props.eventsInitialVisibleCount).toBe(10);
  });

  it('passes a side-panel default detailState with attributes and resource expanded when no span is selected', () => {
    render(<SpanDetailSidePanel {...baseProps} />, { wrapper: MemoryRouter });
    const { detailState } = SpanDetail.mock.lastCall[0];
    expect(detailState.isAttributesOpen).toBe(true);
    expect(detailState.isResourceOpen).toBe(true);
  });
});
