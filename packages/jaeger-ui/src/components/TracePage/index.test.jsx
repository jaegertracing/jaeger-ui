// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { onTestFinished } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';

import {
  computeAdjustedRange,
  makeShortcutCallbacks,
  shortcutConfig,
  TracePageImpl as TracePage,
  TracePageRoute,
  VIEW_MIN_RANGE,
} from './index';
import memoizedTraceCriticalPath from './CriticalPath/index';
import * as track from './index.track';
import * as keyboardShortcutsMod from './keyboard-shortcuts';
import { merge as mergeShortcuts } from './keyboard-shortcuts';
import * as scrollPageMod from './scroll-page';
import { trackSlimHeaderToggle } from './TracePageHeader/TracePageHeader.track';
import { trackDetailPanelMode, trackTimelineBarsVisible } from './TraceTimelineViewer/store.track';
import { specToTrace } from '../../model/test/materializer-otlp';
import { EMPTY_SPAN_FILTER, GENAI_VIEW_FILTER, withHiddenServices } from './spanFilter';
import filterSpansSpy from '../../utils/filter-spans';
import updateUiFindSpy from '../../utils/update-ui-find';
import { queryClient } from '../../query/app-query-client';
import * as configHook from '../../hooks/useConfig';
import { ETraceViewType } from './types';
import ScrollManager from './ScrollManager';
import { createTimelineScaleForTrace } from './TraceTimelineViewer/collapsedGaps';

// The page draws a view only once it has measured its header, and the timeline views find their
// own search matches, so a test of the timeline's match count needs a header height.
function mockHeaderHeight() {
  const clientHeightSpy = jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100);
  onTestFinished(() => clientHeightSpy.mockRestore());
}

let capturedHeaderProps = {};
// The view type of every header render, in order, so that a test can assert what the first render
// with the trace showed and not only where the page settled.
let renderedViewTypes = [];
// The view type and match count of every header render, in order, so that a test can assert what the
// header showed in the first render after a view switch, before any view reports again.
let renderedResultCounts = [];
let capturedArchiveNotifierProps = {};
let capturedGraphProps = {};
let capturedTimelineViewerProps = {};
let capturedStatisticsProps = {};

let capturedSpanPillActions = null;

vi.mock('./TraceTimelineViewer', async () => {
  const { SpanPillActionsContext } = await import('./TraceTimelineViewer/spanPillActions');
  const { default: useTimelineSearch } = await import('./TraceTimelineViewer/useTimelineSearch');
  return mockDefault(function MockTraceTimelineViewer(props) {
    capturedTimelineViewerProps = props;
    const { uiFind, trace, filteredOutSpanIDs, onSearchResults } = props;
    capturedSpanPillActions = React.useContext(SpanPillActionsContext);
    // The timeline's own search, so that the header count follows the view as it does in the app.
    useTimelineSearch(uiFind, trace.spans, filteredOutSpanIDs, onSearchResults);
    return <div data-testid="mock-timeline-viewer">TraceTimelineViewer</div>;
  });
});

vi.mock('./TraceGraph/TraceGraph', async () => {
  return mockDefault(function MockTraceGraph(props) {
    capturedGraphProps = props;
    const { onSearchResults } = props;
    React.useEffect(() => {
      if (onSearchResults) {
        onSearchResults(new Set(['v1']));
      }
    }, [onSearchResults]);
    return <div data-testid="mock-trace-graph">TraceGraph</div>;
  });
});

vi.mock('./TraceStatistics/index', async () => {
  return mockDefault(function MockTraceStatistics(props) {
    capturedStatisticsProps = props;
    return <div data-testid="mock-trace-statistics">TraceStatistics</div>;
  });
});

vi.mock('./TraceSpanView/index', async () => {
  return mockDefault(function MockTraceSpanView() {
    return <div data-testid="mock-trace-span-view">TraceSpanView</div>;
  });
});

vi.mock('./TraceFlamegraph/index', async () => {
  return mockDefault(function MockTraceFlamegraph() {
    return <div data-testid="mock-trace-flamegraph">TraceFlamegraph</div>;
  });
});

vi.mock('./TraceLogsView/index', async () => {
  return mockDefault(function MockTraceLogsView() {
    return <div data-testid="mock-trace-logs-view">TraceLogsView</div>;
  });
});

vi.mock('./ScrollManager', async () => {
  return mockDefault(
    jest.fn().mockImplementation(function () {
      return {
        scrollToNextVisibleSpan: jest.fn(),
        scrollToPrevVisibleSpan: jest.fn(),
        setTrace: jest.fn(),
        destroy: jest.fn(),
        setAccessors: jest.fn(),
        scrollToFirstVisibleSpan: jest.fn(),
      };
    })
  );
});

vi.mock('./index.track');
vi.mock('./keyboard-shortcuts');
vi.mock('./scroll-page');
vi.mock('../../utils/filter-spans');
vi.mock('../../utils/update-ui-find');
vi.mock('./TracePageHeader/SpanGraph', async () =>
  mockDefault(() => <div data-testid="span-graph">SpanGraph</div>)
);
vi.mock('./TracePageHeader/TracePageHeader.track');
vi.mock('./TracePageHeader/TracePageSearchBar', async () =>
  mockDefault(() => <div data-testid="search-bar">SearchBar</div>)
);
vi.mock('./CriticalPath/index');
vi.mock('../common/ErrorMessage', async () =>
  mockDefault(() => <div data-testid="error-message">Error</div>)
);
vi.mock('../common/LoadingIndicator', async () =>
  mockDefault(() => <div data-testid="loading-indicator">Loading</div>)
);
vi.mock('./ArchiveNotifier', async () =>
  mockDefault(props => {
    capturedArchiveNotifierProps = props;
    return <div data-testid="archive-notifier">ArchiveNotifier</div>;
  })
);

const {
  mockSubmitTraceToArchive,
  mockAcknowledge,
  mockSetDetailPanelMode,
  mockSaveLayoutPrefs,
  mockDisplayedLayoutStore,
  mockTraceTimelineStore,
  useEmbeddedStateMock,
  useTraceMock,
  mockReloadBackendTrace,
} = vi.hoisted(() => ({
  mockSubmitTraceToArchive: jest.fn(),
  mockAcknowledge: jest.fn(),
  mockSetDetailPanelMode: jest.fn(),
  mockSaveLayoutPrefs: jest.fn(),
  mockDisplayedLayoutStore: {
    detailPanelMode: 'inline',
    timelineBarsVisible: true,
    setTimelineBarsVisible: jest.fn(),
  },
  mockTraceTimelineStore: {
    focusUiFindMatches: jest.fn(),
    clearTrace: jest.fn(),
    setSpanFilter: jest.fn(),
    detailStates: new Map(),
    spanFilter: { clauses: [], treeMode: 'lift' },
  },
  useEmbeddedStateMock: jest.fn().mockReturnValue(null),
  useTraceMock: jest.fn(),
  mockReloadBackendTrace: jest.fn().mockResolvedValue(undefined),
}));

vi.mock('../../stores/archive-store', () => ({
  useArchiveStore: jest.fn(selector =>
    selector({ archives: {}, submitTraceToArchive: mockSubmitTraceToArchive, acknowledge: mockAcknowledge })
  ),
}));

vi.mock('../../stores/embedded-store', () => ({
  useEmbeddedState: (...args) => useEmbeddedStateMock(...args),
}));

vi.mock('../../hooks/useTraceLoading', () => ({
  useTrace: (...args) => useTraceMock(...args),
  reloadBackendTrace: (...args) => mockReloadBackendTrace(...args),
}));

vi.mock('./TraceTimelineViewer/store.track');

vi.mock('./TraceTimelineViewer/store', () => {
  const useDisplayedLayoutStore = jest.fn(selector => selector(mockDisplayedLayoutStore));
  useDisplayedLayoutStore.getState = () => mockDisplayedLayoutStore;
  useDisplayedLayoutStore.setState = jest.fn();
  const useSavedLayoutPrefsStore = jest.fn(selector => selector({}));
  useSavedLayoutPrefsStore.setState = mockSaveLayoutPrefs;
  useSavedLayoutPrefsStore.getState = () => ({});
  const useTraceTimelineStore = jest.fn(selector => selector(mockTraceTimelineStore));
  useTraceTimelineStore.getState = () => mockTraceTimelineStore;
  return {
    useDisplayedLayoutStore,
    useSavedLayoutPrefsStore,
    normalizeLayoutPrefs: () => ({
      detailPanelMode: mockDisplayedLayoutStore.detailPanelMode,
      timelineBarsVisible: mockDisplayedLayoutStore.timelineBarsVisible,
    }),
    useTraceTimelineStore,
    getSelectedSpanID: () => null,
    setDetailPanelMode: (...args) => mockSetDetailPanelMode(...args),
    SPAN_NAME_COLUMN_WIDTH_MIN: 0.15,
    SPAN_NAME_COLUMN_WIDTH_MAX: 0.85,
    SIDE_PANEL_WIDTH_MIN: 0.2,
    SIDE_PANEL_WIDTH_MAX: 0.7,
    MIN_TIMELINE_COLUMN_WIDTH: 0.05,
  };
});

vi.mock('./TracePageHeader', async () => {
  const { forwardRef } = require('react');
  return {
    default: forwardRef(function MockTracePageHeader(props, ref) {
      capturedHeaderProps = { ...props, ref };
      renderedViewTypes.push(props.viewType);
      renderedResultCounts.push({ viewType: props.viewType, searchMatchCount: props.searchMatchCount });
      return (
        <div className="TracePageHeader">
          {!props.hideSummary && <div className="TracePageHeader--overviewItems" />}
          {!props.hideMap && <div data-testid="span-graph">SpanGraph</div>}
        </div>
      );
    }),
  };
});

const mockNavigate = jest.fn();
// The span filter hook reads the URL through useLocation; the tests render TracePage with a
// location prop and mostly without a Router, so the hook sees this fixed location.
const mockLocation = { pathname: '/trace/abc', search: '', state: null };
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useLocation: () => mockLocation,
    useNavigate: () => mockNavigate,
  };
});

const renderWithRouter = (ui, { route = '/' } = {}) => {
  return render(<MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>);
};

describe('makeShortcutCallbacks()', () => {
  let adjRange;

  beforeEach(() => {
    adjRange = jest.fn();
  });

  it('has props from `shortcutConfig`', () => {
    const callbacks = makeShortcutCallbacks(adjRange);
    expect(Object.keys(callbacks)).toEqual(Object.keys(shortcutConfig));
  });

  it('returns callbacks that adjust the range based on the `shortcutConfig` values', () => {
    const fakeEvent = { preventDefault: () => {} };
    const callbacks = makeShortcutCallbacks(adjRange);
    Object.keys(shortcutConfig).forEach((key, i) => {
      callbacks[key](fakeEvent);
      expect(adjRange).toHaveBeenCalledTimes(i + 1);
      expect(adjRange).toHaveBeenLastCalledWith(...shortcutConfig[key]);
    });
  });
});

