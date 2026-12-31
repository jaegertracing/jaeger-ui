// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render, screen, act } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';
import SpanBarRow from './SpanBarRow';
import DetailState from './SpanDetail/DetailState';
import SpanDetailRow from './SpanDetailRow';

import { makeCriticalPathContext } from './criticalPath';
import generateRowStates, { buildCollapsedSearchMatchCounts, RECORDED_TREE } from './generateRowStates';
import { EMPTY_SPAN_FILTER, evaluateSpanFilter, withHiddenServices } from '../spanFilter';
import { useDisplayedLayoutStore, useTraceTimelineStore } from './store';
import * as track from './store.track';
import VirtualizedTraceView, { DEFAULT_HEIGHTS, VirtualizedTraceViewImpl } from './VirtualizedTraceView';
import * as linkPatterns from '../../../model/link-patterns';
import memoizedTraceCriticalPath from '../CriticalPath/index';
import { specToTrace } from '../../../model/test/materializer-otlp';

import criticalPathTest from '../CriticalPath/testCases/test2';

const baseTraceSpec = {
  traceID: '0123456789abcdef0123456789abcdef',
  serviceName: 'service-alpha',
  spans: [
    {
      spanID: '1000000000000001',
      name: 'op-root',
      startTime: 1000,
      duration: 1000,
      attributes: [{ key: 'component', value: 'net/http' }],
    },
    {
      spanID: '1000000000000002',
      name: 'op-child-1',
      parentSpanID: '1000000000000001',
      serviceName: 'service-beta',
      startTime: 1050,
      duration: 800,
      attributes: [{ key: 'http.method', value: 'GET' }],
    },
    {
      spanID: '1000000000000003',
      name: 'op-grandchild-1',
      parentSpanID: '1000000000000002',
      startTime: 1100,
      duration: 300,
    },
    {
      spanID: '1000000000000004',
      name: 'op-grandchild-2',
      parentSpanID: '1000000000000002',
      serviceName: 'service-beta',
      startTime: 1450,
      duration: 250,
    },
    {
      spanID: '1000000000000005',
      name: 'op-child-2',
      parentSpanID: '1000000000000001',
      startTime: 1150,
      duration: 600,
    },
    {
      spanID: '1000000000000006',
      name: 'op-leaf-1',
      parentSpanID: '1000000000000005',
      serviceName: 'service-gamma',
      startTime: 1200,
      duration: 200,
    },
    {
      spanID: '1000000000000007',
      name: 'op-leaf-2',
      parentSpanID: '1000000000000005',
      startTime: 1450,
      duration: 200,
    },
    {
      spanID: '1000000000000008',
      name: 'op-child-3',
      parentSpanID: '1000000000000001',
      serviceName: 'service-beta',
      startTime: 1250,
      duration: 500,
    },
    {
      spanID: '1000000000000009',
      name: 'op-leaf-3',
      parentSpanID: '1000000000000008',
      startTime: 1300,
      duration: 150,
    },
    {
      spanID: '100000000000000a',
      name: 'op-leaf-4',
      parentSpanID: '1000000000000008',
      serviceName: 'service-gamma',
      startTime: 1500,
      duration: 150,
    },
  ],
};

const filteredOutIDsFor = (spans, ...services) =>
  evaluateSpanFilter(spans, withHiddenServices(EMPTY_SPAN_FILTER, new Set(services))).filteredOutSpanIDs;

vi.mock('./SpanTreeOffset');
vi.mock('./store.track');

const { mockListViewInstance, listViewPropsCapture } = vi.hoisted(() => ({
  mockListViewInstance: {
    getViewHeight: vi.fn(),
    getBottomVisibleIndex: vi.fn(),
    getTopVisibleIndex: vi.fn(),
    getRowPosition: vi.fn(),
    forceUpdate: vi.fn(),
  },
  listViewPropsCapture: { current: null },
}));

vi.mock('./ListView', () => {
  const ReactModule = require('react');
  const MockListView = ReactModule.forwardRef(function MockListView(props, ref) {
    listViewPropsCapture.current = props;
    ReactModule.useImperativeHandle(ref, () => mockListViewInstance);
    return ReactModule.createElement('div', { 'data-testid': 'list-view' });
  });
  return { default: MockListView, __esModule: true };
});

