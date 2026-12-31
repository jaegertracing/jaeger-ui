// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

/**
 * Integration test of the timeline's search with the rows of VirtualizedTraceView. The badge of a
 * collapsed row relies on the search leaving the filtered-out spans out of its matches, and the
 * two sit in different components.
 */

import React from 'react';
import { act, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { TraceTimelineViewerImpl } from './index';
import type ListView from './ListView';
import { useDisplayedLayoutStore, useTraceTimelineStore } from './store';
import { specToTrace } from '../../../model/test/materializer-otlp';
import { evaluateSpanFilter, ISpanFilter } from '../spanFilter';

type TMockListViewProps = Pick<
  React.ComponentProps<typeof ListView>,
  'dataLength' | 'getKeyFromIndex' | 'itemRenderer'
>;

vi.mock('./store.track');
vi.mock('./TimelineHeaderRow', () => mockDefault(() => null));
// Draws every row, so that the test reads the rows from the DOM.
vi.mock('./ListView', async () => {
  const ReactModule = await import('react');
  const MockListView = ReactModule.forwardRef<object, TMockListViewProps>(function MockListView(props, ref) {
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

  it('highlights spans by tag and marks the current match from the timeline store', () => {
    useDisplayedLayoutStore.setState({ detailPanelMode: 'inline' });
    const tagTrace = specToTrace({
      traceID: 'fedcba9876543210fedcba9876543210',
      serviceName: 'frontend',
      spans: [
        {
          spanID: 'root',
          name: 'request',
          startTime: 1000,
          duration: 500,
          attributes: [{ key: 'component', value: 'jdbc' }],
        },
        {
          spanID: 'mid',
          name: 'lookup',
          parentSpanID: 'root',
          startTime: 1010,
          duration: 100,
          attributes: [{ key: 'component', value: 'net/http' }],
        },
        {
          spanID: 'leaf',
          name: 'query',
          parentSpanID: 'mid',
          startTime: 1020,
          duration: 50,
          attributes: [{ key: 'component', value: 'jdbc' }],
        },
      ],
    });
    const [, , leafSpan] = tagTrace.spans;
    useTraceTimelineStore.setState({ traceID: tagTrace.traceID, traceSpans: tagTrace.spans });
    const { container } = render(
      <MemoryRouter>
        <TraceTimelineViewerImpl
          trace={tagTrace}
          filterTrace={tagTrace}
          uiFind="component=jdbc"
          filteredOutSpanIDs={new Set()}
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

    const matchedRows = () => container.querySelectorAll('.span-row.is-search-match');
    expect(matchedRows()).toHaveLength(2);
    expect(container.querySelectorAll('.span-row.is-active-search-match')).toHaveLength(0);

    act(() => useTraceTimelineStore.getState().setActiveSearchMatchID(leafSpan.spanID));
    const activeRows = container.querySelectorAll('.span-row.is-active-search-match');
    expect(activeRows).toHaveLength(1);
    expect(activeRows[0].textContent).toContain('query');
    expect(activeRows[0]).toHaveClass('is-search-match');
    expect(screen.getByRole('img', { name: 'Current search match' })).toBeInTheDocument();

    act(() => useTraceTimelineStore.getState().setActiveSearchMatchID(tagTrace.spans[1].spanID));
    expect(container.querySelectorAll('.span-row.is-active-search-match')).toHaveLength(0);
    expect(screen.queryByRole('img', { name: 'Current search match' })).not.toBeInTheDocument();
  });
});
