// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

/**
 * Integration tests of the timeline with the rows of VirtualizedTraceView. The badge of a collapsed
 * row relies on the search leaving the filtered-out spans out of its matches, and the cursor relies
 * on the markup of the rows. In both cases the two sides sit in different components.
 */

import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createTimelineScale, type ITimelineScale } from './collapsedGaps';
import { TraceTimelineViewerImpl } from './index';
import type ListView from './ListView';
import { useDisplayedLayoutStore, useTraceTimelineStore } from './store';
import { specToTrace } from '../../../model/test/materializer-otlp';
import { evaluateSpanFilter, ISpanFilter } from '../spanFilter';
import { IViewRangeTime, ViewRangeTimeUpdate } from '../types';

type TMockListViewProps = Pick<
  React.ComponentProps<typeof ListView>,
  'dataLength' | 'getKeyFromIndex' | 'itemRenderer'
>;

const onListRender = vi.hoisted(() => vi.fn());

vi.mock('./store.track');
// Draws every row, so that the test reads the rows from the DOM.
vi.mock('./ListView', async () => {
  const ReactModule = await import('react');
  const MockListView = ReactModule.forwardRef<object, TMockListViewProps>(function MockListView(props, ref) {
    onListRender();
    ReactModule.useImperativeHandle(ref, () => ({}));
    return ReactModule.createElement(
      'div',
      null,
      Array.from({ length: props.dataLength }, (_, index) =>
        props.itemRenderer(props.getKeyFromIndex(index), {}, index, {})
      )
    );
  });
  return { default: MockListView, __esModule: true };
});

describe('<TraceTimelineViewer> search matches without a row', () => {
  const trace = specToTrace({
    traceID: '0123456789abcdef0123456789abcdef',
    serviceName: 'frontend',
    spans: [
      { spanID: 'root', name: 'request', startTime: 1000, duration: 500 },
      { spanID: 'mid', name: 'lookup', parentSpanID: 'root', startTime: 1010, duration: 100 },
      { spanID: 'leaf', name: 'query', parentSpanID: 'mid', startTime: 1020, duration: 50 },
    ],
  });
  const hideLookup: ISpanFilter = {
    clauses: [{ verb: 'hide', criterion: { shape: 'text', text: 'lookup' } }],
    treeMode: 'lift',
  };

  afterEach(() => {
    useTraceTimelineStore.setState(useTraceTimelineStore.getInitialState(), true);
    useDisplayedLayoutStore.setState(useDisplayedLayoutStore.getInitialState(), true);
  });

  it('leaves a match that the span filter removes in lift mode out of every badge', () => {
    useDisplayedLayoutStore.setState({ detailPanelMode: 'inline' });
    // The store already holds the trace, so that mounting does not reset the collapse state.
    useTraceTimelineStore.setState({
      traceID: trace.traceID,
      traceSpans: trace.spans,
      spanFilter: hideLookup,
    });
    const { filteredOutSpanIDs } = evaluateSpanFilter(trace.spans, hideLookup);
    expect([...filteredOutSpanIDs]).toEqual([trace.spans[1].spanID]);

    const { container } = render(
      <MemoryRouter>
        <TraceTimelineViewerImpl
          trace={trace}
          filterTrace={trace}
          uiFind="lookup query"
          filteredOutSpanIDs={filteredOutSpanIDs}
          onSearchResults={vi.fn()}
          registerAccessors={vi.fn()}
          scrollToFirstVisibleSpan={vi.fn()}
          criticalPath={[]}
          pageHeaderHeight={0}
          updateNextViewRangeTime={vi.fn()}
          updateViewRangeTime={vi.fn()}
          viewRange={{ time: { current: [0, 1] } }}
          useOtelTerms={false}
        />
      </MemoryRouter>
    );

    // The rows are the root and the lifted leaf, which is the one match left and has the one badge.
    expect(container.querySelectorAll('.span-row')).toHaveLength(2);
    expect(container.querySelectorAll('.span-row.is-search-match')).toHaveLength(1);
    expect(screen.getAllByRole('img', { name: /search/ })).toHaveLength(1);
    expect(screen.getByRole('img', { name: 'Matches the search' }).textContent).toBe('');

    // Collapsing the root leaves the leaf without a row, and the badge of the root counts that match.
    act(() => useTraceTimelineStore.getState().childrenToggle(trace.spans[0].spanID));
    expect(container.querySelectorAll('.span-row')).toHaveLength(1);
    expect(screen.getAllByRole('img', { name: /search/ })).toHaveLength(1);
    expect(
      screen.getByRole('img', { name: '1 search match hidden in this collapsed span' }).textContent
    ).toBe('1');
  });
});