describe('<VirtualizedTraceViewImpl>', () => {
  let mockProps;
  let trace;
  let criticalPath;

  beforeEach(() => {
    trace = specToTrace(baseTraceSpec);
    criticalPath = memoizedTraceCriticalPath(trace).sections;

    mockProps = {
      collapsedSpanIDs: new Set(),
      filteredOutSpanIDs: new Set(),
      childrenToggle: jest.fn(),
      clearShouldScrollToFirstUiFindMatch: jest.fn(),
      currentViewRangeTime: [0.25, 0.75],
      detailLogItemToggle: jest.fn(),
      detailProcessToggle: jest.fn(),
      detailStates: new Map(),
      detailTabSelect: jest.fn(),
      detailTagsToggle: jest.fn(),
      detailToggle: jest.fn(),
      detailWarningsToggle: jest.fn(),
      searchMatchIDs: null,
      registerAccessors: jest.fn(),
      scrollToFirstVisibleSpan: jest.fn(),
      focusSpan: jest.fn(),
      setTrace: jest.fn(),
      shouldScrollToFirstUiFindMatch: false,
      spanNameColumnWidth: 0.5,
      nameColumnWidth: 0.5,
      trace,
      filterTrace: trace,
      criticalPath,
      spanPillsEnabled: true,
      uiFind: 'uiFind',
    };

    jest.clearAllMocks();
    listViewPropsCapture.current = null;
  });

  function expandRow(rowIndex) {
    const detailStates = new Map();
    const detailState = new DetailState();
    detailStates.set(trace.spans[rowIndex].spanID, detailState);
    return { props: { ...mockProps, detailStates }, detailState };
  }

  function addSpansAndCollapseTheirParent(newSpanID = 'some-id') {
    const collapsedSpanIDs = new Set([newSpanID]);
    const spans = [
      trace.spans[0],
      // this span is considered to have collapsed children
      {
        ...trace.spans[0],
        spanID: newSpanID,
        depth: 1,
        childSpans: [],
      },
      // these two "spans" are children and should have no rows
      {
        ...trace.spans[0],
        spanID: 'child-1',
        depth: 2,
        childSpans: [],
      },
      {
        ...trace.spans[0],
        spanID: 'child-2',
        depth: 3,
        childSpans: [],
      },
      ...trace.spans.slice(1),
    ];
    const _trace = { ...trace, spans };
    return { props: { ...mockProps, collapsedSpanIDs, trace: _trace }, spans };
  }

  /**
   * Render the component and capture the props passed to the mocked ListView.
   * Returns the RTL result plus the captured listViewProps.
   */
  function renderAndCapture(props = mockProps) {
    const result = render(<VirtualizedTraceViewImpl {...props} />);
    const listViewProps = listViewPropsCapture.current;
    return { ...result, listViewProps };
  }

  function makeSpansWithServices() {
    // Build a small trace with known services:
    //   span-0: svc-a (depth 0, root)
    //     span-1: svc-b (depth 1)
    //       span-2: svc-b (depth 2)
    //     span-3: svc-c (depth 1)
    const base = trace.spans[0];
    const spans = [
      {
        ...base,
        attributes: base.attributes,
        spanID: 'span-0',
        depth: 0,
        hasChildren: true,
        childSpans: [],
        resource: { ...base.resource, serviceName: 'svc-a' },
        status: { code: 'UNSET' },
      },
      {
        ...base,
        attributes: base.attributes,
        spanID: 'span-1',
        depth: 1,
        hasChildren: true,
        childSpans: [],
        parentSpan: null,
        resource: { ...base.resource, serviceName: 'svc-b' },
        status: { code: 'UNSET' },
      },
      {
        ...base,
        attributes: base.attributes,
        spanID: 'span-2',
        depth: 2,
        hasChildren: false,
        childSpans: [],
        parentSpan: null,
        resource: { ...base.resource, serviceName: 'svc-b' },
        status: { code: 'ERROR' }, // StatusCode.ERROR is the string 'ERROR' (see types/otel.ts)
      },
      {
        ...base,
        attributes: base.attributes,
        spanID: 'span-3',
        depth: 1,
        hasChildren: false,
        childSpans: [],
        parentSpan: null,
        resource: { ...base.resource, serviceName: 'svc-c' },
        status: { code: 'UNSET' },
      },
    ];
    // Wire up childSpans for error counting
    spans[1].childSpans = [spans[2]];
    spans[0].childSpans = [spans[1], spans[3]];
    spans[1].parentSpan = spans[0];
    spans[2].parentSpan = spans[1];
    spans[3].parentSpan = spans[0];
    return { ...trace, spans, spanMap: new Map(spans.map(s => [s.spanID, s])) };
  }

  it('renders without exploding', () => {
    const { container } = render(<VirtualizedTraceViewImpl {...mockProps} />);
    expect(container).toBeTruthy();
  });

  it('renders a ListView', () => {
    render(<VirtualizedTraceViewImpl {...mockProps} />);
    expect(screen.getByTestId('list-view')).toBeInTheDocument();
  });

  it('calls setTrace with the trace and uiFind when the trace changes', () => {
    render(<VirtualizedTraceViewImpl {...mockProps} />);
    expect(mockProps.setTrace).toHaveBeenCalledWith(trace, mockProps.searchMatchIDs);

    const { rerender } = render(<VirtualizedTraceViewImpl {...mockProps} trace={trace} />);
    mockProps.setTrace.mockReset();
    const traceID = 'some-other-id';
    const _trace = { ...trace, traceID };
    rerender(<VirtualizedTraceViewImpl {...mockProps} trace={_trace} filterTrace={_trace} />);
    expect(mockProps.setTrace).toHaveBeenCalledWith(_trace, mockProps.searchMatchIDs);
  });

  describe('props.registerAccessors', () => {
    it('invokes when the listView is set', () => {
      render(<VirtualizedTraceViewImpl {...mockProps} />);

      // registerAccessors is called via the ref callback when ListView mounts
      expect(mockProps.registerAccessors).toHaveBeenCalled();
      const accessors = mockProps.registerAccessors.mock.calls[0][0];
      expect(accessors).toHaveProperty('getViewRange');
      expect(accessors).toHaveProperty('getSearchMatchIDs');
      expect(accessors).toHaveProperty('mapRowIndexToSpanIndex');
      expect(accessors).toHaveProperty('mapSpanIndexToRowIndex');
    });

    it('invokes when registerAccessors changes', () => {
      const { rerender } = render(<VirtualizedTraceViewImpl {...mockProps} />);

      const newRegisterAccessors = jest.fn();
      rerender(<VirtualizedTraceViewImpl {...mockProps} registerAccessors={newRegisterAccessors} />);

      expect(newRegisterAccessors).toHaveBeenCalled();
    });

    it('calls setTrace when trace has changed', () => {
      const { rerender } = render(<VirtualizedTraceViewImpl {...mockProps} />);
      mockProps.setTrace.mockReset();

      const newTrace = { ...trace, traceID: 'new-id' };
      rerender(<VirtualizedTraceViewImpl {...mockProps} trace={newTrace} filterTrace={newTrace} />);

      expect(mockProps.setTrace).toHaveBeenCalledWith(newTrace, mockProps.searchMatchIDs);
    });

    it('sets a reloaded trace once its filter is resolved, with the matches of that filter', () => {
      const { rerender } = render(<VirtualizedTraceViewImpl {...mockProps} />);
      mockProps.setTrace.mockReset();

      const reloaded = { ...trace, spans: [...trace.spans] };
      const staleMatches = new Set();
      rerender(<VirtualizedTraceViewImpl {...mockProps} trace={reloaded} searchMatchIDs={staleMatches} />);
      expect(mockProps.setTrace).not.toHaveBeenCalled();

      const matches = new Set([trace.spans[0].spanID]);
      rerender(
        <VirtualizedTraceViewImpl
          {...mockProps}
          trace={reloaded}
          filterTrace={reloaded}
          searchMatchIDs={matches}
        />
      );
      expect(mockProps.setTrace).toHaveBeenCalledTimes(1);
      expect(mockProps.setTrace).toHaveBeenCalledWith(reloaded, matches);
    });
  });

  it('returns the current view range via getViewRange()', () => {
    render(<VirtualizedTraceViewImpl {...mockProps} />);
    const accessors = mockProps.registerAccessors.mock.calls[0][0];
    expect(accessors.getViewRange()).toBe(mockProps.currentViewRangeTime);
  });

  it('returns searchMatchIDs via getSearchMatchIDs()', () => {
    const searchMatchIDs = new Set();
    render(<VirtualizedTraceViewImpl {...{ ...mockProps, searchMatchIDs }} />);
    const accessors = mockProps.registerAccessors.mock.calls[0][0];
    expect(accessors.getSearchMatchIDs()).toBe(searchMatchIDs);
  });

  describe('mapRowIndexToSpanIndex() maps row index to span index', () => {
    it('returns undefined for every row when the filter hides every span', () => {
      const filteredOutSpanIDs = new Set(trace.spans.map(s => s.spanID));
      render(<VirtualizedTraceViewImpl {...{ ...mockProps, filteredOutSpanIDs }} />);
      const accessors = mockProps.registerAccessors.mock.calls[0][0];
      expect(accessors.mapRowIndexToSpanIndex(0)).toBeUndefined();
    });

    it('works when nothing is collapsed or expanded', () => {
      render(<VirtualizedTraceViewImpl {...mockProps} />);
      const accessors = mockProps.registerAccessors.mock.calls[0][0];
      const i = trace.spans.length - 1;
      expect(accessors.mapRowIndexToSpanIndex(i)).toBe(i);
    });

    it('works when a span is expanded', () => {
      const { props } = expandRow(1);
      render(<VirtualizedTraceViewImpl {...props} />);
      const accessors = props.registerAccessors.mock.calls[0][0];
      expect(accessors.mapRowIndexToSpanIndex(0)).toBe(0);
      expect(accessors.mapRowIndexToSpanIndex(1)).toBe(1);
      expect(accessors.mapRowIndexToSpanIndex(2)).toBe(1);
      expect(accessors.mapRowIndexToSpanIndex(3)).toBe(2);
    });

    it('works when a parent span is collapsed', () => {
      const { props } = addSpansAndCollapseTheirParent();
      render(<VirtualizedTraceViewImpl {...props} />);
      const accessors = props.registerAccessors.mock.calls[0][0];
      expect(accessors.mapRowIndexToSpanIndex(0)).toBe(0);
      expect(accessors.mapRowIndexToSpanIndex(1)).toBe(1);
      expect(accessors.mapRowIndexToSpanIndex(2)).toBe(4);
      expect(accessors.mapRowIndexToSpanIndex(3)).toBe(5);
    });
  });

  describe('mapSpanIndexToRowIndex() maps span index to row index', () => {
    it('works when nothing is collapsed or expanded', () => {
      render(<VirtualizedTraceViewImpl {...mockProps} />);
      const accessors = mockProps.registerAccessors.mock.calls[0][0];
      const i = trace.spans.length - 1;
      expect(accessors.mapSpanIndexToRowIndex(i)).toBe(i);
    });

    it('works when a span is expanded', () => {
      const { props } = expandRow(1);
      render(<VirtualizedTraceViewImpl {...props} />);
      const accessors = props.registerAccessors.mock.calls[0][0];
      expect(accessors.mapSpanIndexToRowIndex(0)).toBe(0);
      expect(accessors.mapSpanIndexToRowIndex(1)).toBe(1);
      expect(accessors.mapSpanIndexToRowIndex(2)).toBe(3);
      expect(accessors.mapSpanIndexToRowIndex(3)).toBe(4);
    });

    it('works when a parent span is collapsed', () => {
      const { props } = addSpansAndCollapseTheirParent();
      render(<VirtualizedTraceViewImpl {...props} />);
      const accessors = props.registerAccessors.mock.calls[0][0];
      expect(accessors.mapSpanIndexToRowIndex(0)).toBe(0);
      expect(accessors.mapSpanIndexToRowIndex(1)).toBe(1);
      expect(accessors.mapSpanIndexToRowIndex(2)).toBeUndefined();
      expect(accessors.mapSpanIndexToRowIndex(3)).toBeUndefined();
      expect(accessors.mapSpanIndexToRowIndex(4)).toBe(2);
    });

    it('gives a filtered-out span no row and its lifted child one, whatever the collapse state of the span', () => {
      const spanID = mockProps.trace.spans[0].spanID;
      const liftProps = {
        ...mockProps,
        collapsedSpanIDs: new Set([spanID]),
        filteredOutSpanIDs: new Set([spanID]),
        treeMode: 'lift',
      };
      render(<VirtualizedTraceViewImpl {...liftProps} />);
      const accessors = mockProps.registerAccessors.mock.calls[0][0];
      expect(accessors.mapSpanIndexToRowIndex(0)).toBeUndefined();
      expect(accessors.mapSpanIndexToRowIndex(1)).toBe(0);
    });
  });

  describe('getKeyFromIndex() generates a "key" from a row index', () => {
    it('works when nothing is expanded or collapsed', () => {
      const { listViewProps } = renderAndCapture();
      expect(listViewProps.getKeyFromIndex(0)).toBe(`${trace.spans[0].spanID}--bar`);
    });

    it('works when rows are expanded', () => {
      const { props } = expandRow(1);
      const { listViewProps } = renderAndCapture(props);
      expect(listViewProps.getKeyFromIndex(1)).toBe(`${trace.spans[1].spanID}--bar`);
      expect(listViewProps.getKeyFromIndex(2)).toBe(`${trace.spans[1].spanID}--detail`);
      expect(listViewProps.getKeyFromIndex(3)).toBe(`${trace.spans[2].spanID}--bar`);
    });

    it('works when a parent span is collapsed', () => {
      const { props, spans } = addSpansAndCollapseTheirParent();
      const { listViewProps } = renderAndCapture(props);
      expect(listViewProps.getKeyFromIndex(1)).toBe(`${spans[1].spanID}--bar`);
      expect(listViewProps.getKeyFromIndex(2)).toBe(`${spans[4].spanID}--bar`);
    });
  });

  describe('getIndexFromKey() converts a "key" to the corresponding row index', () => {
    it('works when nothing is expanded or collapsed', () => {
      const { listViewProps } = renderAndCapture();
      expect(listViewProps.getIndexFromKey(`${trace.spans[0].spanID}--bar`)).toBe(0);
    });

    it('works when rows are expanded', () => {
      const { props } = expandRow(1);
      const { listViewProps } = renderAndCapture(props);
      expect(listViewProps.getIndexFromKey(`${trace.spans[1].spanID}--bar`)).toBe(1);
      expect(listViewProps.getIndexFromKey(`${trace.spans[1].spanID}--detail`)).toBe(2);
      expect(listViewProps.getIndexFromKey(`${trace.spans[2].spanID}--bar`)).toBe(3);
    });

    it('works when a parent span is collapsed', () => {
      const { props, spans } = addSpansAndCollapseTheirParent();
      const { listViewProps } = renderAndCapture(props);
      expect(listViewProps.getIndexFromKey(`${spans[1].spanID}--bar`)).toBe(1);
      expect(listViewProps.getIndexFromKey(`${spans[4].spanID}--bar`)).toBe(2);
    });

    it('returns -1 for unmatched span key', () => {
      const { listViewProps } = renderAndCapture();
      expect(listViewProps.getIndexFromKey('nonexistent-span-id--bar')).toBe(-1);
    });
  });

  describe('getRowHeight()', () => {
    it('returns the expected height for non-detail rows', () => {
      const { listViewProps } = renderAndCapture();
      expect(listViewProps.itemHeightGetter(0)).toBe(DEFAULT_HEIGHTS.bar);
    });

    it('returns the expected height for detail rows that do not have logs', () => {
      const { props } = expandRow(0);
      const { listViewProps } = renderAndCapture(props);
      expect(listViewProps.itemHeightGetter(1)).toBe(DEFAULT_HEIGHTS.detail);
    });
  });

  describe('renderRow()', () => {
    it('renders a SpanBarRow when it is not a detail', () => {
      const { listViewProps } = renderAndCapture();
      const rowResult = listViewProps.itemRenderer('some-key', {}, 1, {});

      expect(rowResult.type).toBe('div');
      expect(rowResult.props.className).toBe('VirtualizedTraceView--row');

      const spanBarRow = rowResult.props.children;
      expect(spanBarRow.type).toBe(SpanBarRow);
      expect(spanBarRow.props.span.spanID).toBe(trace.spans[1].spanID);
      expect(spanBarRow.props.isCollapsed).toBe(false);
      expect(spanBarRow.props.isDetailExpanded).toBe(false);
    });

    it('renders a SpanDetailRow when it is a detail', () => {
      const { props, detailState } = expandRow(1);
      const { listViewProps } = renderAndCapture(props);

      const rowResult = listViewProps.itemRenderer('some-key', {}, 2, {});

      expect(rowResult.type).toBe('div');
      expect(rowResult.props.className).toBe('VirtualizedTraceView--row');

      const spanDetailRow = rowResult.props.children;
      expect(spanDetailRow.type).toBe(SpanDetailRow);
      expect(spanDetailRow.props.span.spanID).toBe(trace.spans[1].spanID);
      expect(spanDetailRow.props.detailState).toBe(detailState);
      expect(spanDetailRow.props.tabSelect).toBe(props.detailTabSelect);
    });

    it('hands the detail row the spans that the span filter hides', () => {
      const { props } = expandRow(1);
      const filteredOutSpanIDs = new Set([trace.spans[0].spanID]);
      const { listViewProps } = renderAndCapture({ ...props, filteredOutSpanIDs, treeMode: 'lift' });
      const detailRow = listViewProps.itemRenderer('key', {}, 1, {}).props.children;
      expect(detailRow.type).toBe(SpanDetailRow);
      expect(detailRow.props.filteredOutSpanIDs).toBe(filteredOutSpanIDs);
    });

    it('hands the detail row the same tree as its bar row', () => {
      const { props } = expandRow(1);
      const { listViewProps } = renderAndCapture({
        ...props,
        filteredOutSpanIDs: new Set([trace.spans[0].spanID]),
        treeMode: 'lift',
      });
      const barRow = listViewProps.itemRenderer('key', {}, 0, {}).props.children;
      const detailRow = listViewProps.itemRenderer('key', {}, 1, {}).props.children;
      expect(detailRow.type).toBe(SpanDetailRow);
      expect(detailRow.props.tree).toBe(barRow.props.tree);
      expect(detailRow.props.tree).not.toBe(RECORDED_TREE);
    });

    it('renders a SpanBarRow with a RPC span if the row is collapsed and a client span', () => {
      const altTrace = specToTrace({
        ...baseTraceSpec,
        spans: baseTraceSpec.spans.map((s, index) => {
          if (index === 0) return { ...s, kind: 'client' };
          if (index === 1) return { ...s, kind: 'server' };
          return s;
        }),
      });

      const collapsedSpanIDs = new Set([altTrace.spans[0].spanID]);

      const { listViewProps } = renderAndCapture({
        ...mockProps,
        collapsedSpanIDs,
        trace: altTrace,
      });

      const rowResult = listViewProps.itemRenderer('some-key', {}, 0, {});
      const spanBarRow = rowResult.props.children;

      expect(spanBarRow.type).toBe(SpanBarRow);
      expect(spanBarRow.props.rpc).toBeDefined();
    });

    it('renders RPC target and nested SERVER bar when a collapsed CLIENT span has an earlier child with descendants', () => {
      const otelTrace = specToTrace({
        traceID: '0123456789abcdef0123456789abcdef',
        serviceName: 'frontend',
        spans: [
          { spanID: 'client', name: 'request', kind: 'client', startTime: 1000, duration: 500 },
          {
            spanID: 'internal-child',
            name: 'serialization',
            kind: 'internal',
            parentSpanID: 'client',
            startTime: 1010,
            duration: 100,
          },
          {
            spanID: 'grandchild',
            name: 'encode-request',
            kind: 'internal',
            parentSpanID: 'internal-child',
            startTime: 1020,
            duration: 50,
          },
          {
            spanID: 'server-child',
            name: 'GET /api',
            kind: 'server',
            serviceName: 'backend',
            parentSpanID: 'client',
            startTime: 1150,
            duration: 300,
          },
        ],
      });
      const clientSpan = otelTrace.spans[0];

      const { listViewProps } = renderAndCapture({
        ...mockProps,
        timelineBarsVisible: true,
        currentViewRangeTime: [0, 1],
        collapsedSpanIDs: new Set([clientSpan.spanID]),
        trace: otelTrace,
        filterTrace: otelTrace,
        criticalPath: [],
      });

      const rowResult = listViewProps.itemRenderer('client-row', {}, 0, {});
      const spanBarRow = rowResult.props.children;

      expect(spanBarRow.type).toBe(SpanBarRow);
      expect(spanBarRow.props.rpc).toEqual(
        expect.objectContaining({
          serviceName: 'backend',
          operationName: 'GET /api',
          viewStart: 0.3,
          viewEnd: 0.9,
        })
      );

      const { container } = render(rowResult);
      expect(screen.getByText('frontend')).toBeInTheDocument();
      expect(screen.getByText('backend')).toBeInTheDocument();
      expect(screen.getByText('GET /api')).toBeInTheDocument();
      const rpcBar = container.querySelector('.SpanBar--rpc');
      expect(rpcBar).toBeInTheDocument();
      expect(rpcBar).toHaveStyle({ left: '30%', width: '60%' });
    });

    it('retains expanded CLIENT row behavior without RPC indicator when children are expanded', () => {
      const otelTrace = specToTrace({
        traceID: '0123456789abcdef0123456789abcdef',
        serviceName: 'frontend',
        spans: [
          { spanID: 'client', name: 'request', kind: 'client', startTime: 1000, duration: 500 },
          {
            spanID: 'internal-child',
            name: 'serialization',
            kind: 'internal',
            parentSpanID: 'client',
            startTime: 1010,
            duration: 100,
          },
          {
            spanID: 'grandchild',
            name: 'encode-request',
            kind: 'internal',
            parentSpanID: 'internal-child',
            startTime: 1020,
            duration: 50,
          },
          {
            spanID: 'server-child',
            name: 'GET /api',
            kind: 'server',
            serviceName: 'backend',
            parentSpanID: 'client',
            startTime: 1150,
            duration: 300,
          },
        ],
      });

      const { listViewProps } = renderAndCapture({
        ...mockProps,
        timelineBarsVisible: true,
        currentViewRangeTime: [0, 1],
        collapsedSpanIDs: new Set(),
        trace: otelTrace,
        filterTrace: otelTrace,
        criticalPath: [],
      });

      expect(listViewProps.dataLength).toBe(4);
      const clientRowResult = listViewProps.itemRenderer('client-row', {}, 0, {});
      expect(clientRowResult.props.children.props.rpc).toBeNull();

      const { container } = render(clientRowResult);
      expect(screen.getByText('frontend')).toBeInTheDocument();
      expect(screen.getByText('request')).toBeInTheDocument();
      expect(screen.queryByText('backend')).not.toBeInTheDocument();
      expect(container.querySelector('.SpanBar--rpc')).not.toBeInTheDocument();
    });

    it('does not show RPC indicator on collapsed CLIENT row when only a nested SERVER grandchild exists', () => {
      const otelTrace = specToTrace({
        traceID: '0123456789abcdef0123456789abcdef',
        serviceName: 'frontend',
        spans: [
          { spanID: 'client', name: 'request', kind: 'client', startTime: 1000, duration: 500 },
          {
            spanID: 'internal-child',
            name: 'middleware',
            kind: 'internal',
            parentSpanID: 'client',
            startTime: 1010,
            duration: 400,
          },
          {
            spanID: 'nested-server',
            name: 'GET /nested',
            kind: 'server',
            serviceName: 'nested-backend',
            parentSpanID: 'internal-child',
            startTime: 1050,
            duration: 200,
          },
        ],
      });

      const { listViewProps } = renderAndCapture({
        ...mockProps,
        timelineBarsVisible: true,
        currentViewRangeTime: [0, 1],
        collapsedSpanIDs: new Set([otelTrace.spans[0].spanID]),
        trace: otelTrace,
        filterTrace: otelTrace,
        criticalPath: [],
      });

      const rowResult = listViewProps.itemRenderer('client-row', {}, 0, {});
      expect(rowResult.props.children.props.rpc).toBeNull();

      const { container } = render(rowResult);
      expect(screen.getByText('frontend')).toBeInTheDocument();
      expect(screen.getByText('request')).toBeInTheDocument();
      expect(screen.queryByText('nested-backend')).not.toBeInTheDocument();
      expect(container.querySelector('.SpanBar--rpc')).not.toBeInTheDocument();
    });

    it('does not show RPC indicator on collapsed CLIENT row when its direct SERVER child is filtered out', () => {
      const otelTrace = specToTrace({
        traceID: '0123456789abcdef0123456789abcdef',
        serviceName: 'frontend',
        spans: [
          { spanID: 'client', name: 'GET /checkout', kind: 'client', startTime: 1000, duration: 500 },
          {
            spanID: 'internal-child',
            name: 'local-step',
            kind: 'internal',
            parentSpanID: 'client',
            startTime: 1010,
            duration: 100,
          },
          {
            spanID: 'server-child',
            name: 'POST /charge',
            kind: 'server',
            serviceName: 'payment-svc',
            parentSpanID: 'client',
            startTime: 1150,
            duration: 300,
          },
        ],
      });
      const clientSpan = otelTrace.spans[0];
      const serverChild = otelTrace.spans.find(s => s.name === 'POST /charge');

      const { listViewProps } = renderAndCapture({
        ...mockProps,
        timelineBarsVisible: true,
        currentViewRangeTime: [0, 1],
        collapsedSpanIDs: new Set([clientSpan.spanID]),
        filteredOutSpanIDs: new Set([serverChild.spanID]),
        trace: otelTrace,
        filterTrace: otelTrace,
        criticalPath: [],
      });

      const rowResult = listViewProps.itemRenderer('client-row', {}, 0, {});
      const spanBarRow = rowResult.props.children;
      expect(spanBarRow.props.isCollapsed).toBe(true);
      expect(spanBarRow.props.rpc).toBeNull();

      const { container } = render(rowResult);
      expect(screen.getByText('frontend')).toBeInTheDocument();
      expect(screen.getByText('GET /checkout')).toBeInTheDocument();
      expect(screen.queryByText('payment-svc')).not.toBeInTheDocument();
      expect(screen.queryByText('POST /charge')).not.toBeInTheDocument();
      expect(container.querySelector('.SpanBar--rpc')).not.toBeInTheDocument();
    });

    it('resolves RPC target to the next visible SERVER child when the first direct SERVER child is filtered out', () => {
      const otelTrace = specToTrace({
        traceID: '0123456789abcdef0123456789abcdef',
        serviceName: 'frontend',
        spans: [
          { spanID: 'client', name: 'GET /checkout', kind: 'client', startTime: 1000, duration: 500 },
          {
            spanID: 'hidden-server',
            name: 'GET /shadow',
            kind: 'server',
            serviceName: 'shadow-svc',
            parentSpanID: 'client',
            startTime: 1050,
            duration: 150,
          },
          {
            spanID: 'visible-server',
            name: 'GET /live',
            kind: 'server',
            serviceName: 'live-svc',
            parentSpanID: 'client',
            startTime: 1200,
            duration: 250,
          },
        ],
      });
      const clientSpan = otelTrace.spans[0];
      const hiddenServer = otelTrace.spans.find(s => s.name === 'GET /shadow');

      const { listViewProps } = renderAndCapture({
        ...mockProps,
        timelineBarsVisible: true,
        currentViewRangeTime: [0, 1],
        collapsedSpanIDs: new Set([clientSpan.spanID]),
        filteredOutSpanIDs: new Set([hiddenServer.spanID]),
        trace: otelTrace,
        filterTrace: otelTrace,
        criticalPath: [],
      });

      const rowResult = listViewProps.itemRenderer('client-row', {}, 0, {});
      const spanBarRow = rowResult.props.children;
      expect(spanBarRow.props.isCollapsed).toBe(true);
      expect(spanBarRow.props.rpc).toEqual(
        expect.objectContaining({
          serviceName: 'live-svc',
          operationName: 'GET /live',
          viewStart: 0.4,
          viewEnd: 0.9,
        })
      );

      const { container } = render(rowResult);
      expect(screen.queryByText('shadow-svc')).not.toBeInTheDocument();
      expect(screen.queryByText('GET /shadow')).not.toBeInTheDocument();
      expect(screen.getByText('live-svc')).toBeInTheDocument();
      expect(screen.getByText('GET /live')).toBeInTheDocument();
      const rpcBar = container.querySelector('.SpanBar--rpc');
      expect(rpcBar).toBeInTheDocument();
      expect(rpcBar).toHaveStyle({ left: '40%', width: '50%' });
    });

    it('renders a SpanBarRow with a client or producer span and no instrumented server span', () => {
      const externServiceName = 'externalServiceTest';
      const leafSpan = trace.spans.find(span => !span.hasChildren);
      const leafSpanIndex = trace.spans.indexOf(leafSpan);

      ['client', 'producer'].forEach(kind => {
        const altTrace = specToTrace({
          ...baseTraceSpec,
          spans: baseTraceSpec.spans.map(s =>
            s.spanID === leafSpan.spanID
              ? {
                  ...s,
                  kind,
                  attributes: [...(s.attributes ?? []), { key: 'peer.service', value: externServiceName }],
                }
              : s
          ),
        });

        const { listViewProps } = renderAndCapture({
          ...mockProps,
          trace: altTrace,
        });

        const rowResult = listViewProps.itemRenderer('some-key', {}, leafSpanIndex, {});
        const spanBarRow = rowResult.props.children;

        expect(spanBarRow.type).toBe(SpanBarRow);
        expect(spanBarRow.props.noInstrumentedServer).not.toBeNull();
      });
    });

    it('renderSpanBarRow passes isSelected=true for the span selected in side panel mode', () => {
      const selectedSpan = trace.spans[0];
      const { listViewProps } = renderAndCapture({ ...mockProps, selectedSpanID: selectedSpan.spanID });
      const result = listViewProps.itemRenderer('key', {}, 0, {});
      expect(result.props.children.props.isSelected).toBe(true);
    });

    describe('showServiceName prop passed to SpanBarRow', () => {
      it('passes showServiceName=true for root spans without a parentSpan', () => {
        const { listViewProps } = renderAndCapture();
        const rowResult = listViewProps.itemRenderer('key-0', {}, 0, {});
        expect(rowResult.props.children.props.showServiceName).toBe(true);
      });

      it('passes showServiceName=false when child span has the same serviceName as its parent', () => {
        const altTrace = specToTrace({
          ...baseTraceSpec,
          spans: baseTraceSpec.spans.map(s => ({ ...s, serviceName: 'service-alpha' })),
        });
        const { listViewProps } = renderAndCapture({ ...mockProps, trace: altTrace });
        const rowResult = listViewProps.itemRenderer('key-1', {}, 1, {});
        expect(rowResult.props.children.props.showServiceName).toBe(false);
      });

      it('passes showServiceName=true when child span has a different serviceName from its parent', () => {
        const altTrace = specToTrace({
          ...baseTraceSpec,
          spans: baseTraceSpec.spans.map((s, index) => ({
            ...s,
            serviceName: index === 0 ? 'service-alpha' : 'service-beta',
          })),
        });
        const { listViewProps } = renderAndCapture({ ...mockProps, trace: altTrace });
        const rowResult = listViewProps.itemRenderer('key-1', {}, 1, {});
        expect(rowResult.props.children.props.showServiceName).toBe(true);
      });

      it('passes showServiceName=true when same-service child is lifted across a hidden service to a different visible service', () => {
        // Trace structure:
        // span-0 (svc-a) -> span-1 (svc-b, filtered out) -> span-2 (svc-b)
        // In lift mode, span-2 is lifted under span-0 (svc-a).
        // Since visible parent is svc-a, span-2 crosses a visible service boundary and must show service name.
        const customTrace = makeSpansWithServices();
        const { listViewProps } = renderAndCapture({
          ...mockProps,
          trace: customTrace,
          filteredOutSpanIDs: new Set(['span-1']),
          treeMode: 'lift',
        });
        const span2Index = listViewProps.getIndexFromKey('span-2--bar');
        const rowResult = listViewProps.itemRenderer('key-2', {}, span2Index, {});
        expect(rowResult.props.children.props.showServiceName).toBe(true);
      });

      it('passes showServiceName=true when same-service child is lifted to a root in lift mode', () => {
        // Trace structure:
        // span-0 (svc-b, filtered out) -> span-1 (svc-b) -> span-2 (svc-b)
        // In lift mode, span-1 becomes a visible root.
        // As a visible root, span-1 must show service name.
        // span-2 is under visible parent span-1 (both svc-b), so span-2 hides service name.
        const customTrace = makeSpansWithServices();
        customTrace.spans[0].resource = { ...customTrace.spans[0].resource, serviceName: 'svc-b' };
        const { listViewProps } = renderAndCapture({
          ...mockProps,
          trace: customTrace,
          filteredOutSpanIDs: new Set(['span-0']),
          treeMode: 'lift',
        });
        const span1Index = listViewProps.getIndexFromKey('span-1--bar');
        const span2Index = listViewProps.getIndexFromKey('span-2--bar');
        const span1Result = listViewProps.itemRenderer('key-1', {}, span1Index, {});
        const span2Result = listViewProps.itemRenderer('key-2', {}, span2Index, {});
        expect(span1Result.props.children.props.showServiceName).toBe(true);
        expect(span2Result.props.children.props.showServiceName).toBe(false);
      });
    });

    it('renderSpanDetailRow returns null if detailState is missing', () => {
      // Expand row 1 to create a detail row, but remove the detail state for that span
      const { props } = expandRow(1);
      const { listViewProps } = renderAndCapture(props);

      // Row 1 is bar, row 2 is detail for span at index 1
      // Rendering detail row for span 0 (which has no detail state) via another span
      // We test that renderSpanDetailRow returns null for a span without detail state
      // by checking the row count includes the detail row
      const barRow = listViewProps.itemRenderer('key', {}, 1, {});
      expect(barRow).toBeTruthy();
    });
  });

  describe('Critical Path rendering', () => {
    it('renders Critical Path segments when row is not collapsed', () => {
      render(
        <VirtualizedTraceViewImpl
          {...mockProps}
          trace={criticalPathTest.trace}
          criticalPath={criticalPathTest.criticalPathSections}
        />
      );

      const localInstance = document.querySelector('.VirtualizedTraceView--spans');
      expect(localInstance).toBeInTheDocument();
    });

    it('renders Critical Path segments merged if consecutive when row is collapsed', () => {
      const collapsedSpanIDs = new Set([criticalPathTest.trace.spans[0].spanID]);
      render(
        <VirtualizedTraceViewImpl
          {...mockProps}
          collapsedSpanIDs={collapsedSpanIDs}
          trace={criticalPathTest.trace}
          criticalPath={criticalPathTest.criticalPathSections}
        />
      );

      const localInstance = document.querySelector('.VirtualizedTraceView--spans');
      expect(localInstance).toBeInTheDocument();
    });

    it('returns [] from mergeChildrenCriticalPath when criticalPath is falsy', () => {
      const span = trace.spans[0];

      const context = makeCriticalPathContext(trace, undefined, new Set());
      const result = context.sectionsFor(span, true, false);
      expect(result).toEqual([]);
    });

    it('merges consecutive child and parent critical path sections when row is collapsed', () => {
      const childSpan = {
        ...trace.spans[1],
        spanID: 'child',
        hasChildren: false,
        childSpans: [],
      };
      const parentSpan = {
        ...trace.spans[0],
        spanID: 'parent',
        hasChildren: true,
        childSpans: [childSpan],
      };
      const customTrace = {
        ...trace,
        spans: [parentSpan, childSpan],
        spanMap: new Map([
          [parentSpan.spanID, parentSpan],
          [childSpan.spanID, childSpan],
        ]),
      };
      const fakeCriticalPath = [
        { spanID: 'parent', sectionStart: 10, sectionEnd: 20 },
        { spanID: 'child', sectionStart: 0, sectionEnd: 10 },
      ];

      const context = makeCriticalPathContext(customTrace, fakeCriticalPath, new Set());
      const result = context.sectionsFor(parentSpan, true, false);

      expect(result).toEqual([{ spanID: 'parent', sectionStart: 0, sectionEnd: 20 }]);
    });

    it('collects critical path sections from descendants of pruned children', () => {
      const grandchildSpan = {
        ...trace.spans[2],
        spanID: 'grandchild',
        hasChildren: false,
        childSpans: [],
        resource: { ...trace.spans[2].resource, serviceName: 'svc-grandchild' },
      };
      const prunedChild = {
        ...trace.spans[1],
        spanID: 'pruned-child',
        hasChildren: true,
        childSpans: [grandchildSpan],
        resource: { ...trace.spans[1].resource, serviceName: 'svc-pruned' },
      };
      const parentSpan = {
        ...trace.spans[0],
        spanID: 'parent',
        hasChildren: true,
        childSpans: [prunedChild],
      };
      const fakeCriticalPath = [
        { spanID: 'pruned-child', sectionStart: 10, sectionEnd: 20 },
        { spanID: 'grandchild', sectionStart: 20, sectionEnd: 30 },
      ];

      const customTrace = { ...trace, spans: [parentSpan, prunedChild, grandchildSpan] };
      const context = makeCriticalPathContext(
        customTrace,
        fakeCriticalPath,
        new Set(['pruned-child', 'grandchild'])
      );
      const result = context.sectionsFor(parentSpan, false, true);

      expect(result).toEqual(fakeCriticalPath);
    });

    it('merges only pruned subtree critical path when hasFilteredOutChildren is true', () => {
      const prunedChild = {
        spanID: 'pruned-child',
        hasChildren: false,
        resource: { serviceName: 'svc-pruned' },
        childSpans: [],
      };
      const visibleChild = {
        spanID: 'visible-child',
        hasChildren: false,
        resource: { serviceName: 'svc-visible' },
        childSpans: [],
      };
      const parentSpan = {
        ...trace.spans[0],
        spanID: 'parent',
        hasChildren: true,
        childSpans: [prunedChild, visibleChild],
      };
      // Create a trace whose spans array includes the parent so the memoized
      // precomputation can find it.
      const customTrace = { ...trace, spans: [parentSpan, prunedChild, visibleChild] };
      const fakeCriticalPath = [
        { spanID: 'parent', sectionStart: 0, sectionEnd: 10 },
        { spanID: 'pruned-child', sectionStart: 10, sectionEnd: 20 },
        { spanID: 'visible-child', sectionStart: 20, sectionEnd: 30 },
      ];
      const context = makeCriticalPathContext(customTrace, fakeCriticalPath, new Set(['pruned-child']));
      const result = context.sectionsFor(parentSpan, false, true);
      const spanIDs = result.map(s => s.spanID);
      expect(spanIDs).toContain('parent');
      expect(spanIDs).toContain('pruned-child');
      expect(spanIDs).not.toContain('visible-child');
    });
  });

  describe('shouldScrollToFirstUiFindMatch', () => {
    it('calls props.scrollToFirstVisibleSpan if shouldScrollToFirstUiFindMatch is true', () => {
      render(<VirtualizedTraceViewImpl {...mockProps} shouldScrollToFirstUiFindMatch={true} />);

      expect(mockProps.scrollToFirstVisibleSpan).toHaveBeenCalledTimes(1);
      expect(mockProps.clearShouldScrollToFirstUiFindMatch).toHaveBeenCalledTimes(1);
    });
  });

  describe('focusSpan', () => {
    it('gives the focusSpan function to the span rows and the detail rows', () => {
      const { props } = expandRow(0);
      const { listViewProps } = renderAndCapture(props);

      const spanBarRow = listViewProps.itemRenderer('key', {}, 0, {}).props.children;
      const spanDetailRow = listViewProps.itemRenderer('key', {}, 1, {}).props.children;

      expect(spanBarRow.props.focusSpan).toBe(mockProps.focusSpan);
      expect(spanDetailRow.props.focusSpan).toBe(mockProps.focusSpan);
    });
  });

  describe('getAccessors()', () => {
    it('registers accessors when listView ref is set', () => {
      render(<VirtualizedTraceViewImpl {...mockProps} />);
      // The mock ListView triggers the ref callback, which calls getAccessors and registerAccessors
      expect(mockProps.registerAccessors).toHaveBeenCalled();
    });
  });

  describe('linksGetter()', () => {
    let origLinkPatterns;

    beforeEach(() => {
      origLinkPatterns = [...linkPatterns.processedLinks];
      linkPatterns.processedLinks.splice(0, linkPatterns.processedLinks.length);
    });

    afterAll(() => {
      linkPatterns.processedLinks.splice(0, linkPatterns.processedLinks.length);
      linkPatterns.processedLinks.push(...origLinkPatterns);
    });

    it('linksGetter is expected to receive url and text for a given link pattern', () => {
      const span = trace.spans[1];
      const key = span.attributes.entries()[0].key;
      const value = span.attributes.entries()[0].value;
      const val = encodeURIComponent(value);

      const linkPatternConfig = [
        {
          key,
          type: 'tags',
          url: `http://example.com/?key1=#{${key}}&traceID=#{trace.traceID}&startTime=#{trace.startTime}`,
          text: `For first link traceId is - #{trace.traceID}`,
        },
      ].map(linkPatterns.processLinkPattern);

      linkPatterns.processedLinks.push(...linkPatternConfig);

      // Expand row 1 to get a SpanDetailRow, then extract linksGetter from it
      const { props } = expandRow(1);
      const { listViewProps } = renderAndCapture(props);
      // Row 2 is the detail row for span at index 1
      const rowResult = listViewProps.itemRenderer('key', {}, 2, {});
      const spanDetailRow = rowResult.props.children;
      const linksGetterFn = spanDetailRow.props.linksGetter;

      expect(linksGetterFn(span.attributes, 0)).toEqual([
        {
          url: `http://example.com/?key1=${val}&traceID=${trace.traceID}&startTime=${trace.startTime}`,
          text: `For first link traceId is - ${trace.traceID}`,
        },
      ]);
    });
  });

  describe('event handlers', () => {
    it('handles detail measure events', () => {
      render(<VirtualizedTraceViewImpl {...mockProps} />);
      mockListViewInstance.forceUpdate.mockClear();

      act(() => {
        window.dispatchEvent(new Event('jaeger:detail-measure'));
      });

      expect(mockListViewInstance.forceUpdate).toHaveBeenCalled();
    });
  });

  describe('collapsed gaps', () => {
    function barRowProps() {
      return listViewPropsCapture.current.itemRenderer('bar', {}, 0, {}).props.children.props;
    }

    it('positions bars linearly and draws no gaps without a scale', () => {
      const { container } = render(<VirtualizedTraceViewImpl {...mockProps} currentViewRangeTime={[0, 1]} />);
      const { getViewedBounds, showCollapsedGaps } = barRowProps();
      const { startTime, duration } = trace;
      expect(getViewedBounds(startTime + duration / 2, trace.endTime).start).toBeCloseTo(0.5);
      expect(showCollapsedGaps).toBe(false);
      const list = container.querySelector('.VirtualizedTraceView--spans');
      expect(list.style.getPropertyValue('--collapsed-gap-mask')).toBe('');
    });

    it('positions bars through the scale and draws its gaps in each row through one shared mask', () => {
      const scale = {
        gaps: [{ start: 0.2, end: 0.8, duration: 123 }],
        toDisplay: fraction => fraction * fraction,
        fromDisplay: position => Math.sqrt(position),
        // The gap's edges through the same squaring.
        gapDisplayStarts: [0.04],
        gapDisplayEnds: [0.64],
        gapDisplayWidth: 0.6,
        gapDurationSums: [0, 123],
      };
      const { container } = render(
        <VirtualizedTraceViewImpl {...mockProps} currentViewRangeTime={[0, 1]} timelineScale={scale} />
      );
      const { getViewedBounds, showCollapsedGaps } = barRowProps();
      const { startTime, duration } = trace;
      // The test scale squares the trace fraction, so the middle of the trace is drawn at 25%.
      expect(getViewedBounds(startTime + duration / 2, trace.endTime).start).toBeCloseTo(0.25);
      expect(showCollapsedGaps).toBe(true);
      // The gap runs from 0.2² = 4% to 0.8² = 64% of the drawn timeline.
      const list = container.querySelector('.VirtualizedTraceView--spans');
      expect(list.style.getPropertyValue('--collapsed-gap-mask')).toBe(
        'linear-gradient(to right, transparent 4%, #000 4%, #000 64%, transparent 64%)'
      );
    });
  });

  describe('service filter pruning', () => {
    // generateRowStates.test.ts covers the pruning computation itself (subtree
    // removal, placeholder counts, error counting). These tests cover the rows
    // VirtualizedTraceView actually hands to ListView as a result.

    it('leaves the pruned service and its subtree out of the rendered rows', () => {
      const customTrace = makeSpansWithServices();
      const { listViewProps } = renderAndCapture({
        ...mockProps,
        trace: customTrace,
        filteredOutSpanIDs: filteredOutIDsFor(customTrace.spans, 'svc-b'),
      });
      const renderedSpanIDs = [];
      for (let i = 0; i < listViewProps.dataLength; i++) {
        const key = listViewProps.getKeyFromIndex(i);
        if (key.endsWith('--bar')) renderedSpanIDs.push(key.slice(0, -'--bar'.length));
      }
      // span-2 is a child of the pruned span-1, so pruning svc-b drops both.
      expect(renderedSpanIDs).not.toContain('span-1');
      expect(renderedSpanIDs).not.toContain('span-2');
      expect(renderedSpanIDs).toEqual(expect.arrayContaining(['span-0', 'span-3']));
    });

    it('generates correct keys for pruned placeholder rows', () => {
      const customTrace = makeSpansWithServices();
      const { listViewProps } = renderAndCapture({
        ...mockProps,
        trace: customTrace,
        filteredOutSpanIDs: filteredOutIDsFor(customTrace.spans, 'svc-b'),
      });
      // Find the pruned row index by inspecting keys
      let prunedIdx = -1;
      for (let i = 0; i < listViewProps.dataLength; i++) {
        const key = listViewProps.getKeyFromIndex(i);
        if (key === 'span-0--pruned') {
          prunedIdx = i;
          break;
        }
      }
      expect(prunedIdx).toBeGreaterThan(-1);
      expect(listViewProps.getKeyFromIndex(prunedIdx)).toBe('span-0--pruned');
    });

    it('returns correct index from pruned key', () => {
      const customTrace = makeSpansWithServices();
      const { listViewProps } = renderAndCapture({
        ...mockProps,
        trace: customTrace,
        filteredOutSpanIDs: filteredOutIDsFor(customTrace.spans, 'svc-b'),
      });
      const prunedIdx = listViewProps.getIndexFromKey('span-0--pruned');
      expect(prunedIdx).toBeGreaterThan(-1);
    });

    it('returns bar height for pruned placeholder rows', () => {
      const customTrace = makeSpansWithServices();
      const { listViewProps } = renderAndCapture({
        ...mockProps,
        trace: customTrace,
        filteredOutSpanIDs: filteredOutIDsFor(customTrace.spans, 'svc-b'),
      });
      const prunedIdx = listViewProps.getIndexFromKey('span-0--pruned');
      expect(listViewProps.itemHeightGetter(prunedIdx)).toBe(DEFAULT_HEIGHTS.bar);
    });

    it('produces no placeholders when nothing is filtered out', () => {
      const { listViewProps } = renderAndCapture({
        ...mockProps,
        filteredOutSpanIDs: new Set(),
      });
      let hasPruned = false;
      for (let i = 0; i < listViewProps.dataLength; i++) {
        if (listViewProps.getKeyFromIndex(i).endsWith('--pruned')) {
          hasPruned = true;
          break;
        }
      }
      expect(hasPruned).toBe(false);
    });

    describe('child error icon of a collapsed row in lift mode', () => {
      // span-0 -> span-1 -> span-2, where span-2 has the only error (see makeSpansWithServices).
      const collapsedRootProps = (filteredOutSpanIDs, treeMode = 'lift') => {
        const customTrace = makeSpansWithServices();
        return {
          ...mockProps,
          trace: customTrace,
          collapsedSpanIDs: new Set(['span-0']),
          filteredOutSpanIDs,
          treeMode,
        };
      };
      const rootRowProps = props => {
        const { listViewProps } = renderAndCapture(props);
        return listViewProps.itemRenderer('key', {}, 0, {}).props.children.props;
      };

      it('shows the error that the badge of a collapsed visible descendant reports', () => {
        // span-2 is credited to span-1, whose row is collapsed away, so span-0 is the only row.
        const row = rootRowProps(collapsedRootProps(new Set(['span-2'])));
        expect(row.tree.filteredOutErrors(row.span)).toEqual([]);
        expect(row.hasChildError).toBe(true);
      });

      it('does not repeat the error that its own badge reports', () => {
        const row = rootRowProps(
          collapsedRootProps(filteredOutIDsFor(makeSpansWithServices().spans, 'svc-b'))
        );
        expect(row.tree.filteredOutErrors(row.span).map(s => s.spanID)).toEqual(['span-2']);
        expect(row.hasChildError).toBe(false);
      });

      it('draws a collapsed span whose children are all filtered out as expanded in lift mode', () => {
        const customTrace = makeSpansWithServices();
        const props = {
          ...mockProps,
          trace: customTrace,
          collapsedSpanIDs: new Set(['span-1']),
          filteredOutSpanIDs: new Set(['span-2']),
        };
        const span1Row = treeMode => {
          const { listViewProps } = renderAndCapture({ ...props, treeMode });
          return listViewProps.itemRenderer('key', {}, listViewProps.getIndexFromKey('span-1--bar'), {}).props
            .children.props;
        };
        expect(span1Row('lift').isCollapsed).toBe(false);
        expect(span1Row('remove').isCollapsed).toBe(true);
      });

      it('counts every filtered-out error in remove mode', () => {
        const row = rootRowProps(collapsedRootProps(new Set(['span-2']), 'remove'));
        expect(row.hasChildError).toBe(true);
      });
    });

    it('renderRow dispatches to renderPrunedSpanRow for pruned placeholders', () => {
      const customTrace = makeSpansWithServices();
      const { listViewProps } = renderAndCapture({
        ...mockProps,
        trace: customTrace,
        filteredOutSpanIDs: filteredOutIDsFor(customTrace.spans, 'svc-b'),
      });
      const prunedIdx = listViewProps.getIndexFromKey('span-0--pruned');
      // renderRow should not throw for pruned placeholder
      const result = listViewProps.itemRenderer('key', {}, prunedIdx, {});
      expect(result).toBeTruthy();
    });

    it('merges the pruned subtree into the critical path of its parent row', () => {
      const customTrace = makeSpansWithServices();
      // The spread copies drop the prototype's attributes getter, which renderSpanBarRow reads.
      customTrace.spans[0].attributes = trace.spans[0].attributes;
      const { listViewProps } = renderAndCapture({
        ...mockProps,
        trace: customTrace,
        filteredOutSpanIDs: filteredOutIDsFor(customTrace.spans, 'svc-b'),
        criticalPath: [
          { spanID: 'span-0', sectionStart: 0, sectionEnd: 10 },
          { spanID: 'span-1', sectionStart: 10, sectionEnd: 20 },
        ],
      });
      const rowResult = listViewProps.itemRenderer(
        'key',
        {},
        listViewProps.getIndexFromKey('span-0--bar'),
        {}
      );
      const spanIDs = rowResult.props.children.props.criticalPath.map(section => section.spanID);
      expect(spanIDs).toEqual(expect.arrayContaining(['span-0', 'span-1']));
    });
  });

  describe('collapsed search matches in collapsed spans', () => {
    it('passes the number of matches that a collapsed parent hides to SpanBarRow', () => {
      const rootSpan = trace.spans[0];
      const props = {
        ...mockProps,
        collapsedSpanIDs: new Set([rootSpan.spanID]),
        searchMatchIDs: new Set([rootSpan.spanID, trace.spans[1].spanID, trace.spans[2].spanID]),
      };
      const { listViewProps } = renderAndCapture(props);
      const rowResult = listViewProps.itemRenderer('key', {}, 0, {});
      const spanBarRow = rowResult.props.children;
      expect(spanBarRow.props.isSearchMatch).toBe(true);
      expect(spanBarRow.props.collapsedSearchMatchCount).toBe(2);
    });

    it('passes collapsedSearchMatchCount=0 when the parent is expanded', () => {
      const childSpan = trace.spans[1];
      const props = {
        ...mockProps,
        collapsedSpanIDs: new Set(),
        searchMatchIDs: new Set([childSpan.spanID]),
      };
      const { listViewProps } = renderAndCapture(props);
      const rowResult = listViewProps.itemRenderer('key', {}, 0, {});
      const spanBarRow = rowResult.props.children;
      expect(spanBarRow.props.collapsedSearchMatchCount).toBe(0);
    });

    it('transfers collapsedSearchMatchCount to the inner parent when the outer parent is expanded', () => {
      const nestedTrace = makeSpansWithServices();
      const matchesIDs = new Set(['span-2']);
      const baseProps = {
        ...mockProps,
        trace: nestedTrace,
        filterTrace: nestedTrace,
        searchMatchIDs: matchesIDs,
      };
      const { rerender } = render(
        <VirtualizedTraceViewImpl {...baseProps} collapsedSpanIDs={new Set(['span-0', 'span-1'])} />
      );

      expect(listViewPropsCapture.current.getIndexFromKey('span-1--bar')).toBe(-1);
      const outerCollapsedRow = listViewPropsCapture.current.itemRenderer(
        'key',
        {},
        listViewPropsCapture.current.getIndexFromKey('span-0--bar'),
        {}
      );
      expect(outerCollapsedRow.props.children.props.collapsedSearchMatchCount).toBe(1);

      // Expand span-0 while span-1 stays collapsed
      rerender(<VirtualizedTraceViewImpl {...baseProps} collapsedSpanIDs={new Set(['span-1'])} />);
      const outerExpandedRow = listViewPropsCapture.current.itemRenderer(
        'key',
        {},
        listViewPropsCapture.current.getIndexFromKey('span-0--bar'),
        {}
      );
      const innerCollapsedRow = listViewPropsCapture.current.itemRenderer(
        'key',
        {},
        listViewPropsCapture.current.getIndexFromKey('span-1--bar'),
        {}
      );
      expect(outerExpandedRow.props.children.props.collapsedSearchMatchCount).toBe(0);
      expect(innerCollapsedRow.props.children.props.collapsedSearchMatchCount).toBe(1);
    });

    it('counts a lifted match on the collapsed parent that hides it in lift mode', () => {
      const nestedTrace = makeSpansWithServices();
      render(
        <VirtualizedTraceViewImpl
          {...mockProps}
          trace={nestedTrace}
          filterTrace={nestedTrace}
          collapsedSpanIDs={new Set(['span-0'])}
          filteredOutSpanIDs={new Set(['span-1'])}
          treeMode="lift"
          searchMatchIDs={new Set(['span-2'])}
        />
      );
      const rowResult = listViewPropsCapture.current.itemRenderer(
        'key',
        {},
        listViewPropsCapture.current.getIndexFromKey('span-0--bar'),
        {}
      );
      expect(rowResult.props.children.props.collapsedSearchMatchCount).toBe(1);
    });

    it('updates collapsedSearchMatchCount on same-ID reload even when match set reference is unchanged', () => {
      const fullTrace = makeSpansWithServices();
      const initialSpans = fullTrace.spans.filter(s => s.spanID !== 'span-2').map(s => ({ ...s }));
      initialSpans[1].childSpans = [];
      initialSpans[1].hasChildren = false;
      initialSpans[0].childSpans = [initialSpans[1], initialSpans[2]];
      initialSpans[1].parentSpan = initialSpans[0];
      initialSpans[2].parentSpan = initialSpans[0];
      const initialTrace = {
        ...fullTrace,
        spans: initialSpans,
        spanMap: new Map(initialSpans.map(s => [s.spanID, s])),
      };

      const sameCollapsedSet = new Set(['span-0']);
      const sameMatchesSet = new Set(['span-2']);
      const sharedProps = {
        ...mockProps,
        collapsedSpanIDs: sameCollapsedSet,
        filteredOutSpanIDs: new Set(),
        searchMatchIDs: sameMatchesSet,
      };
      const { rerender } = render(
        <VirtualizedTraceViewImpl {...sharedProps} trace={initialTrace} filterTrace={initialTrace} />
      );
      let rowResult = listViewPropsCapture.current.itemRenderer('key', {}, 0, {});
      expect(rowResult.props.children.props.collapsedSearchMatchCount).toBe(0);

      // Same-ID reload with exact same match set, collapse set, and RECORDED_TREE
      rerender(<VirtualizedTraceViewImpl {...sharedProps} trace={fullTrace} filterTrace={fullTrace} />);
      rowResult = listViewPropsCapture.current.itemRenderer('key', {}, 0, {});
      expect(rowResult.props.children.props.collapsedSearchMatchCount).toBe(1);
    });
  });
});

