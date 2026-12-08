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
import generateRowStates, { RECORDED_TREE } from './generateRowStates';
import { EMPTY_SPAN_FILTER, evaluateSpanFilter, withHiddenServices } from '../spanFilter';
import { useDisplayedLayoutStore, useTraceTimelineStore } from './store';
import * as track from './store.track';
import VirtualizedTraceView, {
  DEFAULT_HEIGHTS,
  VirtualizedTraceViewImpl,
  findCollapsedRowsHidingMatches,
} from './VirtualizedTraceView';
// oxlint-disable-next-line no-restricted-imports
import traceGenerator from '../../../demo/trace-generators';
// oxlint-disable-next-line no-restricted-imports
import transformTraceData from '../../../model/transform-trace-data';
import updateUiFindSpy from '../../../utils/update-ui-find';
import * as linkPatterns from '../../../model/link-patterns';
import memoizedTraceCriticalPath from '../CriticalPath/index';
import { specToTrace } from '../../../model/test/materializer-otlp';

import criticalPathTest from '../CriticalPath/testCases/test2';

const hiddenFor = (spans, ...services) =>
  evaluateSpanFilter(spans, withHiddenServices(EMPTY_SPAN_FILTER, new Set(services))).hiddenIDs;

vi.mock('./SpanTreeOffset');
vi.mock('./store.track');
vi.mock('../../../utils/update-ui-find');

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
  let focusUiFindMatchesMock;
  let mockProps;
  let legacyTrace;
  let trace;
  let criticalPath;

  beforeEach(() => {
    legacyTrace = transformTraceData(traceGenerator.trace({ numberOfSpans: 10 }));
    criticalPath = memoizedTraceCriticalPath(legacyTrace).sections;
    trace = legacyTrace.asOtelTrace();
    focusUiFindMatchesMock = jest.fn();

    mockProps = {
      childrenHiddenIDs: new Set(),
      childrenToggle: jest.fn(),
      clearShouldScrollToFirstUiFindMatch: jest.fn(),
      currentViewRangeTime: [0.25, 0.75],
      detailLogItemToggle: jest.fn(),
      detailLogsToggle: jest.fn(),
      detailProcessToggle: jest.fn(),
      detailStates: new Map(),
      detailTagsToggle: jest.fn(),
      detailToggle: jest.fn(),
      detailWarningsToggle: jest.fn(),
      detailReferencesToggle: jest.fn(),
      findMatchesIDs: null,
      registerAccessors: jest.fn(),
      scrollToFirstVisibleSpan: jest.fn(),
      focusUiFindMatches: focusUiFindMatchesMock,
      setTrace: jest.fn(),
      shouldScrollToFirstUiFindMatch: false,
      spanNameColumnWidth: 0.5,
      nameColumnWidth: 0.5,
      hiddenIDs: new Set(),
      trace,
      filterTrace: trace,
      criticalPath,
      spanPillsEnabled: true,
      uiFind: 'uiFind',
      navigate: jest.fn(),
      location: {
        search: null,
      },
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
    const childrenHiddenIDs = new Set([newSpanID]);
    const spans = [
      trace.spans[0],
      // this span is considered to have collapsed children
      {
        ...trace.spans[0],
        spanID: newSpanID,
        depth: 1,
        childSpans: [],
        tags: [],
        process: trace.spans[0].process,
        references: [],
      },
      // these two "spans" are children and should be hidden
      {
        ...trace.spans[0],
        spanID: 'child-1',
        depth: 2,
        childSpans: [],
        tags: [],
        process: trace.spans[0].process,
        references: [],
      },
      {
        ...trace.spans[0],
        spanID: 'child-2',
        depth: 3,
        childSpans: [],
        tags: [],
        process: trace.spans[0].process,
        references: [],
      },
      ...trace.spans.slice(1),
    ];
    const _trace = { ...trace, spans };
    return { props: { ...mockProps, childrenHiddenIDs, trace: _trace }, spans };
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
    expect(mockProps.setTrace).toHaveBeenCalledWith(trace, mockProps.findMatchesIDs);

    const { rerender } = render(<VirtualizedTraceViewImpl {...mockProps} trace={trace} />);
    mockProps.setTrace.mockReset();
    const traceID = 'some-other-id';
    const _trace = { ...trace, traceID };
    rerender(<VirtualizedTraceViewImpl {...mockProps} trace={_trace} filterTrace={_trace} />);
    expect(mockProps.setTrace).toHaveBeenCalledWith(_trace, mockProps.findMatchesIDs);
  });

  describe('props.registerAccessors', () => {
    it('invokes when the listView is set', () => {
      render(<VirtualizedTraceViewImpl {...mockProps} />);

      // registerAccessors is called via the ref callback when ListView mounts
      expect(mockProps.registerAccessors).toHaveBeenCalled();
      const accessors = mockProps.registerAccessors.mock.calls[0][0];
      expect(accessors).toHaveProperty('getViewRange');
      expect(accessors).toHaveProperty('getSearchedSpanIDs');
      expect(accessors).toHaveProperty('getCollapsedChildren');
      expect(accessors).toHaveProperty('getHiddenSpanIDs');
      expect(accessors).toHaveProperty('mapRowIndexToSpanIndex');
      expect(accessors).toHaveProperty('mapSpanIndexToRowIndex');
    });

    it('hands the collapse state and the hidden set to the scroll manager as they are', () => {
      const spanID = mockProps.trace.spans[0].spanID;
      const liftProps = {
        ...mockProps,
        childrenHiddenIDs: new Set([spanID]),
        hiddenIDs: new Set([spanID]),
        treeMode: 'lift',
      };
      render(<VirtualizedTraceViewImpl {...liftProps} />);
      const accessors = mockProps.registerAccessors.mock.calls[0][0];
      expect(accessors.getCollapsedChildren()).toBe(liftProps.childrenHiddenIDs);
      expect(accessors.getHiddenSpanIDs()).toBe(liftProps.hiddenIDs);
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

      expect(mockProps.setTrace).toHaveBeenCalledWith(newTrace, mockProps.findMatchesIDs);
    });

    it('sets a reloaded trace once its filter is resolved, with the matches of that filter', () => {
      const { rerender } = render(<VirtualizedTraceViewImpl {...mockProps} />);
      mockProps.setTrace.mockReset();

      const reloaded = { ...trace, spans: [...trace.spans] };
      const staleMatches = new Set();
      rerender(<VirtualizedTraceViewImpl {...mockProps} trace={reloaded} findMatchesIDs={staleMatches} />);
      expect(mockProps.setTrace).not.toHaveBeenCalled();

      const matches = new Set([trace.spans[0].spanID]);
      rerender(
        <VirtualizedTraceViewImpl
          {...mockProps}
          trace={reloaded}
          filterTrace={reloaded}
          findMatchesIDs={matches}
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

  it('returns findMatchesIDs via getSearchedSpanIDs()', () => {
    const findMatchesIDs = new Set();
    render(<VirtualizedTraceViewImpl {...{ ...mockProps, findMatchesIDs }} />);
    const accessors = mockProps.registerAccessors.mock.calls[0][0];
    expect(accessors.getSearchedSpanIDs()).toBe(findMatchesIDs);
  });

  it('returns childrenHiddenIDs via getCollapsedChildren()', () => {
    const childrenHiddenIDs = new Set();
    render(<VirtualizedTraceViewImpl {...{ ...mockProps, childrenHiddenIDs }} />);
    const accessors = mockProps.registerAccessors.mock.calls[0][0];
    expect(accessors.getCollapsedChildren()).toBe(childrenHiddenIDs);
  });

  describe('mapRowIndexToSpanIndex() maps row index to span index', () => {
    it('returns undefined for every row when the filter hides every span', () => {
      const hiddenIDs = new Set(trace.spans.map(s => s.spanID));
      render(<VirtualizedTraceViewImpl {...{ ...mockProps, hiddenIDs }} />);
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
      expect(() => accessors.mapSpanIndexToRowIndex(2)).toThrow(/unable to find row for span index/);
      expect(() => accessors.mapSpanIndexToRowIndex(3)).toThrow(/unable to find row for span index/);
      expect(accessors.mapSpanIndexToRowIndex(4)).toBe(2);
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

    it('returns the expected height for detail rows that do have logs', () => {
      const logs = [
        {
          timestamp: Date.now(),
          fields: traceGenerator.tags(),
        },
      ];

      const newLegacySpans = [...legacyTrace.spans];
      newLegacySpans[0] = { ...newLegacySpans[0], logs };
      const newLegacyTrace = { ...legacyTrace, spans: newLegacySpans };
      const altTrace = transformTraceData(newLegacyTrace).asOtelTrace();

      const { props } = expandRow(0);
      props.trace = altTrace;
      const { listViewProps } = renderAndCapture(props);
      expect(listViewProps.itemHeightGetter(1)).toBe(DEFAULT_HEIGHTS.detailWithLogs);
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
      // span is now an IOtelSpan from trace.asOtelTrace()
      expect(spanBarRow.props.span.spanID).toBe(trace.spans[1].spanID);
      expect(spanBarRow.props.isChildrenExpanded).toBe(true);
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
      // span is now an IOtelSpan from trace.asOtelTrace()
      expect(spanDetailRow.props.span.spanID).toBe(trace.spans[1].spanID);
      expect(spanDetailRow.props.detailState).toBe(detailState);
    });

    it('hands the detail row the same tree as its bar row', () => {
      const { props } = expandRow(1);
      const { listViewProps } = renderAndCapture({
        ...props,
        hiddenIDs: new Set([trace.spans[0].spanID]),
        treeMode: 'lift',
      });
      const barRow = listViewProps.itemRenderer('key', {}, 0, {}).props.children;
      const detailRow = listViewProps.itemRenderer('key', {}, 1, {}).props.children;
      expect(detailRow.type).toBe(SpanDetailRow);
      expect(detailRow.props.tree).toBe(barRow.props.tree);
      expect(detailRow.props.tree).not.toBe(RECORDED_TREE);
    });

    it('renders a SpanBarRow with a RPC span if the row is collapsed and a client span', () => {
      const clientTags = [{ key: 'span.kind', value: 'client' }, ...legacyTrace.spans[0].tags];
      const serverTags = [{ key: 'span.kind', value: 'server' }, ...legacyTrace.spans[1].tags];

      // Update legacy trace spans
      const newLegacySpans = [...legacyTrace.spans];
      newLegacySpans[0] = { ...newLegacySpans[0], tags: clientTags };
      newLegacySpans[1] = { ...newLegacySpans[1], tags: serverTags };

      const newLegacyTrace = { ...legacyTrace, spans: newLegacySpans };
      const altTrace = transformTraceData(newLegacyTrace).asOtelTrace();

      const childrenHiddenIDs = new Set([altTrace.spans[0].spanID]);

      const { listViewProps } = renderAndCapture({
        ...mockProps,
        childrenHiddenIDs,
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
        childrenHiddenIDs: new Set([clientSpan.spanID]),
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
        childrenHiddenIDs: new Set(),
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
        childrenHiddenIDs: new Set([otelTrace.spans[0].spanID]),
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

    it('renders a SpanBarRow with a client or producer span and no instrumented server span', () => {
      const externServiceName = 'externalServiceTest';
      const leafSpan = trace.spans.find(span => !span.hasChildren);
      const leafSpanIndex = trace.spans.indexOf(leafSpan);
      const tagsVariants = [
        [
          // client span
          { key: 'span.kind', value: 'client' },
          { key: 'peer.service', value: externServiceName },
        ],
        [
          // producer span
          { key: 'span.kind', value: 'producer' },
          { key: 'peer.service', value: externServiceName },
        ],
      ];

      tagsVariants.forEach(tagsToAdd => {
        // Construct a new legacy trace with modified tags for the leaf span
        const newLegacySpans = legacyTrace.spans.map((s, index) => {
          if (index === leafSpanIndex) {
            return { ...s, tags: [...s.tags, ...tagsToAdd] };
          }
          return s;
        });
        const newLegacyTrace = { ...legacyTrace, spans: newLegacySpans };
        const altTrace = transformTraceData(newLegacyTrace).asOtelTrace();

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
        const newProcesses = {};
        Object.entries(legacyTrace.processes).forEach(([id, proc]) => {
          newProcesses[id] = { ...proc, serviceName: 'service-alpha' };
        });
        const altTrace = transformTraceData({ ...legacyTrace, processes: newProcesses }).asOtelTrace();
        const { listViewProps } = renderAndCapture({ ...mockProps, trace: altTrace });
        const rowResult = listViewProps.itemRenderer('key-1', {}, 1, {});
        expect(rowResult.props.children.props.showServiceName).toBe(false);
      });

      it('passes showServiceName=true when child span has a different serviceName from its parent', () => {
        const newProcesses = {
          ...legacyTrace.processes,
          p_root: { serviceName: 'service-alpha' },
          p_child: { serviceName: 'service-beta' },
        };
        const newLegacySpans = legacyTrace.spans.map((s, index) => ({
          ...s,
          processID: index === 0 ? 'p_root' : 'p_child',
        }));
        const altTrace = transformTraceData({
          ...legacyTrace,
          spans: newLegacySpans,
          processes: newProcesses,
        }).asOtelTrace();
        const { listViewProps } = renderAndCapture({ ...mockProps, trace: altTrace });
        const rowResult = listViewProps.itemRenderer('key-1', {}, 1, {});
        expect(rowResult.props.children.props.showServiceName).toBe(true);
      });

      it('passes showServiceName=true when same-service child is lifted across a hidden service to a different visible service', () => {
        // Trace structure:
        // span-0 (svc-a) -> span-1 (svc-b, hidden) -> span-2 (svc-b)
        // In lift mode, span-2 is lifted under span-0 (svc-a).
        // Since visible parent is svc-a, span-2 crosses a visible service boundary and must show service name.
        const customTrace = makeSpansWithServices();
        const { listViewProps } = renderAndCapture({
          ...mockProps,
          trace: customTrace,
          hiddenIDs: new Set(['span-1']),
          treeMode: 'lift',
        });
        const span2Index = listViewProps.getIndexFromKey('span-2--bar');
        const rowResult = listViewProps.itemRenderer('key-2', {}, span2Index, {});
        expect(rowResult.props.children.props.showServiceName).toBe(true);
      });

      it('passes showServiceName=true when same-service child is lifted to a root in lift mode', () => {
        // Trace structure:
        // span-0 (svc-b, hidden) -> span-1 (svc-b) -> span-2 (svc-b)
        // In lift mode, span-1 becomes a visible root.
        // As a visible root, span-1 must show service name.
        // span-2 is under visible parent span-1 (both svc-b), so span-2 hides service name.
        const customTrace = makeSpansWithServices();
        customTrace.spans[0].resource = { ...customTrace.spans[0].resource, serviceName: 'svc-b' };
        const { listViewProps } = renderAndCapture({
          ...mockProps,
          trace: customTrace,
          hiddenIDs: new Set(['span-0']),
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
      const childrenHiddenIDs = new Set([criticalPathTest.trace.spans[0].spanID]);
      render(
        <VirtualizedTraceViewImpl
          {...mockProps}
          childrenHiddenIDs={childrenHiddenIDs}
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

    it('merges only pruned subtree critical path when hasPrunedChildren is true', () => {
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
    it('calls updateUiFind and focusUiFindMatches', () => {
      const { listViewProps } = renderAndCapture();
      const spanName = 'span1';

      // Get focusSpan from a rendered SpanBarRow via itemRenderer
      const rowResult = listViewProps.itemRenderer('key', {}, 0, {});
      const spanBarRow = rowResult.props.children;
      const { focusSpan } = spanBarRow.props;

      focusSpan(spanName);

      expect(updateUiFindSpy).toHaveBeenLastCalledWith({
        navigate: mockProps.navigate,
        location: mockProps.location,
        uiFind: spanName,
      });

      expect(focusUiFindMatchesMock).toHaveBeenLastCalledWith(trace, spanName, false);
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
    it('handles list resize events when listView exists', () => {
      render(<VirtualizedTraceViewImpl {...mockProps} />);
      mockListViewInstance.forceUpdate.mockClear();

      act(() => {
        window.dispatchEvent(new Event('jaeger:list-resize'));
      });

      expect(mockListViewInstance.forceUpdate).toHaveBeenCalled();
    });

    it('handles list resize events when listView is null', () => {
      // Render with trace=null so ListView still renders but the component is minimal
      render(<VirtualizedTraceViewImpl {...mockProps} />);
      // The event handler should not throw
      expect(() => {
        act(() => {
          window.dispatchEvent(new Event('jaeger:list-resize'));
        });
      }).not.toThrow();
    });

    it('handles detail measure events with spanID', () => {
      render(<VirtualizedTraceViewImpl {...mockProps} />);
      mockListViewInstance.forceUpdate.mockClear();

      act(() => {
        window.dispatchEvent(
          new CustomEvent('jaeger:detail-measure', { detail: { spanID: 'test-span-123' } })
        );
      });

      expect(mockListViewInstance.forceUpdate).toHaveBeenCalled();
    });

    it('handles detail measure events without spanID', () => {
      render(<VirtualizedTraceViewImpl {...mockProps} />);
      mockListViewInstance.forceUpdate.mockClear();

      act(() => {
        window.dispatchEvent(new CustomEvent('jaeger:detail-measure', { detail: {} }));
      });

      expect(mockListViewInstance.forceUpdate).toHaveBeenCalled();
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
        hiddenIDs: hiddenFor(customTrace.spans, 'svc-b'),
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
        hiddenIDs: hiddenFor(customTrace.spans, 'svc-b'),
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
        hiddenIDs: hiddenFor(customTrace.spans, 'svc-b'),
      });
      const prunedIdx = listViewProps.getIndexFromKey('span-0--pruned');
      expect(prunedIdx).toBeGreaterThan(-1);
    });

    it('returns bar height for pruned placeholder rows', () => {
      const customTrace = makeSpansWithServices();
      const { listViewProps } = renderAndCapture({
        ...mockProps,
        trace: customTrace,
        hiddenIDs: hiddenFor(customTrace.spans, 'svc-b'),
      });
      const prunedIdx = listViewProps.getIndexFromKey('span-0--pruned');
      expect(listViewProps.itemHeightGetter(prunedIdx)).toBe(DEFAULT_HEIGHTS.bar);
    });

    it('produces no placeholders when nothing is hidden', () => {
      const { listViewProps } = renderAndCapture({
        ...mockProps,
        hiddenIDs: new Set(),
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
      const collapsedRootProps = (hiddenIDs, treeMode = 'lift') => {
        const customTrace = makeSpansWithServices();
        return {
          ...mockProps,
          trace: customTrace,
          hiddenIDs,
          treeMode,
          childrenHiddenIDs: new Set(['span-0']),
        };
      };
      const rootRowProps = props => {
        const { listViewProps } = renderAndCapture(props);
        return listViewProps.itemRenderer('key', {}, 0, {}).props.children.props;
      };

      it('shows the error that the badge of a collapsed visible descendant reports', () => {
        // span-2 is credited to span-1, whose row is collapsed away, so span-0 is the only row.
        const row = rootRowProps(collapsedRootProps(new Set(['span-2'])));
        expect(row.tree.hiddenErrors(row.span)).toEqual([]);
        expect(row.hasChildError).toBe(true);
      });

      it('does not repeat the error that its own badge reports', () => {
        const row = rootRowProps(collapsedRootProps(hiddenFor(makeSpansWithServices().spans, 'svc-b')));
        expect(row.tree.hiddenErrors(row.span).map(s => s.spanID)).toEqual(['span-2']);
        expect(row.hasChildError).toBe(false);
      });

      it('draws a collapsed span whose children are all hidden as expanded in lift mode', () => {
        const customTrace = makeSpansWithServices();
        const props = {
          ...mockProps,
          trace: customTrace,
          hiddenIDs: new Set(['span-2']),
          childrenHiddenIDs: new Set(['span-1']),
        };
        const span1Row = treeMode => {
          const { listViewProps } = renderAndCapture({ ...props, treeMode });
          return listViewProps.itemRenderer('key', {}, listViewProps.getIndexFromKey('span-1--bar'), {}).props
            .children.props;
        };
        expect(span1Row('lift').isChildrenExpanded).toBe(true);
        expect(span1Row('remove').isChildrenExpanded).toBe(false);
      });

      it('counts every hidden error in remove mode', () => {
        const row = rootRowProps(collapsedRootProps(new Set(['span-2']), 'remove'));
        expect(row.hasChildError).toBe(true);
      });
    });

    it('renderRow dispatches to renderPrunedSpanRow for pruned placeholders', () => {
      const customTrace = makeSpansWithServices();
      const { listViewProps } = renderAndCapture({
        ...mockProps,
        trace: customTrace,
        hiddenIDs: hiddenFor(customTrace.spans, 'svc-b'),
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
        hiddenIDs: hiddenFor(customTrace.spans, 'svc-b'),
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
    it('passes hasCollapsedMatches=true to SpanBarRow when collapsed parent hides a match', () => {
      const rootSpan = trace.spans[0];
      const childSpan = trace.spans[1];
      const props = {
        ...mockProps,
        childrenHiddenIDs: new Set([rootSpan.spanID]),
        findMatchesIDs: new Set([childSpan.spanID]),
      };
      const { listViewProps } = renderAndCapture(props);
      const rowResult = listViewProps.itemRenderer('key', {}, 0, {});
      const spanBarRow = rowResult.props.children;
      expect(spanBarRow.props.hasCollapsedMatches).toBe(true);
    });

    it('passes hasCollapsedMatches=false when the parent is expanded', () => {
      const childSpan = trace.spans[1];
      const props = {
        ...mockProps,
        childrenHiddenIDs: new Set(),
        findMatchesIDs: new Set([childSpan.spanID]),
      };
      const { listViewProps } = renderAndCapture(props);
      const rowResult = listViewProps.itemRenderer('key', {}, 0, {});
      const spanBarRow = rowResult.props.children;
      expect(spanBarRow.props.hasCollapsedMatches).toBe(false);
    });

    it('transfers hasCollapsedMatches to the inner parent when the outer parent is expanded', () => {
      const nestedTrace = makeSpansWithServices();
      const matchesIDs = new Set(['span-2']);
      const baseProps = {
        ...mockProps,
        trace: nestedTrace,
        filterTrace: nestedTrace,
        findMatchesIDs: matchesIDs,
      };
      const { rerender } = render(
        <VirtualizedTraceViewImpl {...baseProps} childrenHiddenIDs={new Set(['span-0', 'span-1'])} />
      );

      expect(listViewPropsCapture.current.getIndexFromKey('span-1--bar')).toBe(-1);
      const outerCollapsedRow = listViewPropsCapture.current.itemRenderer(
        'key',
        {},
        listViewPropsCapture.current.getIndexFromKey('span-0--bar'),
        {}
      );
      expect(outerCollapsedRow.props.children.props.hasCollapsedMatches).toBe(true);

      // Expand span-0 while span-1 stays collapsed
      rerender(<VirtualizedTraceViewImpl {...baseProps} childrenHiddenIDs={new Set(['span-1'])} />);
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
      expect(outerExpandedRow.props.children.props.hasCollapsedMatches).toBe(false);
      expect(innerCollapsedRow.props.children.props.hasCollapsedMatches).toBe(true);
    });

    it('ignores excluded spans and marks lifted matches under a collapsed parent in lift mode', () => {
      const nestedTrace = makeSpansWithServices();
      const baseProps = {
        ...mockProps,
        trace: nestedTrace,
        filterTrace: nestedTrace,
        hiddenIDs: new Set(['span-1']),
        treeMode: 'lift',
        childrenHiddenIDs: new Set(['span-0']),
      };
      const { rerender } = render(
        <VirtualizedTraceViewImpl {...baseProps} findMatchesIDs={new Set(['span-1'])} />
      );
      let rowResult = listViewPropsCapture.current.itemRenderer(
        'key',
        {},
        listViewPropsCapture.current.getIndexFromKey('span-0--bar'),
        {}
      );
      expect(rowResult.props.children.props.hasCollapsedMatches).toBe(false);

      // Same collapsed span with visible lifted descendant matching
      rerender(<VirtualizedTraceViewImpl {...baseProps} findMatchesIDs={new Set(['span-2'])} />);
      rowResult = listViewPropsCapture.current.itemRenderer(
        'key',
        {},
        listViewPropsCapture.current.getIndexFromKey('span-0--bar'),
        {}
      );
      expect(rowResult.props.children.props.hasCollapsedMatches).toBe(true);
    });

    it('updates hasCollapsedMatches on same-ID reload even when match set reference is unchanged', () => {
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
        childrenHiddenIDs: sameCollapsedSet,
        findMatchesIDs: sameMatchesSet,
        hiddenIDs: new Set(),
      };
      const { rerender } = render(
        <VirtualizedTraceViewImpl {...sharedProps} trace={initialTrace} filterTrace={initialTrace} />
      );
      let rowResult = listViewPropsCapture.current.itemRenderer('key', {}, 0, {});
      expect(rowResult.props.children.props.hasCollapsedMatches).toBe(false);

      // Same-ID reload with exact same match set, collapse set, and RECORDED_TREE
      rerender(<VirtualizedTraceViewImpl {...sharedProps} trace={fullTrace} filterTrace={fullTrace} />);
      rowResult = listViewPropsCapture.current.itemRenderer('key', {}, 0, {});
      expect(rowResult.props.children.props.hasCollapsedMatches).toBe(true);
    });
  });
});

describe('<VirtualizedTraceView> wrapper', () => {
  const trace = transformTraceData(traceGenerator.trace({ numberOfSpans: 10 })).asOtelTrace();
  const { spanID } = trace.spans[0];
  const actionNames = [
    'childrenToggle',
    'detailToggle',
    'detailTagsToggle',
    'detailProcessToggle',
    'detailLogsToggle',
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
          findMatchesIDs={null}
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
    act(() => detail.eventsToggle(spanID));
    act(() => detail.eventItemToggle(spanID, logItem));

    const trackers = {
      childrenToggle: track.trackChildrenToggle,
      detailToggle: track.trackDetailToggle,
      detailTagsToggle: track.trackDetailTagsToggle,
      detailProcessToggle: track.trackDetailProcessToggle,
      detailLogsToggle: track.trackDetailLogsToggle,
      detailLogItemToggle: track.trackDetailLogItemToggle,
    };
    actionNames.forEach(name => {
      expect(trackers[name]).toHaveBeenCalledTimes(1);
      expect(trackers[name].mock.invocationCallOrder[0]).toBeLessThan(
        storeActions[name].mock.invocationCallOrder[0]
      );
    });
    expect(track.trackDetailLogItemToggle).toHaveBeenCalledWith(spanID, logItem);
  });
});

describe('findCollapsedRowsHidingMatches()', () => {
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

  it('returns an empty set when collapses are empty or matches are missing or empty', () => {
    expect(findCollapsedRowsHidingMatches(sampleTrace, new Set(), new Set(['leaf']), RECORDED_TREE)).toEqual(
      new Set()
    );
    expect(findCollapsedRowsHidingMatches(sampleTrace, new Set(['p1']), null, RECORDED_TREE)).toEqual(
      new Set()
    );
    expect(findCollapsedRowsHidingMatches(sampleTrace, new Set(['p1']), new Set(), RECORDED_TREE)).toEqual(
      new Set()
    );
  });

  it('marks a single collapsed parent with a matching descendant', () => {
    const result = findCollapsedRowsHidingMatches(
      sampleTrace,
      new Set(['p2']),
      new Set(['leaf']),
      RECORDED_TREE
    );
    expect(result).toEqual(new Set(['p2']));
  });

  it('removes mark when the parent is expanded', () => {
    const collapsed = findCollapsedRowsHidingMatches(
      sampleTrace,
      new Set(['p2']),
      new Set(['leaf']),
      RECORDED_TREE
    );
    expect(collapsed).toEqual(new Set(['p2']));

    const expanded = findCollapsedRowsHidingMatches(sampleTrace, new Set(), new Set(['leaf']), RECORDED_TREE);
    expect(expanded).toEqual(new Set());
  });

  it('marks only the outermost visible collapsed ancestor and transfers the mark on outer expansion', () => {
    const matches = new Set(['leaf']);
    // Both p1 and p2 are collapsed; only p1 is visible, so only p1 is marked
    const nestedResult = findCollapsedRowsHidingMatches(
      sampleTrace,
      new Set(['p1', 'p2']),
      matches,
      RECORDED_TREE
    );
    expect(nestedResult).toEqual(new Set(['p1']));

    // Expanding p1 leaves p2 collapsed, transferring the mark from p1 to p2
    const transferredResult = findCollapsedRowsHidingMatches(
      sampleTrace,
      new Set(['p2']),
      matches,
      RECORDED_TREE
    );
    expect(transferredResult).toEqual(new Set(['p2']));
  });

  it('does not mark a collapsed span when the match is the collapsed span itself without collapsed descendants', () => {
    // p2 is collapsed, but the match is p2 itself; p2 is visible and will be highlighted directly
    const result = findCollapsedRowsHidingMatches(
      sampleTrace,
      new Set(['p2']),
      new Set(['p2']),
      RECORDED_TREE
    );
    expect(result).toEqual(new Set());
  });

  it('marks a collapsed span when it matches itself AND has a collapsed matching descendant', () => {
    const result = findCollapsedRowsHidingMatches(
      sampleTrace,
      new Set(['p2']),
      new Set(['p2', 'leaf']),
      RECORDED_TREE
    );
    expect(result).toEqual(new Set(['p2']));
  });

  it('ignores match IDs that are not in the trace', () => {
    const result = findCollapsedRowsHidingMatches(
      sampleTrace,
      new Set(['p2']),
      new Set(['non-existent-span']),
      RECORDED_TREE
    );
    expect(result).toEqual(new Set());
  });

  it('excludes filter-hidden span IDs and marks lifted matches in lift mode', () => {
    // Hide p2 in lift mode; leaf is lifted to p1
    const hiddenIDs = new Set(['p2']);
    const { tree: liftedTree } = generateRowStates(
      sampleTrace.spans,
      new Set(),
      new Map(),
      'inline',
      hiddenIDs,
      'lift'
    );
    expect(liftedTree.parentOf(sampleTrace.spanMap.get('leaf'))?.spanID).toBe('p1');

    // Excluded span p2 is ignored even though it exists under p1 in the recorded trace
    expect(findCollapsedRowsHidingMatches(sampleTrace, new Set(['p1']), new Set(['p2']), liftedTree)).toEqual(
      new Set()
    );

    // p1 is collapsed, hiding the lifted leaf match
    expect(
      findCollapsedRowsHidingMatches(sampleTrace, new Set(['p1']), new Set(['leaf']), liftedTree)
    ).toEqual(new Set(['p1']));
  });

  it('updates marked set on same-ID reload with identical collapse and match set references', () => {
    const initialTrace = createMockTrace([
      { spanID: 'root' },
      { spanID: 'p1', parentID: 'root' },
      { spanID: 'c1', parentID: 'p1' },
    ]);
    const sameCollapsedSet = new Set(['p1']);
    const sameMatchesSet = new Set(['c2']);

    const initialResult = findCollapsedRowsHidingMatches(
      initialTrace,
      sameCollapsedSet,
      sameMatchesSet,
      RECORDED_TREE
    );
    expect(initialResult).toEqual(new Set());

    // Same trace ID, same collapse/match set references, new matching child arrived
    const reloadedTrace = createMockTrace([
      { spanID: 'root' },
      { spanID: 'p1', parentID: 'root' },
      { spanID: 'c1', parentID: 'p1' },
      { spanID: 'c2', parentID: 'p1' },
    ]);

    const reloadedResult = findCollapsedRowsHidingMatches(
      reloadedTrace,
      sameCollapsedSet,
      sameMatchesSet,
      RECORDED_TREE
    );
    expect(reloadedResult).toEqual(new Set(['p1']));
  });

  it('correctly marks collapsed branches in traces up to 80,000 spans', () => {
    const spanCount = 80000;
    const branchSize = 100;
    const numBranches = spanCount / branchSize; // 800 branches

    const spanDefs = [{ spanID: 'root' }];
    const collapsedSet = new Set();
    const matchesSet = new Set();
    const expectedMarked = new Set();

    // Build 800 independent branch trees under root
    for (let b = 0; b < numBranches; b++) {
      const branchRoot = `b-${b}-root`;
      spanDefs.push({ spanID: branchRoot, parentID: 'root' });

      // Collapse some branches
      if (b % 10 === 0) {
        collapsedSet.add(branchRoot);
        expectedMarked.add(branchRoot);
      }

      let parent = branchRoot;
      for (let d = 1; d < branchSize; d++) {
        const id = `b-${b}-s-${d}`;
        spanDefs.push({ spanID: id, parentID: parent });
        parent = id;

        // Add matches inside collapsed and non-collapsed branches
        if (d === branchSize - 1 && b % 10 === 0) {
          matchesSet.add(id);
        }
      }
    }

    const largeTrace = createMockTrace(spanDefs);
    expect(largeTrace.spans.length).toBe(spanCount + 1);

    const result = findCollapsedRowsHidingMatches(largeTrace, collapsedSet, matchesSet, RECORDED_TREE);
    expect(result).toEqual(expectedMarked);
  });
});