describe('<TraceTimelineViewer> cursor over the span rows', () => {
  const trace = specToTrace({
    traceID: '0123456789abcdef0123456789abcdef',
    serviceName: 'frontend',
    spans: [
      { spanID: 'root', name: 'request', startTime: 1000, duration: 500 },
      { spanID: 'child', name: 'lookup', parentSpanID: 'root', startTime: 1010, duration: 100 },
    ],
  });
  const props = {
    trace,
    filterTrace: trace,
    uiFind: null,
    filteredOutSpanIDs: new Set<string>(),
    onSearchResults: vi.fn(),
    registerAccessors: vi.fn(),
    scrollToFirstVisibleSpan: vi.fn(),
    criticalPath: [],
    pageHeaderHeight: 0,
    updateViewRangeTime: vi.fn(),
    useOtelTerms: false,
  };

  // Holds the view range the way TracePage does, so that a new cursor re-renders the timeline.
  function renderTimeline(current: [number, number] = [0, 1], timelineScale: ITimelineScale | null = null) {
    const onUpdate = vi.fn();
    function Page() {
      const [time, setTime] = React.useState<IViewRangeTime>({ current });
      const updateNextViewRangeTime = React.useCallback((update: ViewRangeTimeUpdate) => {
        onUpdate(update);
        setTime(prev => ({ ...prev, ...update }));
      }, []);
      return (
        <TraceTimelineViewerImpl
          {...props}
          viewRange={{ time }}
          timelineScale={timelineScale}
          updateNextViewRangeTime={updateNextViewRangeTime}
        />
      );
    }
    // Without a matching route, useParams returns a new object on every render, which the list would
    // re-render for. The app always has a match.
    const { container } = render(
      <MemoryRouter>
        <Routes>
          <Route path="*" element={<Page />} />
        </Routes>
      </MemoryRouter>
    );
    const row = container.querySelectorAll('.span-row')[1];
    const timelineCell = row.querySelector('.span-view')!;
    vi.spyOn(timelineCell, 'getBoundingClientRect').mockReturnValue({ left: 200, width: 400 } as DOMRect);
    return { container, onUpdate, nameCell: row.querySelector('.span-name-column')!, timelineCell };
  }

  afterEach(() => {
    useTraceTimelineStore.setState(useTraceTimelineStore.getInitialState(), true);
    useDisplayedLayoutStore.setState(useDisplayedLayoutStore.getInitialState(), true);
  });

  it('sets the cursor to the time under the mouse in a zoomed view', () => {
    const { onUpdate, timelineCell } = renderTimeline([0.25, 0.75]);
    // A quarter of the column, over the bar that the cell contains.
    fireEvent.mouseMove(timelineCell.lastElementChild!, { clientX: 300 });
    expect(onUpdate.mock.calls).toEqual([[{ cursor: 0.375 }]]);
  });

  it('draws the line under the mouse when gaps are collapsed', () => {
    const scale = createTimelineScale(0, 1000, [{ start: 100, end: 900 }]);
    const { container, timelineCell } = renderTimeline([0, 1], scale);
    fireEvent.mouseMove(timelineCell, { clientX: 500 });
    const line = container.querySelector<HTMLElement>('.TimelineViewingLayer--cursorGuide')!;
    expect(parseFloat(line.style.left)).toBeCloseTo(75);
  });

  it('draws the line under the mouse in the header after the column has changed', () => {
    const { container } = renderTimeline();
    const header = container.querySelector('.TimelineViewingLayer')!;
    const measure = vi.spyOn(header, 'getBoundingClientRect');
    measure.mockReturnValue({ left: 200, width: 400 } as DOMRect);
    fireEvent.mouseMove(header, { clientX: 300 });
    fireEvent.mouseLeave(header);
    // For example, the side panel has opened.
    measure.mockReturnValue({ left: 200, width: 200 } as DOMRect);
    fireEvent.mouseMove(header, { clientX: 300 });
    const line = container.querySelector<HTMLElement>('.TimelineViewingLayer--cursorGuide')!;
    expect(parseFloat(line.style.left)).toBeCloseTo(50);
  });

  it('clears the cursor over the name column, and only when it is set', () => {
    const { onUpdate, nameCell, timelineCell } = renderTimeline();
    fireEvent.mouseMove(nameCell, { clientX: 50 });
    expect(onUpdate).not.toHaveBeenCalled();

    fireEvent.mouseMove(timelineCell, { clientX: 300 });
    fireEvent.mouseMove(nameCell, { clientX: 50 });
    fireEvent.mouseMove(nameCell, { clientX: 60 });
    expect(onUpdate.mock.calls).toEqual([[{ cursor: 0.25 }], [{ cursor: undefined }]]);
  });

  it('clears the cursor when the mouse leaves the rows', () => {
    const { onUpdate, timelineCell } = renderTimeline();
    fireEvent.mouseMove(timelineCell, { clientX: 300 });
    fireEvent.mouseLeave(timelineCell);
    expect(onUpdate.mock.calls).toEqual([[{ cursor: 0.25 }], [{ cursor: undefined }]]);
  });

  it('clears the cursor when the mouse leaves before the cursor is rendered', () => {
    const { onUpdate, timelineCell } = renderTimeline();
    act(() => {
      fireEvent.mouseMove(timelineCell, { clientX: 300 });
      fireEvent.mouseLeave(timelineCell);
    });
    expect(onUpdate.mock.calls).toEqual([[{ cursor: 0.25 }], [{ cursor: undefined }]]);
  });

  it('does not re-render the span list when the cursor moves', () => {
    const { onUpdate, timelineCell } = renderTimeline();
    onListRender.mockClear();
    fireEvent.mouseMove(timelineCell, { clientX: 300 });
    fireEvent.mouseMove(timelineCell, { clientX: 400 });
    expect(onUpdate).toHaveBeenCalledTimes(2);
    expect(onListRender).not.toHaveBeenCalled();
  });
});