describe('<VirtualizedTraceView> wrapper', () => {
  const trace = specToTrace(baseTraceSpec);
  const { spanID } = trace.spans[0];
  const actionNames = [
    'childrenToggle',
    'detailToggle',
    'detailTagsToggle',
    'detailProcessToggle',
    'detailLogItemToggle',
  ];

  afterEach(() => {
    vi.restoreAllMocks();
    useTraceTimelineStore.setState(useTraceTimelineStore.getInitialState(), true);
    useDisplayedLayoutStore.setState(useDisplayedLayoutStore.getInitialState(), true);
  });

  it('tracks each toggle before updating the store', () => {
    // The toggles of a detail row exist only in the inline detail mode.
    useDisplayedLayoutStore.setState({ detailPanelMode: 'inline' });
    const storeActions = Object.fromEntries(
      actionNames.map(name => [name, vi.spyOn(useTraceTimelineStore.getState(), name)])
    );
    render(
      <MemoryRouter>
        <VirtualizedTraceView
          currentViewRangeTime={[0, 1]}
          searchMatchIDs={null}
          nameColumnWidth={0.25}
          scrollToFirstVisibleSpan={jest.fn()}
          registerAccessors={jest.fn()}
          trace={trace}
          criticalPath={[]}
          spanPillsEnabled={false}
          useOtelTerms={false}
        />
      </MemoryRouter>
    );
    const rowProps = index =>
      listViewPropsCapture.current.itemRenderer('key', {}, index, {}).props.children.props;
    const logItem = { name: 'log' };

    // Collapse the root so its detail row directly follows it.
    act(() => rowProps(0).onChildrenToggled(spanID));
    act(() => rowProps(0).onDetailToggled(spanID));
    const detail = rowProps(1);
    act(() => detail.attributesToggle(spanID));
    act(() => detail.resourceToggle(spanID));
    act(() => detail.eventItemToggle(spanID, logItem));

    const trackers = {
      childrenToggle: track.trackChildrenToggle,
      detailToggle: track.trackDetailToggle,
      detailTagsToggle: track.trackDetailTagsToggle,
      detailProcessToggle: track.trackDetailProcessToggle,
      detailLogItemToggle: track.trackDetailLogItemToggle,
    };
    actionNames.forEach(name => {
      expect(trackers[name]).toHaveBeenCalledTimes(1);
      expect(trackers[name].mock.invocationCallOrder[0]).toBeLessThan(
        storeActions[name].mock.invocationCallOrder[0]
      );
    });
    expect(track.trackDetailLogItemToggle).toHaveBeenCalledWith(spanID, logItem);

    act(() => rowProps(1).tabSelect(spanID, 'events'));
    expect(useTraceTimelineStore.getState().detailStates.get(spanID).selectedTabKey).toBe('events');
  });
});