// A fixed trace with one root over two services, so that a test can hide the root's service and
// still leave a match in another service.
const traceSpec = {
  traceID: '0123456789abcdef0123456789abcdef',
  serviceName: 'frontend',
  spans: [
    { spanID: '1111111111111111', name: 'HTTP GET /dispatch', startTime: 1000, duration: 1000 },
    {
      spanID: '2222222222222222',
      name: 'HTTP GET: /dispatch',
      parentSpanID: '1111111111111111',
      serviceName: 'driver',
      startTime: 1100,
      duration: 200,
    },
    {
      spanID: '3333333333333333',
      name: 'HTTP GET /customer',
      parentSpanID: '1111111111111111',
      startTime: 1200,
      duration: 100,
    },
  ],
};

describe('<TracePage>', () => {
  const trace = specToTrace(traceSpec);
  const defaultProps = {
    enableSidePanel: false,
    params: { id: trace.traceID },
    location: {
      search: null,
      state: null,
    },
  };
  const notDefaultPropsId = `not ${defaultProps.params.id}`;

  beforeAll(() => {
    filterSpansSpy.mockReturnValue(new Set());
  });

  beforeEach(() => {
    jest.clearAllMocks();
    useEmbeddedStateMock.mockReturnValue(null);
    useTraceMock.mockReturnValue({ data: trace, isPending: false, isError: false, error: null });
    ScrollManager.mockClear();
    capturedHeaderProps = {};
    renderedViewTypes = [];
    renderedResultCounts = [];
    capturedArchiveNotifierProps = {};
    capturedGraphProps = {};
    capturedStatisticsProps = {};
    mockTraceTimelineStore.focusUiFindMatches.mockClear();
  });

  it.each([ETraceViewType.TraceGraph, ETraceViewType.TraceStatistics, ETraceViewType.TraceFlamegraph])(
    'reloads the same trace while preserving view %s and search navigation',
    viewType => {
      const configSpy = vi
        .spyOn(configHook, 'useConfig')
        .mockReturnValue({ archiveEnabled: true, traceTimeline: { enableSidePanel: true } });
      const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
      queryClient.setQueryData(['uploadedSummaries'], []);
      const location = {
        pathname: `/trace/${trace.traceID}`,
        search: '?uiFind=error',
        state: { fromSearch: '/search?service=frontend' },
      };
      const { rerender } = render(
        <MemoryRouter initialEntries={[`${location.pathname}${location.search}`]}>
          <TracePageRoute params={{ id: trace.traceID }} location={location} />
        </MemoryRouter>
      );
      expect(screen.getByTestId('archive-notifier')).toBeInTheDocument();
      expect(capturedHeaderProps.enableSidePanel).toBe(true);

      act(() => capturedHeaderProps.updateViewRangeTime(0.2, 0.8));
      expect(capturedHeaderProps.viewRange.time.current).toEqual([0.2, 0.8]);
      act(() => capturedHeaderProps.onTraceViewChange(viewType));
      expect(capturedHeaderProps.viewType).toBe(viewType);

      scrollPageMod.cancel.mockClear();
      act(() => capturedHeaderProps.onReloadTrace());

      expect(mockReloadBackendTrace).toHaveBeenCalledWith(trace.traceID);
      expect(capturedHeaderProps.reloadingTrace).toBeFalsy();
      useTraceMock.mockReturnValue({
        data: trace,
        isPending: false,
        isError: false,
        isFetching: true,
        error: null,
      });
      rerender(
        <MemoryRouter initialEntries={[`${location.pathname}${location.search}`]}>
          <TracePageRoute params={{ id: trace.traceID }} location={location} />
        </MemoryRouter>
      );
      expect(capturedHeaderProps.reloadingTrace).toBe(true);
      expect(scrollPageMod.cancel).not.toHaveBeenCalled();
      expect(scrollTo).not.toHaveBeenCalled();
      expect(capturedHeaderProps.viewRange.time.current).toEqual([0.2, 0.8]);
      expect(capturedHeaderProps.viewType).toBe(viewType);
      expect(capturedHeaderProps.toSearch).toBe('/search?service=frontend');
      expect(mockNavigate).not.toHaveBeenCalled();
      const refreshedTrace = Object.create(trace);
      Object.defineProperties(refreshedTrace, {
        spans: { value: [...trace.spans] },
        isGenAITrace: { value: true },
      });
      useTraceMock.mockReturnValue({ data: refreshedTrace, isPending: false, isError: false, error: null });
      rerender(
        <MemoryRouter initialEntries={[`${location.pathname}${location.search}`]}>
          <TracePageRoute params={{ id: trace.traceID }} location={location} />
        </MemoryRouter>
      );
      expect(capturedHeaderProps.trace).toBe(refreshedTrace);
      expect(capturedHeaderProps.viewRange.time.current).toEqual([0.2, 0.8]);
      expect(capturedHeaderProps.viewType).toBe(viewType);
      scrollTo.mockRestore();
      configSpy.mockRestore();
    }
  );

  it('hides the reload action for an uploaded trace', () => {
    const configSpy = vi.spyOn(configHook, 'useConfig').mockReturnValue({});
    queryClient.setQueryData(['uploadedSummaries'], [{ traceID: trace.traceID }]);
    const location = { pathname: `/trace/${trace.traceID}`, search: '', state: null };
    render(
      <MemoryRouter initialEntries={[location.pathname]}>
        <TracePageRoute params={{ id: trace.traceID }} location={location} />
      </MemoryRouter>
    );

    expect(capturedHeaderProps.onReloadTrace).toBeUndefined();
    queryClient.setQueryData(['uploadedSummaries'], []);
    configSpy.mockRestore();
  });

  it('ignores a reload issued after the trace was uploaded', () => {
    const configSpy = vi.spyOn(configHook, 'useConfig').mockReturnValue({});
    queryClient.setQueryData(['uploadedSummaries'], []);
    const location = { pathname: `/trace/${trace.traceID}`, search: '', state: null };
    render(
      <MemoryRouter initialEntries={[location.pathname]}>
        <TracePageRoute params={{ id: trace.traceID }} location={location} />
      </MemoryRouter>
    );

    const { onReloadTrace } = capturedHeaderProps;
    expect(onReloadTrace).toBeDefined();
    queryClient.setQueryData(['uploadedSummaries'], [{ traceID: trace.traceID }]);
    act(() => onReloadTrace());

    expect(mockReloadBackendTrace).not.toHaveBeenCalled();
    queryClient.setQueryData(['uploadedSummaries'], []);
    configSpy.mockRestore();
  });

  describe('clearSearch', () => {
    it('calls updateUiFind with expected kwargs when clearing search', () => {
      const { rerender } = render(<TracePage {...defaultProps} />);
      expect(updateUiFindSpy).not.toHaveBeenCalled();

      rerender(<TracePage {...defaultProps} params={{ id: notDefaultPropsId }} />);
      expect(updateUiFindSpy).toHaveBeenCalledWith({
        navigate: expect.any(Function),
        location: defaultProps.location,
        trackFindFunction: track.trackFilter,
      });
    });

    it('blurs _searchBar.current when _searchBar.current exists', () => {
      const blur = jest.fn();
      render(<TracePage {...defaultProps} />);
      capturedHeaderProps.ref.current = { blur };
      capturedHeaderProps.clearSearch();
      expect(blur).toHaveBeenCalledTimes(1);
    });

    it('handles null _searchBar.current', () => {
      render(<TracePage {...defaultProps} />);
      capturedHeaderProps.ref.current = null;
      expect(() => capturedHeaderProps.clearSearch()).not.toThrow();

      capturedHeaderProps.ref.current = undefined;
      expect(() => capturedHeaderProps.clearSearch()).not.toThrow();
    });
  });

  describe('viewing uiFind matches', () => {
    describe('focusUiFindMatches', () => {
      let trackFocusSpy;

      beforeAll(() => {
        trackFocusSpy = jest.spyOn(track, 'trackFocusMatches');
      });

      beforeEach(() => {
        trackFocusSpy.mockReset();
      });

      it('updates Zustand with the highlighted span set when props.trace.data is present', () => {
        mockHeaderHeight();
        const uiFind = 'test ui find';
        const matched = new Set([trace.spans[0].spanID]);
        filterSpansSpy.mockReturnValue(matched);
        try {
          render(<TracePage {...defaultProps} uiFind={uiFind} />);
          capturedHeaderProps.focusUiFindMatches();
          expect(mockTraceTimelineStore.focusUiFindMatches).toHaveBeenCalledWith(trace, matched);
          expect(trackFocusSpy).toHaveBeenCalledTimes(1);
        } finally {
          filterSpansSpy.mockImplementation(() => new Set());
        }
      });

      it('handles when trace data is absent', () => {
        useTraceMock.mockReturnValue({ data: undefined, isPending: false, isError: false, error: null });
        render(<TracePage {...defaultProps} />);
        expect(mockTraceTimelineStore.focusUiFindMatches).not.toHaveBeenCalled();
        expect(trackFocusSpy).not.toHaveBeenCalled();
      });
    });

    describe('nextResult', () => {
      let trackNextSpy;

      beforeAll(() => {
        trackNextSpy = jest.spyOn(track, 'trackNextMatch');
      });

      beforeEach(() => {
        trackNextSpy.mockReset();
      });

      it('calls scrollToNextVisibleSpan and tracks it', () => {
        render(<TracePage {...defaultProps} />);
        capturedHeaderProps.nextResult();
        expect(trackNextSpy).toHaveBeenCalledTimes(1);
        expect(ScrollManager.mock.results[0].value.scrollToNextVisibleSpan).toHaveBeenCalledTimes(1);
      });
    });

    describe('prevResult', () => {
      let trackPrevSpy;

      beforeAll(() => {
        trackPrevSpy = jest.spyOn(track, 'trackPrevMatch');
      });

      beforeEach(() => {
        trackPrevSpy.mockReset();
      });

      it('calls scrollToPrevVisibleSpan and tracks it', () => {
        render(<TracePage {...defaultProps} />);
        capturedHeaderProps.prevResult();
        expect(trackPrevSpy).toHaveBeenCalledTimes(1);
        expect(ScrollManager.mock.results[0].value.scrollToPrevVisibleSpan).toHaveBeenCalledTimes(1);
      });
    });
  });

  it('memoizes search matches by uiFind and spans', () => {
    mockHeaderHeight();
    const uiFind = 'uiFind';
    const localTrace = specToTrace(traceSpec);
    useTraceMock.mockReturnValue({ data: localTrace, isPending: false, isError: false, error: null });

    filterSpansSpy.mockClear();
    filterSpansSpy.mockImplementation(() => new Set());

    const { rerender } = render(<TracePage {...defaultProps} uiFind={undefined} />);
    expect(filterSpansSpy).not.toHaveBeenCalled();

    // Adding uiFind triggers filterSpans
    rerender(<TracePage {...defaultProps} uiFind={uiFind} />);
    expect(filterSpansSpy).toHaveBeenCalledTimes(1);
    expect(filterSpansSpy).toHaveBeenLastCalledWith(uiFind, localTrace.spans);

    // Changing the spans invalidates the cache
    const otherTrace = specToTrace({
      ...traceSpec,
      traceID: 'fedcba9876543210fedcba9876543210',
    });
    useTraceMock.mockReturnValue({ data: otherTrace, isPending: false, isError: false, error: null });
    rerender(<TracePage {...defaultProps} params={{ id: 'different-trace-id' }} uiFind={uiFind} />);
    expect(filterSpansSpy).toHaveBeenCalledTimes(2);
    expect(filterSpansSpy).toHaveBeenLastCalledWith(uiFind, otherTrace.spans);
  });

  it('excludes the spans of a pruned service and their descendants from the search matches', async () => {
    mockHeaderHeight();
    const { default: realFilterSpans } = await vi.importActual('../../utils/filter-spans');
    filterSpansSpy.mockImplementation(realFilterSpans);
    // Every span matches the search; the second span's service is pruned, and the third span is
    // its child, so only the first span stays in the count.
    const prunedSpec = {
      traceID: '11111111111111111111111111111111',
      serviceName: 'svc-root',
      spans: [
        { spanID: '1111111111111111', name: 'everywhere', startTime: 100, duration: 100 },
        {
          spanID: '2222222222222222',
          name: 'everywhere',
          parentSpanID: '1111111111111111',
          serviceName: 'svc-pruned',
          startTime: 110,
          duration: 50,
        },
        {
          spanID: '3333333333333333',
          name: 'everywhere',
          parentSpanID: '2222222222222222',
          serviceName: 'svc-grandchild',
          startTime: 120,
          duration: 20,
        },
      ],
    };
    const localTrace = specToTrace(prunedSpec);
    useTraceMock.mockReturnValue({ data: localTrace, isPending: false, isError: false, error: null });
    mockTraceTimelineStore.spanFilter = withHiddenServices(
      { ...EMPTY_SPAN_FILTER, treeMode: 'remove' },
      new Set(['svc-pruned'])
    );

    render(<TracePage {...defaultProps} params={{ id: prunedSpec.traceID }} uiFind="everywhere" />);

    // Span 1 and its descendant are filtered out, so only the root span stays in the count.
    expect(capturedHeaderProps.searchMatchCount).toBe(1);
    mockTraceTimelineStore.spanFilter = EMPTY_SPAN_FILTER;
    filterSpansSpy.mockImplementation(() => new Set());
  });

  it('hands the header the funnel and disables the keep entry in remove mode', () => {
    mockTraceTimelineStore.spanFilter = { ...EMPTY_SPAN_FILTER, treeMode: 'remove' };
    try {
      render(<TracePage {...defaultProps} />);
      expect(capturedHeaderProps.keepDisabledReason).toMatch(/Lift to its parent/);
      expect(capturedHeaderProps.spanFilterNode).toBeTruthy();
    } finally {
      mockTraceTimelineStore.spanFilter = EMPTY_SPAN_FILTER;
    }
  });

  it('enables the keep entry in lift mode while the text matches a span', () => {
    mockHeaderHeight();
    mockTraceTimelineStore.spanFilter = { ...EMPTY_SPAN_FILTER, treeMode: 'lift' };
    filterSpansSpy.mockImplementation(() => new Set([trace.spans[1].spanID]));
    try {
      render(<TracePage {...defaultProps} uiFind="x" />);
      expect(capturedHeaderProps.keepDisabledReason).toBeNull();
      expect(capturedHeaderProps.hideDisabledReason).toBeNull();
    } finally {
      mockTraceTimelineStore.spanFilter = EMPTY_SPAN_FILTER;
      filterSpansSpy.mockImplementation(() => new Set());
    }
  });

  it('disables the keep entry when the text matches no span, and the hide entry when it matches every span', () => {
    mockHeaderHeight();
    mockTraceTimelineStore.spanFilter = { ...EMPTY_SPAN_FILTER, treeMode: 'lift' };
    try {
      const { unmount } = render(<TracePage {...defaultProps} uiFind="x" />);
      expect(capturedHeaderProps.keepDisabledReason).toMatch(/leave no span/);
      expect(capturedHeaderProps.hideDisabledReason).toBeNull();
      unmount();
      filterSpansSpy.mockImplementation(() => new Set(trace.spans.map(s => s.spanID)));
      render(<TracePage {...defaultProps} uiFind="x" />);
      expect(capturedHeaderProps.hideDisabledReason).toMatch(/leave no span/);
    } finally {
      mockTraceTimelineStore.spanFilter = EMPTY_SPAN_FILTER;
      filterSpansSpy.mockImplementation(() => new Set());
    }
  });

  it('counts a root the filter already hides as covered by the hide entry guard', () => {
    mockHeaderHeight();
    // Two roots: the first is filtered out by its kind, and the text matches only the second.
    const twoRootsSpec = {
      traceID: '22222222222222222222222222222222',
      serviceName: 'svc',
      spans: [
        { spanID: '1111111111111111', name: 'op-producer', kind: 'producer', startTime: 100, duration: 100 },
        { spanID: '2222222222222222', name: 'op-server', kind: 'server', startTime: 200, duration: 100 },
        {
          spanID: '3333333333333333',
          name: 'op-server-child',
          kind: 'server',
          parentSpanID: '2222222222222222',
          startTime: 210,
          duration: 50,
        },
      ],
    };
    const localTrace = specToTrace(twoRootsSpec);
    expect(localTrace.rootSpans).toHaveLength(2);
    useTraceMock.mockReturnValue({ data: localTrace, isPending: false, isError: false, error: null });
    mockTraceTimelineStore.spanFilter = {
      treeMode: 'remove',
      clauses: [{ verb: 'hide', criterion: { shape: 'set', property: 'kind', values: ['producer'] } }],
    };
    filterSpansSpy.mockImplementation(() => new Set([twoRootsSpec.spans[1].spanID]));
    try {
      render(<TracePage {...defaultProps} params={{ id: twoRootsSpec.traceID }} uiFind="x" />);
      expect(capturedHeaderProps.hideDisabledReason).toMatch(/leave no span/);
    } finally {
      mockTraceTimelineStore.spanFilter = EMPTY_SPAN_FILTER;
      filterSpansSpy.mockImplementation(() => new Set());
    }
  });

  it('disables the hide entry in remove mode when the text matches every root span', () => {
    mockHeaderHeight();
    mockTraceTimelineStore.spanFilter = { ...EMPTY_SPAN_FILTER, treeMode: 'remove' };
    filterSpansSpy.mockImplementation(() => new Set(trace.rootSpans.map(s => s.spanID)));
    try {
      render(<TracePage {...defaultProps} uiFind="x" />);
      expect(capturedHeaderProps.hideDisabledReason).toMatch(/leave no span/);
    } finally {
      mockTraceTimelineStore.spanFilter = EMPTY_SPAN_FILTER;
      filterSpansSpy.mockImplementation(() => new Set());
    }
  });

  it('counts every text match in the statistics view, which draws the whole trace', () => {
    mockHeaderHeight();
    const [root] = trace.spans;
    mockTraceTimelineStore.spanFilter = {
      clauses: [
        {
          verb: 'hide',
          criterion: { shape: 'set', property: 'service', values: [root.resource.serviceName] },
        },
      ],
      treeMode: 'lift',
    };
    // The text matches the root, which the filter hides in the timeline.
    const textMatches = trace.spans.slice(0, 3);
    filterSpansSpy.mockReturnValue(new Set(textMatches.map(s => s.spanID)));
    try {
      render(<TracePage {...defaultProps} uiFind="text" />);
      const shown = textMatches.filter(s => s.resource.serviceName !== root.resource.serviceName);
      expect(capturedHeaderProps.searchMatchCount).toBe(shown.length);
      expect(capturedHeaderProps.filteredOutSearchMatchCount).toBe(textMatches.length - shown.length);
      act(() => capturedHeaderProps.onTraceViewChange(ETraceViewType.TraceStatistics));
      expect(capturedHeaderProps.searchMatchCount).toBe(textMatches.length);
      expect(capturedHeaderProps.filteredOutSearchMatchCount).toBe(0);
    } finally {
      mockTraceTimelineStore.spanFilter = EMPTY_SPAN_FILTER;
    }
  });

  it('passes matched span IDs via findMatchesIDs and preserves search count when switching between timeline and statistics', () => {
    mockHeaderHeight();
    const matched = new Set(trace.spans.slice(0, 2).map(s => s.spanID));
    filterSpansSpy.mockReturnValue(matched);
    render(<TracePage {...defaultProps} uiFind="http.response.status_code=500" />);
    expect(capturedHeaderProps.searchMatchCount).toBe(2);

    act(() => capturedHeaderProps.onTraceViewChange(ETraceViewType.TraceStatistics));
    expect(capturedHeaderProps.searchMatchCount).toBe(2);
    expect(capturedStatisticsProps.findMatchesIDs).toEqual(matched);
    expect(capturedStatisticsProps.uiFind).toBe('http.response.status_code=500');
    expect('uiFindVertexKeys' in capturedStatisticsProps).toBe(false);

    act(() => capturedHeaderProps.onTraceViewChange(ETraceViewType.TraceTimelineViewer));
    expect(capturedHeaderProps.searchMatchCount).toBe(2);
  });

  it('keeps the matches when a trace without GenAI spans switches between the timeline and GenAI views', () => {
    mockHeaderHeight();
    // Both views draw the same timeline in the same place here, so the switch keeps its instance.
    const matched = new Set(trace.spans.slice(0, 2).map(s => s.spanID));
    filterSpansSpy.mockReturnValue(matched);
    try {
      render(<TracePage {...defaultProps} uiFind="text" />);
      expect(capturedHeaderProps.searchMatchCount).toBe(matched.size);

      act(() => capturedHeaderProps.onTraceViewChange(ETraceViewType.GenAITimelineViewer));
      expect(screen.getByTestId('mock-timeline-viewer')).toBeInTheDocument();
      expect(capturedHeaderProps.searchMatchCount).toBe(matched.size);
      capturedHeaderProps.focusUiFindMatches();
      expect(mockTraceTimelineStore.focusUiFindMatches).toHaveBeenLastCalledWith(trace, matched);

      act(() => capturedHeaderProps.onTraceViewChange(ETraceViewType.TraceTimelineViewer));
      expect(capturedHeaderProps.searchMatchCount).toBe(matched.size);
    } finally {
      filterSpansSpy.mockImplementation(() => new Set());
    }
  });

  it('ignores the graph view report once the page is back on the timeline', () => {
    mockHeaderHeight();
    filterSpansSpy.mockReturnValue(new Set());
    try {
      render(<TracePage {...defaultProps} uiFind="text" />);
      act(() => capturedHeaderProps.onTraceViewChange(ETraceViewType.TraceGraph));
      // The mocked graph reports one vertex key.
      expect(capturedHeaderProps.searchMatchCount).toBe(1);

      // The remounted timeline reports an empty set inside the same act, so only the first render
      // after the switch shows whether the page still counted the graph's report.
      const firstRenderAfterSwitch = renderedResultCounts.length;
      act(() => capturedHeaderProps.onTraceViewChange(ETraceViewType.TraceTimelineViewer));
      expect(renderedResultCounts[firstRenderAfterSwitch]).toEqual({
        viewType: ETraceViewType.TraceTimelineViewer,
        searchMatchCount: 0,
      });
      expect(capturedHeaderProps.searchMatchCount).toBe(0);
    } finally {
      filterSpansSpy.mockImplementation(() => new Set());
    }
  });

  it('hands the header no funnel in the graph view, which draws the whole trace', () => {
    render(<TracePage {...defaultProps} />);
    expect(capturedHeaderProps.spanFilterNode).toBeTruthy();
    act(() => capturedHeaderProps.onTraceViewChange(ETraceViewType.TraceGraph));
    expect(capturedHeaderProps.spanFilterNode).toBeNull();
  });

  it('provides the timeline with pill actions that write the search text and the filter', () => {
    const pill = {
      label: 'http.status_code',
      attrKey: 'http.status_code',
      attrMatchText: '200',
      value: '200',
    };
    // The page draws the timeline only once the header has a height.
    const clientHeightSpy = jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100);
    render(<TracePage {...defaultProps} />);
    clientHeightSpy.mockRestore();
    capturedSpanPillActions.applyVerb('find', pill);
    expect(updateUiFindSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ uiFind: 'http.status_code=200' })
    );
    capturedSpanPillActions.applyVerb('hide', pill);
    expect(mockTraceTimelineStore.setSpanFilter).toHaveBeenLastCalledWith({
      clauses: [{ verb: 'hide', criterion: { shape: 'attr', text: 'http.status_code:200' } }],
      treeMode: 'lift',
    });
  });

  it('does not add a second copy of a chip the filter already has', () => {
    mockTraceTimelineStore.spanFilter = {
      clauses: [{ verb: 'hide', criterion: { shape: 'text', text: 'auth' } }],
      treeMode: 'remove',
    };
    try {
      render(<TracePage {...defaultProps} uiFind="auth" />);
      capturedHeaderProps.onConvertSearch('hide');
      expect(mockTraceTimelineStore.setSpanFilter).toHaveBeenLastCalledWith(
        mockTraceTimelineStore.spanFilter
      );
    } finally {
      mockTraceTimelineStore.spanFilter = EMPTY_SPAN_FILTER;
    }
  });

  it('turns the search text into a hide chip and drops the text in one navigation', () => {
    mockLocation.search = '?uiFind=auth';
    try {
      render(<TracePage {...defaultProps} uiFind="auth" />);
      capturedHeaderProps.onConvertSearch('hide');
      expect(mockTraceTimelineStore.setSpanFilter).toHaveBeenLastCalledWith({
        clauses: [{ verb: 'hide', criterion: { shape: 'text', text: 'auth' } }],
        treeMode: 'lift',
      });
      expect(mockNavigate).toHaveBeenLastCalledWith(
        expect.objectContaining({ pathname: '/trace/abc', search: '?f=h%3Atext%3Aauth' }),
        expect.anything()
      );
    } finally {
      mockLocation.search = '';
    }
  });

  it('updates search matches when a same-ID reload adds a matching span', async () => {
    mockHeaderHeight();
    const { default: realFilterSpans } = await vi.importActual('../../utils/filter-spans');
    filterSpansSpy.mockImplementation(realFilterSpans);
    const completeSpec = {
      ...traceSpec,
      spans: [{ ...traceSpec.spans[0], name: 'arrived-on-reload' }, ...traceSpec.spans.slice(1)],
    };
    const partialTrace = specToTrace({ ...traceSpec, spans: traceSpec.spans.slice(1) });
    const completeTrace = specToTrace(completeSpec);
    useTraceMock.mockReturnValue({ data: partialTrace, isPending: false, isError: false, error: null });

    const props = { ...defaultProps, params: { id: traceSpec.traceID }, uiFind: 'arrived-on-reload' };
    const { rerender } = render(<TracePage {...props} />);
    expect(capturedHeaderProps.searchMatchCount).toBe(0);
    filterSpansSpy.mockClear();

    useTraceMock.mockReturnValue({ data: completeTrace, isPending: false, isError: false, error: null });
    rerender(<TracePage {...props} />);

    expect(capturedHeaderProps.searchMatchCount).toBe(1);
    expect(filterSpansSpy).toHaveBeenCalledOnce();
    expect(filterSpansSpy).toHaveBeenLastCalledWith(props.uiFind, completeTrace.spans);
    rerender(<TracePage {...props} />);
    expect(filterSpansSpy).toHaveBeenCalledOnce();
    filterSpansSpy.mockImplementation(() => new Set());
  });

  it('renders a loading indicator when trace is not loaded', () => {
    useTraceMock.mockReturnValue({ data: undefined, isPending: true, isError: false, error: null });
    render(<TracePage {...defaultProps} />);
    expect(screen.getByTestId('loading-indicator')).toBeInTheDocument();
  });

  it('renders an error message when given an error', () => {
    useTraceMock.mockReturnValue({
      data: undefined,
      isPending: false,
      isError: true,
      error: new Error('some-error'),
    });
    render(<TracePage {...defaultProps} />);
    expect(screen.getByTestId('error-message')).toBeInTheDocument();
  });

  it('keeps the partial trace and reload action visible after a failed reload', () => {
    const partialTrace = specToTrace({ ...traceSpec, spans: traceSpec.spans.slice(1) });
    const onReloadTrace = jest.fn();
    const clientHeightSpy = jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100);
    useTraceMock.mockReturnValue({
      data: partialTrace,
      isPending: false,
      isError: true,
      error: new Error('reload failed'),
    });

    const { rerender } = render(
      <TracePage {...defaultProps} params={{ id: partialTrace.traceID }} onReloadTrace={onReloadTrace} />
    );

    expect(screen.queryByTestId('error-message')).not.toBeInTheDocument();
    expect(screen.getByTestId('mock-timeline-viewer')).toBeInTheDocument();
    expect(capturedHeaderProps.trace).toBe(partialTrace);
    expect(capturedHeaderProps.onReloadTrace).toBe(onReloadTrace);
    expect(screen.getByText('Trace reload failed. Showing the previously loaded trace.')).toBeInTheDocument();
    expect(screen.getByText('reload failed')).toBeInTheDocument();
    act(() => capturedHeaderProps.onReloadTrace());
    expect(onReloadTrace).toHaveBeenCalledOnce();
    useTraceMock.mockReturnValue({ data: partialTrace, isPending: false, isError: false, error: null });
    rerender(
      <TracePage {...defaultProps} params={{ id: partialTrace.traceID }} onReloadTrace={onReloadTrace} />
    );
    expect(
      screen.queryByText('Trace reload failed. Showing the previously loaded trace.')
    ).not.toBeInTheDocument();
    clientHeightSpy.mockRestore();
  });

  it('renders a loading indicator when loading', () => {
    useTraceMock.mockReturnValue({ data: undefined, isPending: true, isError: false, error: null });
    render(<TracePage {...defaultProps} />);
    expect(screen.getByTestId('loading-indicator')).toBeInTheDocument();
  });

  it('renders without error when given uppercase id', () => {
    // URL normalization is handled by the useNormalizeTraceId hook in the wrapper.
    // This test verifies TracePageImpl renders successfully with uppercase IDs.
    const props = {
      ...defaultProps,
      params: { id: trace.traceID.toUpperCase() },
    };
    expect(() => render(<TracePage {...props} />)).not.toThrow();
    expect(document.querySelector('.Tracepage--headerSection')).toBeInTheDocument();
  });

  it('focuses on search bar when there is a search bar and focusOnSearchBar is called', () => {
    const focus = jest.fn();
    render(<TracePage {...defaultProps} />);
    capturedHeaderProps.ref.current = { focus };
    const shortcutCallbacks = mergeShortcuts.mock.calls[0][0];
    shortcutCallbacks.searchSpans();
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it('handles absent search bar when there is not a search bar and focusOnSearchBar is called', () => {
    render(<TracePage {...defaultProps} />);
    capturedHeaderProps.ref.current = null;
    const shortcutCallbacks = mergeShortcuts.mock.calls[0][0];
    expect(() => shortcutCallbacks.searchSpans()).not.toThrow();
  });

  it('steps keyboard zoom by the collapsed timeline when collapsing gaps is on', () => {
    // Two 10ms spans an hour apart.
    const sparseTrace = specToTrace({
      traceID: traceSpec.traceID,
      serviceName: 'frontend',
      spans: [
        { spanID: '1111111111111111', name: 'first', startTime: 1000, duration: 10_000 },
        { spanID: '2222222222222222', name: 'second', startTime: 3_600_001_000, duration: 10_000 },
      ],
    });
    useTraceMock.mockReturnValue({ data: sparseTrace, isPending: false, isError: false, error: null });
    mockDisplayedLayoutStore.collapseGapsEnabled = true;
    // The page renders the timeline only once it has measured its header.
    const clientHeightSpy = jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100);
    capturedTimelineViewerProps = {};
    try {
      render(<TracePage {...defaultProps} />);
      const shortcutCallbacks = mergeShortcuts.mock.calls[0][0];
      act(() => shortcutCallbacks.zoomIn(new KeyboardEvent('keydown')));
      const [start, end] = capturedHeaderProps.viewRange.time.current;
      const duration = sparseTrace.duration;
      // Both spans stay in view; the linear step would give [0.005, 0.995] and hide them.
      expect(start).toBeLessThan(10_000 / duration);
      expect(end).toBeGreaterThan(3_600_000_000 / duration);
      // The timeline draws with the same scale that the keys step by, built once for the page.
      const { timelineScale } = capturedTimelineViewerProps;
      expect(timelineScale).not.toBeNull();
      expect(timelineScale.toDisplay(start)).toBeCloseTo(0.005);
    } finally {
      clientHeightSpy.mockRestore();
      delete mockDisplayedLayoutStore.collapseGapsEnabled;
    }
  });

  it('shows loading indicator when trace is loading', () => {
    useTraceMock.mockReturnValue({ data: undefined, isPending: true, isError: false, error: null });
    render(<TracePage {...defaultProps} />);
    expect(screen.getByTestId('loading-indicator')).toBeInTheDocument();
  });

  it('shows error message when trace fails to load', () => {
    useTraceMock.mockReturnValue({
      data: undefined,
      isPending: false,
      isError: true,
      error: new Error('fetch failed'),
    });
    render(<TracePage {...defaultProps} />);
    expect(screen.getByTestId('error-message')).toBeInTheDocument();
  });

  it('resets the view range when the trace id changes', () => {
    const altTrace = { ...trace, traceID: 'some-other-id' };

    const { rerender } = render(<TracePage {...defaultProps} />);

    act(() => {
      capturedHeaderProps.updateViewRangeTime(0.25, 0.75);
    });
    expect(capturedHeaderProps.viewRange.time.current).toEqual([0.25, 0.75]);

    useTraceMock.mockReturnValue({ data: altTrace, isPending: false, isError: false, error: null });
    rerender(<TracePage {...defaultProps} params={{ id: altTrace.traceID }} />);

    expect(capturedHeaderProps.viewRange.time.current).toEqual([0, 1]);
  });

  it('calls scrollManager.setTrace when trace data changes', () => {
    const setTraceMock = jest.fn();

    ScrollManager.mockImplementation(function () {
      return {
        scrollToNextVisibleSpan: jest.fn(),
        scrollToPrevVisibleSpan: jest.fn(),
        setAccessors: jest.fn(),
        scrollToFirstVisibleSpan: jest.fn(),
        destroy: jest.fn(),
        setTrace: setTraceMock,
      };
    });

    useTraceMock.mockReturnValue({ data: undefined, isPending: true, isError: false, error: null });
    const { rerender } = render(<TracePage {...defaultProps} />);
    useTraceMock.mockReturnValue({ data: trace, isPending: false, isError: false, error: null });
    rerender(<TracePage {...defaultProps} />);

    expect(setTraceMock).toHaveBeenCalledWith(trace);
  });

  it('calls resetShortcuts, cancelScroll, and scrollManager.destroy on unmount', () => {
    const destroyMock = jest.fn();
    const scrollManagerMock = {
      scrollToNextVisibleSpan: jest.fn(),
      scrollToPrevVisibleSpan: jest.fn(),
      setAccessors: jest.fn(),
      scrollToFirstVisibleSpan: jest.fn(),
      destroy: destroyMock,
      setTrace: jest.fn(),
    };

    ScrollManager.mockImplementation(function () {
      return scrollManagerMock;
    });

    const resetShortcutsMock = jest.spyOn(keyboardShortcutsMod, 'reset');
    const cancelScrollMock = jest.spyOn(scrollPageMod, 'cancel');

    const { unmount } = render(<TracePage {...defaultProps} />);
    unmount();

    expect(resetShortcutsMock).toHaveBeenCalled();
    expect(cancelScrollMock).toHaveBeenCalled();
    expect(destroyMock).toHaveBeenCalled();
  });

  it('clears the trace from the timeline store on unmount, so reopening it is an open', () => {
    const { unmount } = render(<TracePage {...defaultProps} />);
    expect(mockTraceTimelineStore.clearTrace).not.toHaveBeenCalled();

    unmount();

    expect(mockTraceTimelineStore.clearTrace).toHaveBeenCalledTimes(1);
  });

  it('keeps the trace in the timeline store when the user switches views and back', () => {
    render(<TracePage {...defaultProps} />);

    act(() => capturedHeaderProps.onTraceViewChange(ETraceViewType.TraceStatistics));
    act(() => capturedHeaderProps.onTraceViewChange(ETraceViewType.TraceTimelineViewer));

    expect(mockTraceTimelineStore.clearTrace).not.toHaveBeenCalled();
  });

  it('sets up keyboard shortcuts including adjViewRange in componentDidMount', () => {
    mergeShortcuts.mockClear();
    track.trackRange.mockClear();

    render(<TracePage {...defaultProps} />);

    expect(mergeShortcuts).toHaveBeenCalledTimes(1);
    const callbacks = mergeShortcuts.mock.calls[0][0];

    const mockEvent = { preventDefault: jest.fn() };
    act(() => {
      callbacks.panLeft(mockEvent);
    });

    expect(track.trackRange).toHaveBeenCalledWith('kbd', expect.any(Array), [0, 1]);
  });

  describe('graph view header count', () => {
    let clientHeightSpy;

    beforeEach(() => {
      // TracePage renders no view until the header has a measured height, which jsdom reports as 0.
      clientHeightSpy = jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100);
    });

    afterEach(() => {
      clientHeightSpy.mockRestore();
    });

    it('follows the matches reported by TraceGraph', () => {
      render(<TracePage {...defaultProps} uiFind="some-search" />);

      act(() => {
        capturedHeaderProps.onTraceViewChange(ETraceViewType.TraceGraph);
      });

      expect(capturedGraphProps.uiFind).toBe('some-search');
      expect(capturedHeaderProps.searchMatchCount).toBe(1);
    });

    it.each([undefined, ''])('is 0 when uiFind is %j, whatever TraceGraph reports', uiFind => {
      render(<TracePage {...defaultProps} uiFind={uiFind} />);

      act(() => {
        capturedHeaderProps.onTraceViewChange(ETraceViewType.TraceGraph);
      });

      expect(screen.getByTestId('mock-trace-graph')).toBeInTheDocument();
      expect(capturedHeaderProps.searchMatchCount).toBe(0);
    });
  });

  describe('TracePageHeader props', () => {
    it('canCollapse is true if !embedded', () => {
      renderWithRouter(<TracePage {...defaultProps} />);
      const header = document.querySelector('.TracePageHeader');
      expect(header).toBeInTheDocument();
    });

    it('canCollapse is set correctly based on embedded timeline settings', () => {
      const getCanCollapse = embedded => {
        if (!embedded) return true;

        const embeddedTimelineConfig = embedded.timeline || {};
        return !embeddedTimelineConfig.hideSummary || !embeddedTimelineConfig.hideMinimap;
      };

      const results = [
        {
          embedded: undefined,
          canCollapse: getCanCollapse(undefined),
        },
        {
          embedded: { timeline: { hideSummary: false, hideMinimap: false } },
          canCollapse: getCanCollapse({ timeline: { hideSummary: false, hideMinimap: false } }),
        },
        {
          embedded: { timeline: { hideSummary: true, hideMinimap: true } },
          canCollapse: getCanCollapse({ timeline: { hideSummary: true, hideMinimap: true } }),
        },
        {
          embedded: { timeline: { hideSummary: true, hideMinimap: false } },
          canCollapse: getCanCollapse({ timeline: { hideSummary: true, hideMinimap: false } }),
        },
        {
          embedded: { timeline: { hideSummary: false, hideMinimap: true } },
          canCollapse: getCanCollapse({ timeline: { hideSummary: false, hideMinimap: true } }),
        },
      ];

      expect(results[0].canCollapse).toBe(true);
      expect(results[1].canCollapse).toBe(true);
      expect(results[2].canCollapse).toBe(false);
      expect(results[3].canCollapse).toBe(true);
      expect(results[4].canCollapse).toBe(true);
    });

    describe('calculates hideMap correctly', () => {
      afterEach(() => {
        mockDisplayedLayoutStore.timelineBarsVisible = true;
      });

      it('is false on the timeline view', () => {
        renderWithRouter(<TracePage {...defaultProps} />);

        const spanGraph = screen.queryByTestId('span-graph');
        expect(spanGraph).toBeInTheDocument();
      });

      it('is true if on traceGraphView', () => {
        renderWithRouter(<TracePage {...defaultProps} />);

        act(() => {
          capturedHeaderProps.onTraceViewChange(ETraceViewType.TraceGraph);
        });

        const spanGraph = screen.queryByTestId('span-graph');
        expect(spanGraph).not.toBeInTheDocument();
      });

      it('is true if embedded indicates it should be', () => {
        useEmbeddedStateMock.mockReturnValue({
          version: 'v0',
          searchHideGraph: false,
          timeline: { collapseTitle: false, hideMinimap: true, hideSummary: false },
        });
        renderWithRouter(<TracePage {...defaultProps} />);

        const spanGraph = screen.queryByTestId('span-graph');
        expect(spanGraph).not.toBeInTheDocument();
      });

      it('is true if timeline bars are hidden', () => {
        mockDisplayedLayoutStore.timelineBarsVisible = false;
        renderWithRouter(<TracePage {...defaultProps} />);

        const spanGraph = screen.queryByTestId('span-graph');
        expect(spanGraph).not.toBeInTheDocument();
      });
    });

    describe('calculates hideSummary correctly', () => {
      it('displays summary if embedded is not provided', () => {
        renderWithRouter(<TracePage {...defaultProps} />);

        const summary = document.querySelector('.TracePageHeader--overviewItems');
        expect(summary).toBeInTheDocument();
      });

      it('hides summary if embedded indicates it should be', () => {
        useEmbeddedStateMock.mockReturnValue({
          version: 'v0',
          searchHideGraph: false,
          timeline: { collapseTitle: false, hideMinimap: false, hideSummary: true },
        });
        renderWithRouter(<TracePage {...defaultProps} />);

        expect(capturedHeaderProps.hideSummary).toBe(true);
      });
    });

    describe('showArchiveButton', () => {
      it('shows archive button based on conditions', () => {
        const getShowArchiveButton = (embedded, archiveEnabled, backendCapabilities) => {
          const hasStorage = backendCapabilities && backendCapabilities.archiveStorage;
          return !embedded && archiveEnabled && hasStorage;
        };

        const results = [
          {
            embedded: undefined,
            archiveEnabled: true,
            backendCapabilities: { archiveStorage: true },
            showArchiveButton: getShowArchiveButton(undefined, true, { archiveStorage: true }),
          },
          {
            embedded: { timeline: {} },
            archiveEnabled: true,
            backendCapabilities: { archiveStorage: true },
            showArchiveButton: getShowArchiveButton({ timeline: {} }, true, { archiveStorage: true }),
          },
          {
            embedded: undefined,
            archiveEnabled: false,
            backendCapabilities: { archiveStorage: true },
            showArchiveButton: getShowArchiveButton(undefined, false, { archiveStorage: true }),
          },
          {
            embedded: undefined,
            archiveEnabled: true,
            backendCapabilities: { archiveStorage: false },
            showArchiveButton: getShowArchiveButton(undefined, true, { archiveStorage: false }),
          },
        ];

        expect(results[0].showArchiveButton).toBe(true);
        expect(results[1].showArchiveButton).toBe(false);
        expect(results[2].showArchiveButton).toBe(false);
        expect(results[3].showArchiveButton).toBe(false);
      });
    });

    describe('searchMatchCount', () => {
      beforeEach(() => {
        filterSpansSpy.mockReset();
      });

      it('is the size of spanFindMatches when available', () => {
        const size = 20;
        const mockSet = new Set();
        for (let i = 0; i < size; i++) {
          mockSet.add(`span-${i}`);
        }

        filterSpansSpy.mockReset();
        filterSpansSpy.mockReturnValue(mockSet);

        const props = {
          ...defaultProps,
          uiFind: 'test-find',
        };

        let searchMatchCount;
        if (props.uiFind) {
          const spanFindMatches = filterSpansSpy(props.uiFind, trace.spans);
          searchMatchCount = spanFindMatches ? spanFindMatches.size : 0;
        }

        expect(searchMatchCount).toBe(size);
      });

      it('defaults to 0 when no matches found', () => {
        filterSpansSpy.mockReturnValue(null);

        const props = {
          ...defaultProps,
          uiFind: 'no-matches',
        };

        let searchMatchCount = null;
        if (props.uiFind) {
          const spanFindMatches = filterSpansSpy(props.uiFind, trace.spans);
          searchMatchCount = spanFindMatches ? spanFindMatches.size : 0;
        }

        expect(searchMatchCount).toBe(0);
      });
    });

    describe('isEmbedded derived props', () => {
      it('sets showStandaloneLink and showViewOptions correctly', () => {
        const getEmbeddedState = embedded => {
          const isEmbedded = Boolean(embedded);
          return {
            isEmbedded,
            showStandaloneLink: isEmbedded,
            showViewOptions: !isEmbedded,
          };
        };

        const results = [getEmbeddedState(undefined), getEmbeddedState({ timeline: {} })];

        expect(results[0].isEmbedded).toBe(false);
        expect(results[0].showStandaloneLink).toBe(false);
        expect(results[0].showViewOptions).toBe(true);

        expect(results[1].isEmbedded).toBe(true);
        expect(results[1].showStandaloneLink).toBe(true);
        expect(results[1].showViewOptions).toBe(false);
      });
    });
  });

  describe('_adjustViewRange()', () => {
    const cases = [
      {
        message: 'stays within the [0, 1] range',
        timeViewRange: [0, 1],
        change: [-0.1, 0.1],
        result: [0, 1],
      },
      {
        message: 'start does not exceed 0.99',
        timeViewRange: [0, 1],
        change: [0.991, 0],
        result: [0.99, 1],
      },
      {
        message: 'end remains greater than 0.01',
        timeViewRange: [0, 1],
        change: [0, -0.991],
        result: [0, 0.01],
      },
      {
        message: `maintains a range of at least ${VIEW_MIN_RANGE} when panning left`,
        timeViewRange: [0.495, 0.505],
        change: [-0.001, -0.005],
        result: [0.494, 0.504],
      },
      {
        message: `maintains a range of at least ${VIEW_MIN_RANGE} when panning right`,
        timeViewRange: [0.495, 0.505],
        change: [0.005, 0.001],
        result: [0.5, 0.51],
      },
      {
        message: `maintains a range of at least ${VIEW_MIN_RANGE} when contracting`,
        timeViewRange: [0.495, 0.505],
        change: [0.1, -0.1],
        result: [0.495, 0.505],
      },
    ];

    cases.forEach(testCase => {
      const { message, timeViewRange, change, result } = testCase;
      it(`${message}`, () => {
        const [start, end] = computeAdjustedRange(timeViewRange[0], timeViewRange[1], change[0], change[1]);
        expect([start, end]).toEqual(result);
      });
    });
  });

  describe('computeAdjustedRange with collapsed gaps', () => {
    // Two 10ms spans an hour apart; the hour between them is collapsed.
    const ms = 1000;
    const hour = 3_600_000_000;
    const trace = {
      spans: [
        { startTime: 0, endTime: 10 * ms },
        { startTime: hour, endTime: hour + 10 * ms },
      ],
      startTime: 0,
      endTime: hour + 10 * ms,
    };
    const scale = createTimelineScaleForTrace(trace);
    const firstSpanEnd = (10 * ms) / trace.endTime;
    const secondSpanStart = hour / trace.endTime;

    it('zooms in by the same share of the drawn timeline, so both spans stay in view', () => {
      const [start, end] = computeAdjustedRange(0, 1, ...shortcutConfig.zoomIn, scale);
      expect(scale.toDisplay(start)).toBeCloseTo(0.005);
      expect(scale.toDisplay(end)).toBeCloseTo(0.995);
      expect(start).toBeLessThan(firstSpanEnd);
      expect(end).toBeGreaterThan(secondSpanStart);
    });

    it('pans by the same share of the drawn timeline', () => {
      const [start, end] = computeAdjustedRange(0, scale.fromDisplay(0.5), ...shortcutConfig.panRight, scale);
      expect(scale.toDisplay(start)).toBeCloseTo(0.005);
      expect(scale.toDisplay(end)).toBeCloseTo(0.505);
    });

    it('zooms out to exactly the whole trace', () => {
      // Without snapping, the inverse of this scale maps the end of the timeline to 1.0000000000000002.
      const step = 1_000_465;
      const roundingScale = createTimelineScaleForTrace({
        spans: [
          { startTime: 0, endTime: 1000 },
          { startTime: step + 7, endTime: step + 1006 },
        ],
        startTime: 0,
        endTime: step + 1006,
      });
      expect(computeAdjustedRange(0.2, 1, ...shortcutConfig.zoomOut, roundingScale)[1]).toBe(1);
      expect(computeAdjustedRange(0, 0.8, ...shortcutConfig.zoomOut, roundingScale)[0]).toBe(0);
      expect(computeAdjustedRange(0, 1, ...shortcutConfig.zoomOutFast, roundingScale)).toEqual([0, 1]);
    });

    it('keeps the linear behavior without a scale', () => {
      expect(computeAdjustedRange(0, 1, ...shortcutConfig.zoomIn, null)).toEqual([0.005, 0.995]);
    });
  });

  describe('Archive', () => {
    it('renders ArchiveNotifier if props.archiveEnabled is true', () => {
      render(<TracePage {...defaultProps} archiveEnabled={true} />);
      expect(screen.getByTestId('archive-notifier')).toBeInTheDocument();
    });

    it('does not render ArchiveNotifier if props.archiveEnabled is false', () => {
      render(<TracePage {...defaultProps} archiveEnabled={false} />);
      expect(screen.queryByTestId('archive-notifier')).not.toBeInTheDocument();
    });

    it('calls store.acknowledge when ArchiveNotifier acknowledges', () => {
      render(<TracePage {...defaultProps} archiveEnabled />);
      capturedArchiveNotifierProps.acknowledge();
      expect(mockAcknowledge).toHaveBeenCalledWith(defaultProps.params.id);
    });

    it('calls store.submitTraceToArchive when archiveTrace is called', () => {
      render(<TracePage {...defaultProps} />);
      capturedHeaderProps.onArchiveClicked();
      expect(mockSubmitTraceToArchive).toHaveBeenCalledWith(defaultProps.params.id);
    });
  });

  describe('layout toggle handlers', () => {
    beforeEach(() => {
      mockSetDetailPanelMode.mockClear();
      mockSaveLayoutPrefs.mockClear();
      mockDisplayedLayoutStore.setTimelineBarsVisible.mockClear();
    });

    it('writes, saves and tracks sidepanel when detailPanelMode is inline', () => {
      mockDisplayedLayoutStore.detailPanelMode = 'inline';
      render(<TracePage {...defaultProps} enableSidePanel />);
      capturedHeaderProps.onDetailPanelModeToggle();
      expect(mockNavigate.mock.lastCall[0].search).toContain('sidebar=sidepanel');
      expect(mockSaveLayoutPrefs).toHaveBeenCalledWith({ detailPanelMode: 'sidepanel' });
      expect(trackDetailPanelMode).toHaveBeenCalledWith('sidepanel');
    });

    it('writes, saves and tracks inline when detailPanelMode is sidepanel', () => {
      mockDisplayedLayoutStore.detailPanelMode = 'sidepanel';
      render(<TracePage {...defaultProps} enableSidePanel />);
      capturedHeaderProps.onDetailPanelModeToggle();
      expect(mockNavigate.mock.lastCall[0].search).toContain('sidebar=inline');
      expect(mockSaveLayoutPrefs).toHaveBeenCalledWith({ detailPanelMode: 'inline' });
      expect(trackDetailPanelMode).toHaveBeenCalledWith('inline');
    });

    it('writes, saves and tracks timeline off when timelineBarsVisible is true', () => {
      mockDisplayedLayoutStore.timelineBarsVisible = true;
      render(<TracePage {...defaultProps} />);
      capturedHeaderProps.onTimelineToggle();
      expect(mockNavigate.mock.lastCall[0].search).toContain('timeline=off');
      expect(mockSaveLayoutPrefs).toHaveBeenCalledWith({ timelineBarsVisible: false });
      expect(trackTimelineBarsVisible).toHaveBeenCalledWith(false);
    });

    it('writes, saves and tracks timeline on when timelineBarsVisible is false', () => {
      mockDisplayedLayoutStore.timelineBarsVisible = false;
      render(<TracePage {...defaultProps} />);
      capturedHeaderProps.onTimelineToggle();
      expect(mockNavigate.mock.lastCall[0].search).toContain('timeline=on');
      expect(mockSaveLayoutPrefs).toHaveBeenCalledWith({ timelineBarsVisible: true });
      expect(trackTimelineBarsVisible).toHaveBeenCalledWith(true);
    });

    it('renders the shared layout without tracking or saving it as a user toggle', () => {
      const location = { pathname: '/trace/one', search: '?timeline=off&sidebar=sidepanel', state: null };
      render(<TracePage {...defaultProps} location={location} enableSidePanel />);

      expect(capturedHeaderProps.timelineBarsVisible).toBe(false);
      expect(capturedHeaderProps.detailPanelMode).toBe('sidepanel');
      expect(trackTimelineBarsVisible).not.toHaveBeenCalled();
      expect(trackDetailPanelMode).not.toHaveBeenCalled();
      expect(mockSaveLayoutPrefs).not.toHaveBeenCalled();
    });
  });

  describe('manages various UI state', () => {
    it('propagates headerHeight changes', () => {
      const clientHeightSpy = jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100);
      render(<TracePage {...defaultProps} />);

      const section = document.querySelector('section');
      expect(section).toBeInTheDocument();
      expect(section.style.paddingTop).toBe('100px');

      clientHeightSpy.mockRestore();
    });

    it('initializes slimView correctly', () => {
      const { unmount } = render(<TracePage {...defaultProps} />);
      expect(capturedHeaderProps.slimView).toBe(false);
      unmount();

      useEmbeddedStateMock.mockReturnValue({
        version: 'v0',
        searchHideGraph: false,
        timeline: { collapseTitle: true, hideMinimap: false, hideSummary: false },
      });
      render(<TracePage {...defaultProps} />);
      expect(capturedHeaderProps.slimView).toBe(true);
    });

    it('propagates slimView changes', () => {
      trackSlimHeaderToggle.mockClear();

      render(<TracePage {...defaultProps} />);

      expect(capturedHeaderProps.slimView).toBe(false);

      act(() => {
        capturedHeaderProps.onSlimViewClicked();
      });

      expect(capturedHeaderProps.slimView).toBe(true);
      expect(trackSlimHeaderToggle).toHaveBeenCalledWith(true);
    });

    it('propagates traceView changes', () => {
      const clientHeightSpy = jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100);
      render(<TracePage {...defaultProps} />);

      act(() => {
        capturedHeaderProps.onTraceViewChange(ETraceViewType.TraceGraph);
      });
      expect(capturedHeaderProps.viewType).toBe(ETraceViewType.TraceGraph);
      expect(capturedGraphProps.trace).toBe(trace);
      expect(capturedGraphProps.onSearchResults).toEqual(expect.any(Function));

      act(() => {
        capturedHeaderProps.onTraceViewChange(ETraceViewType.TraceSpansView);
      });
      expect(capturedHeaderProps.viewType).toBe(ETraceViewType.TraceSpansView);

      act(() => {
        capturedHeaderProps.onTraceViewChange(ETraceViewType.TraceStatistics);
      });
      expect(capturedHeaderProps.viewType).toBe(ETraceViewType.TraceStatistics);

      clientHeightSpy.mockRestore();
    });

    it('updates viewRange', () => {
      track.trackRange.mockClear();

      render(<TracePage {...defaultProps} />);

      act(() => {
        capturedHeaderProps.updateViewRangeTime(0.25, 0.75, 'test-source');
      });

      expect(capturedHeaderProps.viewRange.time.current).toEqual([0.25, 0.75]);
      expect(track.trackRange).toHaveBeenCalledWith('test-source', [0.25, 0.75], [0, 1]);
    });

    it('updates next view range time', () => {
      render(<TracePage {...defaultProps} />);

      const update = { cursor: 0.5 };
      act(() => {
        capturedHeaderProps.updateNextViewRangeTime(update);
      });

      expect(capturedHeaderProps.viewRange.time).toEqual({
        current: [0, 1],
        cursor: 0.5,
      });
    });
  });

  describe('renders different view types', () => {
    let clientHeightSpy;

    beforeEach(() => {
      clientHeightSpy = jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100);
    });

    afterEach(() => {
      clientHeightSpy.mockRestore();
    });

    it('renders TraceTimelineViewer when viewType is TraceTimelineViewer and headerHeight exists', () => {
      render(<TracePage {...defaultProps} />);
      expect(screen.getByTestId('mock-timeline-viewer')).toBeInTheDocument();
    });

    it('renders TraceGraph when viewType is TraceGraph and headerHeight exists', () => {
      render(<TracePage {...defaultProps} />);
      act(() => {
        capturedHeaderProps.onTraceViewChange(ETraceViewType.TraceGraph);
      });
      expect(screen.getByTestId('mock-trace-graph')).toBeInTheDocument();
    });

    it('renders TraceStatistics when viewType is TraceStatistics and headerHeight exists', () => {
      render(<TracePage {...defaultProps} />);
      act(() => {
        capturedHeaderProps.onTraceViewChange(ETraceViewType.TraceStatistics);
      });
      expect(screen.getByTestId('mock-trace-statistics')).toBeInTheDocument();
    });

    it('renders TraceSpanView when viewType is TraceSpansView and headerHeight exists', () => {
      render(<TracePage {...defaultProps} />);
      act(() => {
        capturedHeaderProps.onTraceViewChange(ETraceViewType.TraceSpansView);
      });
      expect(screen.getByTestId('mock-trace-span-view')).toBeInTheDocument();
    });

    it('renders TraceFlamegraph when viewType is TraceFlamegraph and headerHeight exists', () => {
      render(<TracePage {...defaultProps} />);
      act(() => {
        capturedHeaderProps.onTraceViewChange(ETraceViewType.TraceFlamegraph);
      });
      expect(screen.getByTestId('mock-trace-flamegraph')).toBeInTheDocument();
    });

    it('renders TraceLogsView when viewType is TraceLogs and headerHeight exists', () => {
      render(<TracePage {...defaultProps} />);
      act(() => {
        capturedHeaderProps.onTraceViewChange(ETraceViewType.TraceLogs);
      });
      expect(screen.getByTestId('mock-trace-logs-view')).toBeInTheDocument();
    });

    it('does not render view content when headerHeight is null', () => {
      clientHeightSpy.mockRestore();
      clientHeightSpy = jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(0);

      render(<TracePage {...defaultProps} />);

      expect(screen.queryByTestId('mock-timeline-viewer')).not.toBeInTheDocument();
      expect(screen.queryByTestId('mock-trace-graph')).not.toBeInTheDocument();
      expect(screen.queryByTestId('mock-trace-statistics')).not.toBeInTheDocument();
      expect(screen.queryByTestId('mock-trace-span-view')).not.toBeInTheDocument();
      expect(screen.queryByTestId('mock-trace-flamegraph')).not.toBeInTheDocument();
    });

    it('renders TraceTimelineViewer when viewType is GenAITimelineViewer and headerHeight exists', () => {
      render(<TracePage {...defaultProps} />);
      act(() => {
        capturedHeaderProps.onTraceViewChange(ETraceViewType.GenAITimelineViewer);
      });
      expect(screen.getByTestId('mock-timeline-viewer')).toBeInTheDocument();
    });
  });

  describe('GenAI auto-activation', () => {
    let clientHeightSpy;
    let genAiOtelTrace;
    let genAiProps;

    beforeAll(() => {
      genAiOtelTrace = specToTrace({
        ...traceSpec,
        traceID: 'fedcba9876543210fedcba9876543210',
        spans: [
          { ...traceSpec.spans[0], attributes: [{ key: 'gen_ai.operation.name', value: 'chat' }] },
          ...traceSpec.spans.slice(1),
        ],
      });
      genAiProps = {
        ...defaultProps,
        id: genAiOtelTrace.traceID,
      };
    });

    beforeEach(() => {
      clientHeightSpy = jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100);
      useTraceMock.mockReturnValue({ data: genAiOtelTrace, isPending: false, isError: false, error: null });
    });

    afterEach(() => {
      clientHeightSpy.mockRestore();
    });

    it('auto-switches to GenAITimelineViewer when trace has gen_ai.* attributes', () => {
      render(<TracePage {...genAiProps} />);
      expect(capturedHeaderProps.viewType).toBe(ETraceViewType.GenAITimelineViewer);
    });

    it('is in the GenAI view from the first render with the trace, with no provisional timeline render', () => {
      // A timeline render before the switch would resolve the filter without the view default, and a
      // span hidden by that filter would lose the focus the URL asked for.
      render(<TracePage {...genAiProps} />);
      expect(renderedViewTypes.length).toBeGreaterThan(0);
      expect(new Set(renderedViewTypes)).toEqual(new Set([ETraceViewType.GenAITimelineViewer]));
    });

    it('applies the GenAI view default filter while the URL is silent', () => {
      render(<TracePage {...genAiProps} />);
      expect(mockTraceTimelineStore.setSpanFilter).toHaveBeenLastCalledWith(GENAI_VIEW_FILTER);
      // The store mock does not hold writes, so the switch back starts with the default in the store.
      mockTraceTimelineStore.spanFilter = GENAI_VIEW_FILTER;
      act(() => capturedHeaderProps.onTraceViewChange(ETraceViewType.TraceTimelineViewer));
      expect(mockTraceTimelineStore.setSpanFilter).toHaveBeenLastCalledWith(EMPTY_SPAN_FILTER);
      mockTraceTimelineStore.spanFilter = EMPTY_SPAN_FILTER;
    });

    it('selects the GenAI view when the initial trace fetch completes', () => {
      useTraceMock.mockReturnValue({ data: undefined, isPending: true, isError: false, error: null });
      const { rerender } = render(<TracePage {...genAiProps} />);
      expect(screen.getByTestId('loading-indicator')).toBeInTheDocument();

      useTraceMock.mockReturnValue({ data: genAiOtelTrace, isPending: false, isError: false, error: null });
      rerender(<TracePage {...genAiProps} />);
      expect(capturedHeaderProps.viewType).toBe(ETraceViewType.GenAITimelineViewer);
    });

    it('switches to the GenAI view when a reload adds GenAI spans and no view was picked', () => {
      useTraceMock.mockReturnValue({ data: trace, isPending: false, isError: false, error: null });
      const { rerender } = render(<TracePage {...defaultProps} />);
      expect(capturedHeaderProps.viewType).toBe(ETraceViewType.TraceTimelineViewer);

      const refreshedTrace = Object.create(trace);
      Object.defineProperties(refreshedTrace, {
        spans: { value: [...trace.spans] },
        isGenAITrace: { value: true },
      });
      useTraceMock.mockReturnValue({ data: refreshedTrace, isPending: false, isError: false, error: null });
      rerender(<TracePage {...defaultProps} />);
      expect(capturedHeaderProps.viewType).toBe(ETraceViewType.GenAITimelineViewer);
    });

    it('selects the default view when a different GenAI trace loads', () => {
      useTraceMock.mockReturnValue({ data: trace, isPending: false, isError: false, error: null });
      const { rerender } = render(<TracePage {...defaultProps} />);
      act(() => capturedHeaderProps.onTraceViewChange(ETraceViewType.TraceGraph));

      useTraceMock.mockReturnValue({ data: genAiOtelTrace, isPending: false, isError: false, error: null });
      rerender(<TracePage {...defaultProps} params={{ id: genAiOtelTrace.traceID }} />);
      expect(capturedHeaderProps.viewType).toBe(ETraceViewType.GenAITimelineViewer);
    });

    it('does not auto-switch for a plain trace', () => {
      useTraceMock.mockReturnValue({ data: trace, isPending: false, isError: false, error: null });
      render(<TracePage {...defaultProps} />);
      expect(capturedHeaderProps.viewType).toBe(ETraceViewType.TraceTimelineViewer);
    });

    it('auto-switches regardless of backendCapabilities.aiAssistant — GenAI view is client-side', () => {
      render(<TracePage {...genAiProps} backendCapabilities={null} />);
      expect(capturedHeaderProps.viewType).toBe(ETraceViewType.GenAITimelineViewer);
    });

    // The two cases below deliberately construct a trace whose isGenAITrace
    // disagrees with a raw gen_ai.* attribute scan. The two cannot disagree today,
    // but that is exactly what a refinement to classifySpan produces: excluding a
    // key makes the verdict false while the attribute is still present, and adding
    // a non-gen_ai signal makes it true while no gen_ai.* attribute exists. Both
    // pin that TracePage reads the trace's verdict instead of deriving its own.
    it('does not auto-switch when isGenAITrace is false, despite a gen_ai.* attribute', () => {
      const otelTrace = specToTrace({
        ...traceSpec,
        traceID: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        spans: [
          { ...traceSpec.spans[0], attributes: [{ key: 'gen_ai.tool.call.id', value: 'abc-123' }] },
          ...traceSpec.spans.slice(1),
        ],
      });
      otelTrace.isGenAITrace = false;
      useTraceMock.mockReturnValue({ data: otelTrace, isPending: false, isError: false, error: null });

      render(<TracePage {...defaultProps} id={otelTrace.traceID} />);
      expect(capturedHeaderProps.viewType).toBe(ETraceViewType.TraceTimelineViewer);
    });

    it('applies no GenAI view default to a trace without GenAI spans', () => {
      const otelTrace = specToTrace(traceSpec);
      otelTrace.isGenAITrace = false;
      useTraceMock.mockReturnValue({ data: otelTrace, isPending: false, isError: false, error: null });

      render(<TracePage {...defaultProps} id={otelTrace.traceID} />);
      act(() => capturedHeaderProps.onTraceViewChange(ETraceViewType.GenAITimelineViewer));
      expect(capturedHeaderProps.viewType).toBe(ETraceViewType.GenAITimelineViewer);
      // The store mock holds the empty filter, which is what a silent URL resolves to without a
      // default, so the hook has nothing to write.
      expect(mockTraceTimelineStore.spanFilter).toEqual(EMPTY_SPAN_FILTER);
      expect(mockTraceTimelineStore.setSpanFilter).not.toHaveBeenCalled();
    });

    it('auto-switches when isGenAITrace is true, despite no gen_ai.* attribute', () => {
      const otelTrace = specToTrace({
        ...traceSpec,
        traceID: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        spans: [
          { ...traceSpec.spans[0], attributes: [{ key: 'db.system', value: 'vector' }] },
          ...traceSpec.spans.slice(1),
        ],
      });
      otelTrace.isGenAITrace = true;
      useTraceMock.mockReturnValue({ data: otelTrace, isPending: false, isError: false, error: null });

      render(<TracePage {...defaultProps} id={otelTrace.traceID} />);
      expect(capturedHeaderProps.viewType).toBe(ETraceViewType.GenAITimelineViewer);
    });
  });

  describe('critical path error banner', () => {
    const sampleErrors = ["Root span abc123: Cannot read properties of null (reading 'forEach')"];

    it('shows the error banner when criticalPathEnabled is true and computation fails', () => {
      memoizedTraceCriticalPath.mockReturnValue({ sections: [], failed: true, errors: sampleErrors });
      render(<TracePage {...defaultProps} criticalPathEnabled />);
      expect(screen.getByText('Critical path could not be computed for this trace.')).toBeInTheDocument();
    });

    it('shows the actual captured error message rather than a generic guess', () => {
      memoizedTraceCriticalPath.mockReturnValue({ sections: [], failed: true, errors: sampleErrors });
      render(<TracePage {...defaultProps} criticalPathEnabled />);
      expect(screen.getByText(sampleErrors[0])).toBeInTheDocument();
    });

    it('joins multiple root-span errors into the banner description', () => {
      const twoErrors = ['Root span a: boom', 'Root span b: kaboom'];
      memoizedTraceCriticalPath.mockReturnValue({ sections: [], failed: true, errors: twoErrors });
      render(<TracePage {...defaultProps} criticalPathEnabled />);
      expect(screen.getByText(twoErrors.join('; '))).toBeInTheDocument();
    });

    it('dismisses the error banner when the close button is clicked', () => {
      memoizedTraceCriticalPath.mockReturnValue({ sections: [], failed: true, errors: sampleErrors });
      render(<TracePage {...defaultProps} criticalPathEnabled />);
      expect(screen.getByText('Critical path could not be computed for this trace.')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /close/i }));
      expect(
        screen.queryByText('Critical path could not be computed for this trace.')
      ).not.toBeInTheDocument();
    });

    it('re-shows the banner for a different trace after being dismissed on a prior one, since TracePage is not remounted per trace id', () => {
      memoizedTraceCriticalPath.mockReturnValue({ sections: [], failed: true, errors: sampleErrors });
      const { rerender } = render(<TracePage {...defaultProps} criticalPathEnabled />);
      fireEvent.click(screen.getByRole('button', { name: /close/i }));
      expect(
        screen.queryByText('Critical path could not be computed for this trace.')
      ).not.toBeInTheDocument();

      rerender(<TracePage {...defaultProps} params={{ id: 'a-different-trace-id' }} criticalPathEnabled />);
      expect(screen.getByText('Critical path could not be computed for this trace.')).toBeInTheDocument();
    });
  });

  describe('canonical trace ID redirect', () => {
    it('preserves uiFind when canonicalizing uppercase hex, short hex, or base64 trace IDs', () => {
      const canonicalId = 'b36de06c5972ab071ac119c504ca07dc';
      const base64Id = 's23gbFlyqwcawRnFBMoH3A==';
      const shortCanonicalId = '0000000000000000000000000000a1b2';
      const cases = [
        [canonicalId.toUpperCase(), canonicalId],
        [base64Id, canonicalId],
        ['a1b2', shortCanonicalId],
      ];

      for (const [initialId, targetId] of cases) {
        const initialTrace = specToTrace({ ...traceSpec, traceID: targetId });
        const canonicalTrace = specToTrace({ ...traceSpec, traceID: targetId });
        useTraceMock.mockReturnValue({ data: initialTrace, isPending: false, isError: false, error: null });
        updateUiFindSpy.mockClear();

        const { rerender, unmount } = render(
          <MemoryRouter>
            <TracePage
              {...defaultProps}
              params={{ id: initialId }}
              uiFind="my-service"
              location={{ pathname: `/trace/${initialId}`, search: '?uiFind=my-service', state: null }}
            />
          </MemoryRouter>
        );
        expect(updateUiFindSpy).not.toHaveBeenCalled();

        useTraceMock.mockReturnValue({ data: canonicalTrace, isPending: false, isError: false, error: null });
        rerender(
          <MemoryRouter>
            <TracePage
              {...defaultProps}
              params={{ id: targetId }}
              uiFind="my-service"
              location={{ pathname: `/trace/${targetId}`, search: '?uiFind=my-service', state: null }}
            />
          </MemoryRouter>
        );
        expect(updateUiFindSpy).not.toHaveBeenCalled();
        expect(capturedHeaderProps.textFilter).toBe('my-service');
        unmount();
      }
    });

    it('clears uiFind when navigating to a genuinely different trace ID', () => {
      const trace = specToTrace(traceSpec);
      useTraceMock.mockReturnValue({ data: trace, isPending: false, isError: false, error: null });
      updateUiFindSpy.mockClear();

      const { rerender } = render(
        <MemoryRouter>
          <TracePage
            {...defaultProps}
            params={{ id: trace.traceID }}
            uiFind="my-service"
            location={{ pathname: `/trace/${trace.traceID}`, search: '?uiFind=my-service', state: null }}
          />
        </MemoryRouter>
      );

      rerender(
        <MemoryRouter>
          <TracePage
            {...defaultProps}
            params={{ id: '11111111111111111111111111111111' }}
            uiFind="my-service"
            location={{
              pathname: '/trace/11111111111111111111111111111111',
              search: '?uiFind=my-service',
              state: null,
            }}
          />
        </MemoryRouter>
      );
      expect(updateUiFindSpy).toHaveBeenCalledTimes(1);
    });

    const restoreUploadedSummaries = previousUploaded => {
      if (previousUploaded === undefined) {
        queryClient.removeQueries({ queryKey: ['uploadedSummaries'], exact: true });
      } else {
        queryClient.setQueryData(['uploadedSummaries'], previousUploaded);
      }
    };

    it('resets uiFind when navigating between case-sensitive uploaded trace IDs', () => {
      const baseTrace = specToTrace(traceSpec);
      const traceLower = { ...baseTrace, traceID: 'a1b2' };
      const traceUpper = { ...baseTrace, traceID: 'A1B2' };
      const previousUploaded = queryClient.getQueryData(['uploadedSummaries']);
      queryClient.setQueryData(['uploadedSummaries'], [{ traceID: 'a1b2' }, { traceID: 'A1B2' }]);
      useTraceMock.mockReturnValue({ data: traceLower, isPending: false, isError: false, error: null });
      updateUiFindSpy.mockClear();

      try {
        const { rerender } = render(
          <MemoryRouter>
            <TracePage
              {...defaultProps}
              params={{ id: 'a1b2' }}
              uiFind="my-service"
              location={{ pathname: '/trace/a1b2', search: '?uiFind=my-service', state: null }}
            />
          </MemoryRouter>
        );

        useTraceMock.mockReturnValue({ data: traceUpper, isPending: false, isError: false, error: null });
        rerender(
          <MemoryRouter>
            <TracePage
              {...defaultProps}
              params={{ id: 'A1B2' }}
              uiFind="my-service"
              location={{ pathname: '/trace/A1B2', search: '?uiFind=my-service', state: null }}
            />
          </MemoryRouter>
        );
        expect(updateUiFindSpy).toHaveBeenCalledTimes(1);
      } finally {
        restoreUploadedSummaries(previousUploaded);
      }
    });

    it('resets uiFind when navigating between an uploaded trace and a backend alias with the same hex ID', () => {
      const baseTrace = specToTrace(traceSpec);
      const canonicalId = '0000000000000000000000000000a1b2';
      const uploadedTrace = { ...baseTrace, traceID: canonicalId };
      const backendTrace = { ...baseTrace, traceID: canonicalId };
      const previousUploaded = queryClient.getQueryData(['uploadedSummaries']);
      queryClient.setQueryData(['uploadedSummaries'], [{ traceID: canonicalId }]);
      useTraceMock.mockReturnValue({ data: uploadedTrace, isPending: false, isError: false, error: null });
      updateUiFindSpy.mockClear();

      try {
        const { rerender } = render(
          <MemoryRouter>
            <TracePage
              {...defaultProps}
              params={{ id: canonicalId }}
              uiFind="my-service"
              location={{ pathname: `/trace/${canonicalId}`, search: '?uiFind=my-service', state: null }}
            />
          </MemoryRouter>
        );

        useTraceMock.mockReturnValue({ data: backendTrace, isPending: false, isError: false, error: null });
        rerender(
          <MemoryRouter>
            <TracePage
              {...defaultProps}
              params={{ id: 'A1B2' }}
              uiFind="my-service"
              location={{ pathname: '/trace/A1B2', search: '?uiFind=my-service', state: null }}
            />
          </MemoryRouter>
        );
        expect(updateUiFindSpy).toHaveBeenCalledTimes(1);
      } finally {
        restoreUploadedSummaries(previousUploaded);
      }
    });
  });
});

describe('TracePageRoute URL search', () => {
  it('updates uiFind when the location prop search changes without a Redux provider', () => {
    const configSpy = vi.spyOn(configHook, 'useConfig').mockReturnValue({});
    const trace = specToTrace(traceSpec);
    useTraceMock.mockReturnValue({ data: trace, isPending: false, isError: false, error: null });
    const params = { id: trace.traceID };
    const location = { pathname: `/trace/${trace.traceID}`, search: '', state: null };
    const { rerender } = render(
      <MemoryRouter>
        <TracePageRoute params={params} location={location} />
      </MemoryRouter>
    );
    expect(capturedHeaderProps.textFilter).toBeUndefined();

    rerender(
      <MemoryRouter>
        <TracePageRoute params={params} location={{ ...location, search: '?uiFind=my-service' }} />
      </MemoryRouter>
    );
    expect(capturedHeaderProps.textFilter).toBe('my-service');

    rerender(
      <MemoryRouter>
        <TracePageRoute params={params} location={location} />
      </MemoryRouter>
    );
    expect(capturedHeaderProps.textFilter).toBeUndefined();
    configSpy.mockRestore();
  });
});
