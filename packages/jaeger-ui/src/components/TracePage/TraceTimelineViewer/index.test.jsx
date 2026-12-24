// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

import TraceTimelineViewer, { TraceTimelineViewerImpl } from './index';
import * as track from './store.track';
import * as KeyboardShortcuts from '../keyboard-shortcuts';
import { specToTrace } from '../../../model/test/materializer-otlp';
import { EMPTY_SPAN_FILTER, withHiddenServices } from '../spanFilter';
import filterSpans from '../../../utils/filter-spans';

// Five spans across three services: the root's service owns no other span, so hiding it lifts
// every remaining span one level.
const traceSpec = {
  traceID: 'abcdef0123456789abcdef0123456789',
  serviceName: 'svc-frontend',
  spans: [
    { spanID: '1111111111111111', name: 'op-root', startTime: 100, duration: 100 },
    {
      spanID: '2222222222222222',
      name: 'op-child-a',
      parentSpanID: '1111111111111111',
      serviceName: 'svc-backend',
      startTime: 110,
      duration: 40,
    },
    {
      spanID: '3333333333333333',
      name: 'op-grandchild',
      parentSpanID: '2222222222222222',
      serviceName: 'svc-db',
      startTime: 120,
      duration: 20,
    },
    {
      spanID: '4444444444444444',
      name: 'op-child-b',
      parentSpanID: '1111111111111111',
      serviceName: 'svc-backend',
      startTime: 160,
      duration: 20,
    },
    {
      spanID: '5555555555555555',
      name: 'op-child-c',
      parentSpanID: '1111111111111111',
      serviceName: 'svc-db',
      startTime: 185,
      duration: 10,
    },
  ],
};

const { mockDisplayedLayoutStore, mockTraceTimelineStore, mockUseTraceTimelineStore } = vi.hoisted(() => {
  const mockTraceTimelineStore = {
    detailStates: new Map(),
    spanFilter: { clauses: [], treeMode: 'remove' },
    setSpanFilter: vi.fn(),
    collapseAll: vi.fn(),
    collapseOne: vi.fn(),
    expandAll: vi.fn(),
    expandOne: vi.fn(),
  };
  const mockUseTraceTimelineStore = Object.assign(
    vi.fn(selector => selector(mockTraceTimelineStore)),
    {
      getState: () => mockTraceTimelineStore,
      setState: vi.fn(partial => Object.assign(mockTraceTimelineStore, partial)),
    }
  );
  return {
    mockDisplayedLayoutStore: {
      spanNameColumnWidth: 0.25,
      sidePanelWidth: 0.375,
      detailPanelMode: 'inline',
      timelineBarsVisible: true,
      attributeColumns: [],
      attributeColumnWidths: {},
      setSpanNameColumnWidth: vi.fn(),
      setSidePanelWidth: vi.fn(),
      setTimelineBarsVisible: vi.fn(),
      setAttributeColumns: vi.fn(),
      setAttributeColumnWidth: vi.fn(),
    },
    mockTraceTimelineStore,
    mockUseTraceTimelineStore,
  };
});

vi.mock('./store.track');

vi.mock('./store', async importOriginal => {
  const actual = await importOriginal();
  return {
    ...actual,
    useDisplayedLayoutStore: vi.fn(selector => selector(mockDisplayedLayoutStore)),
    useTraceTimelineStore: mockUseTraceTimelineStore,
    getSelectedSpanID: detailStatesArg =>
      detailStatesArg.size > 0 ? detailStatesArg.keys().next().value : null,
  };
});

const mockUseAttributeColumnsEnabled = vi.hoisted(() => vi.fn(() => true));
vi.mock('./attributeColumns', () => ({
  useAttributeColumnsEnabled: mockUseAttributeColumnsEnabled,
}));

