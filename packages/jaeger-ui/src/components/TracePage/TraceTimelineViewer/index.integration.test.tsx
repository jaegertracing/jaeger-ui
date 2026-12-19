// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

/**
 * Integration test of the timeline's search with the rows of VirtualizedTraceView. The badge of a
 * collapsed row relies on the search leaving the filtered-out spans out of its matches, and the
 * two sit in different components.
 */

import React from 'react';
import { act, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { TraceTimelineViewerImpl } from './index';
import type ListView from './ListView';
import { useDisplayedLayoutStore, useTraceTimelineStore } from './store';
import { specToTrace } from '../../../model/test/materializer-otlp';
import { evaluateSpanFilter, ISpanFilter } from '../spanFilter';
import { scrollTo } from '../scroll-page';

type TMockListViewProps = Pick<
  React.ComponentProps<typeof ListView>,
  'dataLength' | 'getKeyFromIndex' | 'itemRenderer'
>;

vi.mock('./store.track');
vi.mock('../scroll-page');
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

  function renderTimeline(
    uiFind: string,
    filteredOutSpanIDs: ReadonlySet<string>,
    onSearchResults = vi.fn()
  ) {
    return render(
      <MemoryRouter>
        <TraceTimelineViewerImpl
          trace={trace}
          filterTrace={trace}
          uiFind={uiFind}
          filteredOutSpanIDs={filteredOutSpanIDs}
          onSearchResults={onSearchResults}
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
  }

  afterEach(() => {
    vi.unstubAllGlobals();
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

    const { container } = renderTimeline('lookup query', filteredOutSpanIDs);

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

  it('reports focused matches and preserves the full set for filter guards', () => {
    const [root, mid, leaf] = trace.spans;
    const { setTrace, setFocusedSubtreeSpanID } = useTraceTimelineStore.getState();
    setTrace(trace);
    setFocusedSubtreeSpanID(mid.spanID);
    const reportSearch = vi.fn();
    const { container } = renderTimeline('request lookup query', new Set(), reportSearch);

    expect(container.querySelectorAll('.span-row')).toHaveLength(2);
    expect(container.querySelectorAll('.span-row.is-search-match')).toHaveLength(2);
    expect(reportSearch).toHaveBeenLastCalledWith(
      new Set([mid.spanID, leaf.spanID]),
      0,
      new Set([root.spanID, mid.spanID, leaf.spanID])
    );
  });

  it('scrolls the focused root back into view when focus starts below the viewport top', () => {
    const [, mid] = trace.spans;
    const { setTrace, setFocusedSubtreeSpanID } = useTraceTimelineStore.getState();
    setTrace(trace);
    vi.stubGlobal('scrollY', 500);
    renderTimeline('', new Set());

    act(() => setFocusedSubtreeSpanID(mid.spanID));

    expect(scrollTo).toHaveBeenCalledWith(0);
  });

  it('indents a pruned row under the focused root without drawing its ancestors', () => {
    const [root, mid] = trace.spans;
    const filter: ISpanFilter = {
      clauses: [{ verb: 'hide', criterion: { shape: 'text', text: 'query' } }],
      treeMode: 'remove',
    };
    const { setTrace, setSpanFilter, setFocusedSubtreeSpanID } = useTraceTimelineStore.getState();
    setTrace(trace);
    setSpanFilter(filter);
    setFocusedSubtreeSpanID(mid.spanID);
    renderTimeline('', evaluateSpanFilter(trace.spans, filter).filteredOutSpanIDs);

    const label = screen.getByText('1 span pruned');
    const row = within(label.closest('.PrunedSpanRow') as HTMLElement);
    expect(row.getByTestId(`indent-guide-${mid.spanID}`)).toHaveClass('is-last');
    expect(row.queryByTestId(`indent-guide-${root.spanID}`)).not.toBeInTheDocument();
  });

  it('keeps the focused search results stable when collapsing a descendant subtree', () => {
    const [root, mid] = trace.spans;
    const { setTrace, setFocusedSubtreeSpanID, toggleSubtreeCollapse } = useTraceTimelineStore.getState();
    setTrace(trace);
    setFocusedSubtreeSpanID(root.spanID);
    const reportSearch = vi.fn();
    const { container } = renderTimeline('query', new Set(), reportSearch);
    expect(container.querySelectorAll('.span-row')).toHaveLength(3);
    reportSearch.mockClear();

    act(() => toggleSubtreeCollapse(mid));

    expect(container.querySelectorAll('.span-row')).toHaveLength(2);
    act(() => useDisplayedLayoutStore.setState({ spanNameColumnWidth: 0.4 }));
    expect(reportSearch).not.toHaveBeenCalled();
  });
});