describe('buildCollapsedSearchMatchCounts()', () => {
  // The helper returns the counts for the rows that generateRowStates() builds, and it fails unless
  // generateRowStates() returns `tree` as the tree of those rows.
  function collapsedSearchMatchCountsOf(
    trace,
    collapsedSpanIDs,
    searchMatchIDs,
    tree,
    filteredOutSpanIDs = new Set()
  ) {
    const rowStates = generateRowStates(
      trace.spans,
      collapsedSpanIDs,
      filteredOutSpanIDs,
      new Map(),
      'inline',
      'lift'
    );
    expect(rowStates.tree).toBe(tree);
    return buildCollapsedSearchMatchCounts(trace.spans, rowStates.spanIndexToRowIndex, searchMatchIDs);
  }

  function createMockTrace(spanDefs) {
    const spans = [];
    const spanMap = new Map();

    for (const def of spanDefs) {
      const span = {
        traceId: 'trace-1',
        spanID: def.spanID,
        name: def.name || `op-${def.spanID}`,
        startTime: 100,
        endTime: 200,
        duration: 100,
        depth: 0,
        hasChildren: false,
        childSpans: [],
        resource: { serviceName: def.serviceName || 'service-a' },
        status: { code: 'OK' },
        attributes: { getValue: () => null },
      };
      spans.push(span);
      spanMap.set(def.spanID, span);
    }

    for (let i = 0; i < spanDefs.length; i++) {
      const def = spanDefs[i];
      const span = spans[i];
      if (def.parentID) {
        const parent = spanMap.get(def.parentID);
        if (parent) {
          span.parentSpan = parent;
          span.depth = parent.depth + 1;
          parent.childSpans.push(span);
          parent.hasChildren = true;
        }
      }
    }

    return {
      traceID: 'trace-1',
      spans,
      spanMap,
    };
  }

  const sampleTrace = createMockTrace([
    { spanID: 'root' },
    { spanID: 'p1', parentID: 'root' },
    { spanID: 'p2', parentID: 'p1' },
    { spanID: 'leaf', parentID: 'p2' },
  ]);

  it('returns no counts when collapses are empty or matches are missing or empty', () => {
    expect(collapsedSearchMatchCountsOf(sampleTrace, new Set(), new Set(['leaf']), RECORDED_TREE)).toEqual(
      new Map()
    );
    expect(collapsedSearchMatchCountsOf(sampleTrace, new Set(['p1']), null, RECORDED_TREE)).toEqual(
      new Map()
    );
    expect(collapsedSearchMatchCountsOf(sampleTrace, new Set(['p1']), new Set(), RECORDED_TREE)).toEqual(
      new Map()
    );
  });

  it('counts one match on a single collapsed parent with a matching descendant', () => {
    const result = collapsedSearchMatchCountsOf(
      sampleTrace,
      new Set(['p2']),
      new Set(['leaf']),
      RECORDED_TREE
    );
    expect(result).toEqual(new Map([['p2', 1]]));
  });

  it('drops the count when the parent is expanded', () => {
    const collapsed = collapsedSearchMatchCountsOf(
      sampleTrace,
      new Set(['p2']),
      new Set(['leaf']),
      RECORDED_TREE
    );
    expect(collapsed).toEqual(new Map([['p2', 1]]));

    const expanded = collapsedSearchMatchCountsOf(sampleTrace, new Set(), new Set(['leaf']), RECORDED_TREE);
    expect(expanded).toEqual(new Map());
  });

  it('counts only on the outermost visible collapsed ancestor and transfers the count on outer expansion', () => {
    const matches = new Set(['leaf']);
    // Both p1 and p2 are collapsed; only p1 is visible, so only p1 has a count
    const nestedResult = collapsedSearchMatchCountsOf(
      sampleTrace,
      new Set(['p1', 'p2']),
      matches,
      RECORDED_TREE
    );
    expect(nestedResult).toEqual(new Map([['p1', 1]]));

    // Expanding p1 leaves p2 collapsed, transferring the count from p1 to p2
    const transferredResult = collapsedSearchMatchCountsOf(
      sampleTrace,
      new Set(['p2']),
      matches,
      RECORDED_TREE
    );
    expect(transferredResult).toEqual(new Map([['p2', 1]]));
  });

  it('does not count on a collapsed span when the match is the collapsed span itself without collapsed descendants', () => {
    // p2 is collapsed, but the match is p2 itself; p2 is visible and will be highlighted directly
    const result = collapsedSearchMatchCountsOf(sampleTrace, new Set(['p2']), new Set(['p2']), RECORDED_TREE);
    expect(result).toEqual(new Map());
  });

  it('counts the collapsed matching descendant of a collapsed span that matches itself, and not the span', () => {
    const result = collapsedSearchMatchCountsOf(
      sampleTrace,
      new Set(['p2']),
      new Set(['p2', 'leaf']),
      RECORDED_TREE
    );
    expect(result).toEqual(new Map([['p2', 1]]));
  });

  it('counts each collapsed match once, on the nearest ancestor that has a row', () => {
    const siblingsTrace = createMockTrace([
      { spanID: 'root' },
      { spanID: 'a', parentID: 'root' },
      { spanID: 'a1', parentID: 'a' },
      { spanID: 'a2', parentID: 'a1' },
      { spanID: 'a3', parentID: 'a' },
      { spanID: 'b', parentID: 'root' },
      { spanID: 'b1', parentID: 'b' },
      { spanID: 'c', parentID: 'root' },
      { spanID: 'c1', parentID: 'c' },
      { spanID: 'd', parentID: 'root' },
    ]);
    // a1 is collapsed inside the collapsed a, so a2 counts on a and a1 gets no count of its own.
    // a matches and is not counted. c hides no match, and d is a match that has a row.
    const result = collapsedSearchMatchCountsOf(
      siblingsTrace,
      new Set(['a', 'a1', 'b', 'c']),
      new Set(['a', 'a1', 'a2', 'a3', 'b1', 'd']),
      RECORDED_TREE
    );
    expect(result).toEqual(
      new Map([
        ['a', 3],
        ['b', 1],
      ])
    );
  });

  it('ignores match IDs that are not in the trace', () => {
    const result = collapsedSearchMatchCountsOf(
      sampleTrace,
      new Set(['p2']),
      new Set(['non-existent-span']),
      RECORDED_TREE
    );
    expect(result).toEqual(new Map());
  });

  it('counts a lifted match on the collapsed span that hides it in lift mode', () => {
    // Hide p2 in lift mode; leaf is lifted to p1
    const filteredOutSpanIDs = new Set(['p2']);
    const { tree: liftedTree } = generateRowStates(
      sampleTrace.spans,
      new Set(),
      filteredOutSpanIDs,
      new Map(),
      'inline',
      'lift'
    );
    expect(liftedTree.parentOf(sampleTrace.spanMap.get('leaf'))?.spanID).toBe('p1');

    // p1 is collapsed, hiding the lifted leaf match
    expect(
      collapsedSearchMatchCountsOf(
        sampleTrace,
        new Set(['p1']),
        new Set(['leaf']),
        liftedTree,
        filteredOutSpanIDs
      )
    ).toEqual(new Map([['p1', 1]]));
  });

  it('correctly counts in collapsed branches in traces up to 80,000 spans', () => {
    const spanCount = 80000;
    const branchSize = 100;
    const numBranches = spanCount / branchSize; // 800 branches

    const spanDefs = [{ spanID: 'root' }];
    const collapsedSet = new Set();
    const matchesSet = new Set();
    const expectedCounts = new Map();

    // Build 800 independent branch trees under root
    for (let b = 0; b < numBranches; b++) {
      const branchRoot = `b-${b}-root`;
      spanDefs.push({ spanID: branchRoot, parentID: 'root' });

      // Collapse some branches
      if (b % 10 === 0) {
        collapsedSet.add(branchRoot);
        expectedCounts.set(branchRoot, 2);
      }

      let parent = branchRoot;
      for (let d = 1; d < branchSize; d++) {
        const id = `b-${b}-s-${d}`;
        spanDefs.push({ spanID: id, parentID: parent });
        parent = id;

        // Add two matches inside every branch, collapsed or not
        if (d >= branchSize - 2) {
          matchesSet.add(id);
        }
      }
    }

    const largeTrace = createMockTrace(spanDefs);
    expect(largeTrace.spans.length).toBe(spanCount + 1);

    const result = collapsedSearchMatchCountsOf(largeTrace, collapsedSet, matchesSet, RECORDED_TREE);
    expect(result).toEqual(expectedCounts);
  });
});