const mockUseSpanPillsEnabled = vi.hoisted(() => vi.fn(() => true));
vi.mock('./spanPills', () => ({
  useSpanPillsEnabled: mockUseSpanPillsEnabled,
}));
vi.mock('./VirtualizedTraceView', () =>
  mockDefault(props => (
    <div
      data-testid="virtualized-trace-view-mock"
      data-list-top-offset-key={props.listTopOffsetKey}
      data-attribute-columns={JSON.stringify(props.attributeColumns)}
      data-search-match-ids={props.searchMatchIDs ? [...props.searchMatchIDs].sort().join(',') : 'none'}
    />
  ))
);
vi.mock('./SpanDetailSidePanel', () =>
  mockDefault(props => <div data-testid="span-detail-side-panel-mock" data-span-id={props.span.spanID} />)
);
const mockFocusSpan = vi.hoisted(() => vi.fn());
const mockUseFocusSpan = vi.hoisted(() => vi.fn(() => mockFocusSpan));
vi.mock('./useFocusSpan', () => mockDefault(mockUseFocusSpan));
vi.mock('./SpanTitle', () =>
  mockDefault(props => (
    <button
      data-testid="span-title-mock"
      data-span-id={props.span.spanID}
      data-filtered-out-span-ids={[...props.filteredOutSpanIDs].join(',')}
      type="button"
      onClick={() => props.focusSpan('ancestor-span-id')}
    />
  ))
);
vi.mock('./TimelineHeaderRow', () =>
  mockDefault(props => (
    <div
      data-testid="timeline-header-row-mock"
      data-name-column-width={props.nameColumnWidth}
      data-side-panel-width={props.sidePanelWidth}
      data-attribute-columns={JSON.stringify(props.attributeColumns)}
    >
      {props.sidePanelTitle}
      {props.spanFilterNode}
      <button
        data-testid="header-column-change"
        type="button"
        onClick={() => props.onColummWidthChange(0.4)}
      />
      <button
        data-testid="header-side-panel-change"
        type="button"
        onClick={() => props.onSidePanelWidthChange(0.3)}
      />
      <button
        data-testid="header-attr-column-width-change"
        type="button"
        onClick={() => props.onAttributeColumnWidthChange('http.method', 0.15)}
      />
      <button
        data-testid="header-attr-column-remove"
        type="button"
        onClick={() => props.onRemoveAttributeColumn('http.method')}
      />
      <button data-testid="collapse-all-button" type="button" onClick={props.onCollapseAll}>
        Collapse All
      </button>
      <button data-testid="expand-all-button" type="button" onClick={props.onExpandAll}>
        Expand All
      </button>
      <button data-testid="collapse-one-button" type="button" onClick={props.onCollapseOne}>
        Collapse One
      </button>
      <button data-testid="expand-one-button" type="button" onClick={props.onExpandOne}>
        Expand One
      </button>
    </div>
  ))
);

describe('<TraceTimelineViewer>', () => {
  const trace = specToTrace(traceSpec);
  const props = {
    trace,
    filteredOutSpanIDs: new Set(),
    onSearchResults: jest.fn(),
    textFilter: null,
    viewRange: {
      time: {
        current: [0, 1],
      },
    },
  };

  beforeEach(() => {
    vi.mocked(track.trackCollapseAll).mockClear();
    vi.mocked(track.trackCollapseOne).mockClear();
    vi.mocked(track.trackExpandAll).mockClear();
    vi.mocked(track.trackExpandOne).mockClear();
    vi.mocked(track.trackColumnWidth).mockClear();
    mockDisplayedLayoutStore.setSpanNameColumnWidth.mockClear();
    mockDisplayedLayoutStore.setSidePanelWidth.mockClear();
    mockDisplayedLayoutStore.setAttributeColumns.mockClear();
    mockDisplayedLayoutStore.setAttributeColumnWidth.mockClear();
    mockTraceTimelineStore.collapseAll.mockClear();
    mockTraceTimelineStore.collapseOne.mockClear();
    mockTraceTimelineStore.expandAll.mockClear();
    mockTraceTimelineStore.expandOne.mockClear();
    mockDisplayedLayoutStore.spanNameColumnWidth = 0.25;
    mockDisplayedLayoutStore.sidePanelWidth = 0.375;
    mockDisplayedLayoutStore.detailPanelMode = 'inline';
    mockDisplayedLayoutStore.timelineBarsVisible = true;
    mockDisplayedLayoutStore.attributeColumns = [];
    mockDisplayedLayoutStore.attributeColumnWidths = {};
    mockTraceTimelineStore.detailStates = new Map();
    mockUseTraceTimelineStore.setState.mockClear();
    mockUseSpanPillsEnabled.mockClear();
    mockUseAttributeColumnsEnabled.mockClear();
    mockUseAttributeColumnsEnabled.mockReturnValue(true);
    jest.spyOn(KeyboardShortcuts, 'merge').mockClear();
  });

  afterEach(() => {
    KeyboardShortcuts.merge.mockRestore();
  });

  it('does not explode', () => {
    render(<TraceTimelineViewerImpl {...props} />);
    expect(screen.getByTestId('virtualized-trace-view-mock')).toBeInTheDocument();
    expect(screen.getByTestId('timeline-header-row-mock')).toBeInTheDocument();
    const initialCount = screen.getAllByTestId('virtualized-trace-view-mock').length;
    render(<TraceTimelineViewer {...props} />);
    expect(screen.getAllByTestId('virtualized-trace-view-mock')).toHaveLength(initialCount + 1);
  });

  it('highlights and reports the search matches the filter leaves visible', () => {
    const [root, filteredOutSpan] = trace.spans;
    const uiFind = `${root.spanID} ${filteredOutSpan.spanID}`;
    const onSearchResults = jest.fn();
    render(
      <TraceTimelineViewerImpl
        {...props}
        uiFind={uiFind}
        filteredOutSpanIDs={new Set([filteredOutSpan.spanID])}
        onSearchResults={onSearchResults}
      />
    );
    const textMatches = filterSpans(uiFind, trace.spans);
    expect(textMatches.has(filteredOutSpan.spanID)).toBe(true);
    const visible = [...textMatches].filter(id => id !== filteredOutSpan.spanID);
    expect(screen.getByTestId('virtualized-trace-view-mock')).toHaveAttribute(
      'data-search-match-ids',
      visible.sort().join(',')
    );
    expect(onSearchResults).toHaveBeenLastCalledWith(new Set(visible), textMatches.size - visible.length);
  });

  it('highlights nothing and reports no matches without search text', () => {
    const onSearchResults = jest.fn();
    render(<TraceTimelineViewerImpl {...props} onSearchResults={onSearchResults} />);
    expect(screen.getByTestId('virtualized-trace-view-mock')).toHaveAttribute(
      'data-search-match-ids',
      'none'
    );
    expect(onSearchResults).toHaveBeenLastCalledWith(null, 0);
  });

  it('derives selectedSpanID from Zustand detailStates', () => {
    const spanID = trace.rootSpans[0].spanID;
    mockDisplayedLayoutStore.detailPanelMode = 'sidepanel';
    mockDisplayedLayoutStore.sidePanelWidth = 0.3;
    mockTraceTimelineStore.detailStates = new Map([[spanID, {}]]);
    render(<TraceTimelineViewerImpl {...props} />);
    // Side panel renders because detailPanelMode is 'sidepanel'.
    expect(screen.getByTestId('span-detail-side-panel-mock').dataset.spanId).toBe(spanID);
    expect(screen.getByTestId('span-title-mock').dataset.spanId).toBe(spanID);
  });

  it('realigns the side panel when the page header changes height', () => {
    mockDisplayedLayoutStore.detailPanelMode = 'sidepanel';

    // Stands in for the padding TracePage puts above this view: the layout container sits at the
    // page header's height, which grows by the minimap when the timeline becomes the active view.
    let layoutTop = 80;
    const rectSpy = jest
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(() => ({ top: layoutTop, bottom: 0, left: 0, right: 0, height: 0, width: 0 }));

    try {
      const { container, rerender } = render(<TraceTimelineViewerImpl {...props} pageHeaderHeight={80} />);
      const panel = container.querySelector('.TraceTimelineViewer--sidePanel');
      // The header row height comes from the CSS variable, so the panel offsets the measured
      // container top by it rather than by a number known to JS.
      expect(panel.style.top).toBe('calc(80px + var(--timeline-header-row-height))');
      expect(panel.style.height).toBe('calc(100vh - 80px - var(--timeline-header-row-height))');

      layoutTop = 165;
      rerender(<TraceTimelineViewerImpl {...props} pageHeaderHeight={165} />);

      expect(panel.style.top).toBe('calc(165px + var(--timeline-header-row-height))');
      expect(panel.style.height).toBe('calc(100vh - 165px - var(--timeline-header-row-height))');
    } finally {
      rectSpy.mockRestore();
    }
  });

  it('remeasures the list offset when the page header changes height', () => {
    const offsetKey = () =>
      screen.getByTestId('virtualized-trace-view-mock').getAttribute('data-list-top-offset-key');
    const { rerender } = render(<TraceTimelineViewerImpl {...props} pageHeaderHeight={80} />);
    const before = offsetKey();

    rerender(<TraceTimelineViewerImpl {...props} pageHeaderHeight={165} />);
    expect(offsetKey()).not.toBe(before);
  });

  it('sets up actions', () => {
    render(<TraceTimelineViewerImpl {...props} />);

    fireEvent.click(screen.getByTestId('collapse-all-button'));
    expect(track.trackCollapseAll).toHaveBeenCalledTimes(1);
    expect(mockTraceTimelineStore.collapseAll).toHaveBeenCalledWith(props.trace.spans);

    fireEvent.click(screen.getByTestId('expand-all-button'));
    expect(track.trackExpandAll).toHaveBeenCalledTimes(1);
    expect(mockTraceTimelineStore.expandAll).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('collapse-one-button'));
    expect(track.trackCollapseOne).toHaveBeenCalledTimes(1);
    expect(mockTraceTimelineStore.collapseOne).toHaveBeenCalledWith(props.trace.spans);

    fireEvent.click(screen.getByTestId('expand-one-button'));
    expect(track.trackExpandOne).toHaveBeenCalledTimes(1);
    expect(mockTraceTimelineStore.expandOne).toHaveBeenCalledWith(props.trace.spans);
  });

  it('hands the bulk collapse actions the spans that have rows, at their depth in the drawn tree', () => {
    const root = props.trace.spans[0];
    const hiddenService = root.resource.serviceName;
    mockTraceTimelineStore.spanFilter = withHiddenServices(
      { ...EMPTY_SPAN_FILTER, treeMode: 'lift' },
      new Set([hiddenService])
    );
    try {
      render(<TraceTimelineViewerImpl {...props} />);
      fireEvent.click(screen.getByTestId('collapse-all-button'));
      fireEvent.click(screen.getByTestId('collapse-one-button'));
      fireEvent.click(screen.getByTestId('expand-one-button'));
      const targets = mockTraceTimelineStore.collapseAll.mock.calls[0][0];
      expect(mockTraceTimelineStore.collapseOne.mock.calls[0][0]).toBe(targets);
      expect(mockTraceTimelineStore.expandOne.mock.calls[0][0]).toBe(targets);
      const filteredOutSpanIDs = new Set(
        props.trace.spans.filter(s => s.resource.serviceName === hiddenService).map(s => s.spanID)
      );
      expect(targets.length).toBe(props.trace.spans.length - filteredOutSpanIDs.size);
      expect(targets.every(t => !filteredOutSpanIDs.has(t.spanID))).toBe(true);
      // The root is filtered out, so every remaining span is lifted at least one level.
      const depthOf = new Map(props.trace.spans.map(s => [s.spanID, s.depth]));
      expect(targets.every(t => t.depth < depthOf.get(t.spanID))).toBe(true);
    } finally {
      mockTraceTimelineStore.spanFilter = { clauses: [], treeMode: 'remove' };
    }
  });

  it('tracks each header action before updating the store', () => {
    render(<TraceTimelineViewerImpl {...props} />);
    const cases = [
      ['collapse-all-button', track.trackCollapseAll, mockTraceTimelineStore.collapseAll],
      ['expand-all-button', track.trackExpandAll, mockTraceTimelineStore.expandAll],
      ['collapse-one-button', track.trackCollapseOne, mockTraceTimelineStore.collapseOne],
      ['expand-one-button', track.trackExpandOne, mockTraceTimelineStore.expandOne],
    ];
    cases.forEach(([testId, tracker, storeAction]) => {
      fireEvent.click(screen.getByTestId(testId));
      expect(tracker.mock.invocationCallOrder[0]).toBeLessThan(storeAction.mock.invocationCallOrder[0]);
    });
  });

  it('tracks a name column resize before updating the store', () => {
    render(<TraceTimelineViewerImpl {...props} />);
    fireEvent.click(screen.getByTestId('header-column-change'));
    expect(track.trackColumnWidth).toHaveBeenCalledWith(0.4);
    expect(mockDisplayedLayoutStore.setSpanNameColumnWidth).toHaveBeenCalledWith(0.4);
    expect(vi.mocked(track.trackColumnWidth).mock.invocationCallOrder[0]).toBeLessThan(
      mockDisplayedLayoutStore.setSpanNameColumnWidth.mock.invocationCallOrder[0]
    );
  });

  it('should call mergeShortcuts with the correct callbacks on mount', () => {
    render(<TraceTimelineViewerImpl {...props} />);
    expect(KeyboardShortcuts.merge).toHaveBeenCalledWith({
      collapseAll: expect.any(Function),
      expandAll: expect.any(Function),
      collapseOne: expect.any(Function),
      expandOne: expect.any(Function),
    });
  });

  it('should call mergeShortcuts when the trace spans change', () => {
    const { rerender } = render(<TraceTimelineViewerImpl {...props} />);
    KeyboardShortcuts.merge.mockClear();

    // Same span count with one leaf replaced, so the shortcuts must follow the spans themselves
    // and not only their number.
    const newTrace = specToTrace({
      ...traceSpec,
      traceID: 'fedcba9876543210fedcba9876543210',
      spans: traceSpec.spans.map(s =>
        s.spanID === '5555555555555555' ? { ...s, spanID: '6666666666666666', name: 'op-other' } : s
      ),
    });
    expect(newTrace.spans).toHaveLength(trace.spans.length);
    rerender(<TraceTimelineViewerImpl {...props} trace={newTrace} />);

    expect(KeyboardShortcuts.merge).toHaveBeenCalledWith({
      collapseAll: expect.any(Function),
      expandAll: expect.any(Function),
      collapseOne: expect.any(Function),
      expandOne: expect.any(Function),
    });
  });

  describe('layout combinations', () => {
    const combinations = [
      { detailPanelMode: 'inline', timelineBarsVisible: true },
      { detailPanelMode: 'inline', timelineBarsVisible: false },
      { detailPanelMode: 'sidepanel', timelineBarsVisible: true },
      { detailPanelMode: 'sidepanel', timelineBarsVisible: false },
    ];

    combinations.forEach(({ detailPanelMode, timelineBarsVisible }) => {
      it(`detailPanelMode=${detailPanelMode}, timelineBarsVisible=${timelineBarsVisible}`, () => {
        mockDisplayedLayoutStore.detailPanelMode = detailPanelMode;
        mockDisplayedLayoutStore.timelineBarsVisible = timelineBarsVisible;
        render(<TraceTimelineViewerImpl {...props} />);

        const sidePanelActive = detailPanelMode === 'sidepanel';

        if (sidePanelActive) {
          expect(screen.getByTestId('span-detail-side-panel-mock')).toBeInTheDocument();
        } else {
          expect(screen.queryByTestId('span-detail-side-panel-mock')).not.toBeInTheDocument();
        }

        // VirtualizedTraceView is always rendered.
        expect(screen.getByTestId('virtualized-trace-view-mock')).toBeInTheDocument();
      });
    });
  });

  describe('side panel mode', () => {
    beforeEach(() => {
      mockDisplayedLayoutStore.detailPanelMode = 'sidepanel';
      mockDisplayedLayoutStore.timelineBarsVisible = true;
    });

    it('renders the side panel layout when detailPanelMode is sidepanel', () => {
      render(<TraceTimelineViewerImpl {...props} />);
      expect(screen.getByTestId('span-detail-side-panel-mock')).toBeInTheDocument();
      expect(screen.getByTestId('virtualized-trace-view-mock')).toBeInTheDocument();
    });

    it('calls setSidePanelWidth (Zustand + tracking) when the header width changes', () => {
      render(<TraceTimelineViewerImpl {...props} />);
      fireEvent.click(screen.getByTestId('header-side-panel-change'));
      expect(mockDisplayedLayoutStore.setSidePanelWidth).toHaveBeenCalledTimes(1);
      expect(mockDisplayedLayoutStore.setSidePanelWidth.mock.calls[0][0]).toBeCloseTo(0.3);
      expect(track.trackColumnWidth).toHaveBeenCalledTimes(1);
      expect(vi.mocked(track.trackColumnWidth).mock.calls[0][0]).toBeCloseTo(0.3);
    });

    // The IDs of the spans that the title in the header row and the side panel show.
    const shownSpanIDs = () => ({
      title: screen.queryByTestId('span-title-mock')?.dataset.spanId,
      sidePanel: screen.queryByTestId('span-detail-side-panel-mock')?.dataset.spanId,
    });

    it('shows the root span in the title and the side panel when no span is selected', () => {
      render(<TraceTimelineViewerImpl {...props} />);
      expect(shownSpanIDs()).toEqual({ title: '1111111111111111', sidePanel: '1111111111111111' });
    });

    it('shows the selected span in the title and the side panel', () => {
      mockTraceTimelineStore.detailStates = new Map([['3333333333333333', {}]]);
      render(<TraceTimelineViewerImpl {...props} />);
      expect(shownSpanIDs()).toEqual({ title: '3333333333333333', sidePanel: '3333333333333333' });
    });

    it('shows the first span that the span filter shows when no span is selected', () => {
      const filteredOutSpanIDs = new Set(['1111111111111111', '2222222222222222']);
      render(<TraceTimelineViewerImpl {...props} filteredOutSpanIDs={filteredOutSpanIDs} />);
      expect(shownSpanIDs()).toEqual({ title: '3333333333333333', sidePanel: '3333333333333333' });
    });

    it('shows no title and no span detail when the span filter hides every span', () => {
      const filteredOutSpanIDs = new Set(trace.spans.map(span => span.spanID));
      render(<TraceTimelineViewerImpl {...props} filteredOutSpanIDs={filteredOutSpanIDs} />);
      expect(shownSpanIDs()).toEqual({ title: undefined, sidePanel: undefined });
    });

    it('shows no title and no span detail when the selected span is not in the trace', () => {
      mockTraceTimelineStore.detailStates = new Map([['unknown-span-id', {}]]);
      render(<TraceTimelineViewerImpl {...props} />);
      expect(shownSpanIDs()).toEqual({ title: undefined, sidePanel: undefined });
    });

    it('shows no title and no span detail when the trace has no spans', () => {
      const emptyTrace = { ...trace, spans: [], spanMap: new Map(), rootSpans: [] };
      render(<TraceTimelineViewerImpl {...props} trace={emptyTrace} />);
      expect(shownSpanIDs()).toEqual({ title: undefined, sidePanel: undefined });
    });

    it('gives the title the function of useFocusSpan for the trace', () => {
      render(<TraceTimelineViewerImpl {...props} />);
      expect(mockUseFocusSpan).toHaveBeenLastCalledWith(trace);
      fireEvent.click(screen.getByTestId('span-title-mock'));
      expect(mockFocusSpan).toHaveBeenCalledWith('ancestor-span-id');
    });

    it('gives the title the spans that the span filter hides', () => {
      mockTraceTimelineStore.detailStates = new Map([['3333333333333333', {}]]);
      const filteredOutSpanIDs = new Set(['1111111111111111', '2222222222222222']);
      render(<TraceTimelineViewerImpl {...props} filteredOutSpanIDs={filteredOutSpanIDs} />);
      expect(screen.getByTestId('span-title-mock').dataset.filteredOutSpanIds).toBe(
        '1111111111111111,2222222222222222'
      );
    });

    // Side panel cleanup when a selected span's service is pruned is tested
    // in useServiceFilter.test.ts (the page's span filter hook owns that logic now).
  });

  describe('custom attribute columns wiring', () => {
    it('passes resolved attribute columns to TimelineHeaderRow, tracks width changes, and delegates removal', () => {
      const onAttributeColumnsChange = vi.fn();
      mockDisplayedLayoutStore.attributeColumns = ['http.method', 'customer.id'];
      mockDisplayedLayoutStore.attributeColumnWidths = { 'customer.id': 0.15 };

      render(<TraceTimelineViewerImpl {...props} onAttributeColumnsChange={onAttributeColumnsChange} />);

      const header = screen.getByTestId('timeline-header-row-mock');
      expect(JSON.parse(header.dataset.attributeColumns)).toEqual([
        { key: 'http.method', width: 0.1 },
        { key: 'customer.id', width: 0.15 },
      ]);

      fireEvent.click(screen.getByTestId('header-attr-column-width-change'));
      expect(track.trackColumnWidth).toHaveBeenCalledWith(0.15);
      expect(mockDisplayedLayoutStore.setAttributeColumnWidth).toHaveBeenCalledWith('http.method', 0.15);
      expect(vi.mocked(track.trackColumnWidth).mock.invocationCallOrder[0]).toBeLessThan(
        mockDisplayedLayoutStore.setAttributeColumnWidth.mock.invocationCallOrder[0]
      );

      fireEvent.click(screen.getByTestId('header-attr-column-remove'));
      expect(onAttributeColumnsChange).toHaveBeenCalledWith(['customer.id']);
    });

    it('falls back to store setAttributeColumns on remove and suppresses columns when disabled via config', () => {
      mockDisplayedLayoutStore.attributeColumns = ['http.method', 'customer.id'];
      const { rerender } = render(<TraceTimelineViewerImpl {...props} />);

      fireEvent.click(screen.getByTestId('header-attr-column-remove'));
      expect(mockDisplayedLayoutStore.setAttributeColumns).toHaveBeenCalledWith(['customer.id']);

      mockUseAttributeColumnsEnabled.mockReturnValue(false);
      rerender(<TraceTimelineViewerImpl {...props} />);
      expect(JSON.parse(screen.getByTestId('timeline-header-row-mock').dataset.attributeColumns)).toEqual([]);
    });

    it('adjusts headerNameWidth and effectiveSidePanelWidth when timeline bars are hidden with custom columns', () => {
      mockDisplayedLayoutStore.timelineBarsVisible = false;
      mockDisplayedLayoutStore.attributeColumns = ['http.method']; // width 0.1

      const { rerender } = render(<TraceTimelineViewerImpl {...props} />);
      // Inline + bars hidden: name column gets 1 - 0.1 = 0.9
      expect(Number(screen.getByTestId('timeline-header-row-mock').dataset.nameColumnWidth)).toBeCloseTo(0.9);

      mockDisplayedLayoutStore.detailPanelMode = 'sidepanel';
      rerender(<TraceTimelineViewerImpl {...props} />);
      // Side panel + bars hidden: name keeps 0.25, side panel expands to 1 - 0.25 - 0.1 = 0.65
      expect(Number(screen.getByTestId('timeline-header-row-mock').dataset.nameColumnWidth)).toBeCloseTo(
        0.25
      );
      expect(Number(screen.getByTestId('timeline-header-row-mock').dataset.sidePanelWidth)).toBeCloseTo(0.65);
      // Main area is 0.35 of page, so http.method (0.10 of page) is 0.10 / 0.35 inside VirtualizedTraceView
      const mainCols = JSON.parse(
        screen.getByTestId('virtualized-trace-view-mock').getAttribute('data-attribute-columns')
      );
      expect(mainCols[0].width).toBeCloseTo(0.1 / 0.35);
    });
  });
});
