// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { useEmbeddedStateMock, getConfigMock, useSearchTracesMock, useTracesMock } = vi.hoisted(() => ({
  useEmbeddedStateMock: jest.fn().mockReturnValue(null),
  getConfigMock: jest.fn(() => ({
    disableFileUploadControl: false,
    tracking: {
      gaID: null,
      trackErrors: false,
      customWebAnalytics: null,
    },
  })),
  useSearchTracesMock: jest.fn(() => ({ data: undefined, isFetching: false, error: null })),
  useTracesMock: jest.fn(() => new Map()),
}));

// Capture last props passed to SearchResults and FileLoader so tests can inspect/invoke them.
let lastSearchResultsProps = null;
let lastFileLoaderProps = null;

vi.mock('./SearchResults', () => ({
  default: jest.fn(props => {
    lastSearchResultsProps = props;
    // Render a loading indicator so existing tests that check for it still work.
    return props.loading ? React.createElement('div', { className: 'LoadingIndicator' }) : null;
  }),
}));

vi.mock('./FileLoader', () => ({
  default: jest.fn(props => {
    lastFileLoaderProps = props;
    return null;
  }),
}));

vi.mock('../../stores/embedded-store', () => ({
  useEmbeddedState: (...args) => useEmbeddedStateMock(...args),
}));

vi.mock('../../utils/config/get-config', () => ({
  default: (...args) => getConfigMock(...args),
}));

vi.mock('../../api/v3/client', () => ({
  jaegerClient: {
    fetchServices: jest.fn(() => Promise.resolve([])),
    fetchSpanNames: jest.fn(() => Promise.resolve([])),
  },
}));

vi.mock('../../hooks/useTraceLoading', () => ({
  useTraces: (...args) => useTracesMock(...args),
  useTrace: jest.fn(),
  getCachedTrace: jest.fn(),
  populateTraceCache: jest.fn(),
  reloadBackendTrace: jest.fn(),
}));

vi.mock('../../hooks/useTraceDiscovery', () => ({
  useServices: jest.fn(() => ({ data: [], isLoading: false })),
  useSpanNames: jest.fn(() => ({ data: [], isLoading: false })),
  useSearchTraces: (...args) => useSearchTracesMock(...args),
  useIsSearchFetching: jest.fn(() => false),
}));

import React from 'react';
import { render, act, fireEvent, screen, waitFor, renderHook } from '@testing-library/react';
import '@testing-library/jest-dom';
import { SearchTracePageImpl as SearchTracePage } from './index';
import { useServices } from '../../hooks/useTraceDiscovery';
import { ALL_SERVICES } from '../../constants/search-form';
import { fetchedState } from '../../constants';
import { useTraceDiffStore } from '../../stores/trace-diff-store';
import { useClearUploadedTraces } from './useUploadedTraces';
import { useSearchPanelStore, LS_WIDTH_KEY, LS_COLLAPSED_KEY } from './search-panel-store';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
    },
  },
});

const AllProvider = ({ children, initialEntries = ['/search'] }) => (
  <QueryClientProvider client={queryClient}>
    <MemoryRouter initialEntries={initialEntries}>{children}</MemoryRouter>
  </QueryClientProvider>
);

describe('<SearchTracePage>', () => {
  beforeEach(() => {
    useEmbeddedStateMock.mockReturnValue(null);
    useSearchTracesMock.mockClear();
    useSearchTracesMock.mockReturnValue({ data: undefined, isFetching: false, error: null });
    useTracesMock.mockClear();
    useTracesMock.mockReturnValue(new Map());
    getConfigMock.mockReset();
    getConfigMock.mockReturnValue({
      disableFileUploadControl: false,
      tracking: {
        gaID: null,
        trackErrors: false,
        customWebAnalytics: null,
      },
    });
    useSearchPanelStore.setState({ panelWidth: 0.25, collapsed: false });
    localStorage.removeItem(LS_WIDTH_KEY);
    localStorage.removeItem(LS_COLLAPSED_KEY);
    queryClient.clear();
  });

  it('uses React Query to fetch services', () => {
    render(
      <AllProvider>
        <SearchTracePage />
      </AllProvider>
    );
    expect(useServices).toHaveBeenCalled();
  });

  it('calls useSearchTraces with query derived from URL params', () => {
    render(
      <AllProvider initialEntries={['/search?service=svc-a']}>
        <SearchTracePage />
      </AllProvider>
    );
    expect(useSearchTracesMock).toHaveBeenCalled();
    const [query] = useSearchTracesMock.mock.calls[0];
    expect(query).not.toBeNull();
    expect(query.service).toBe('svc-a');
  });

  describe('an all-services link on a backend that cannot serve it', () => {
    const allServicesUrl = [`/search?service=${ALL_SERVICES}&start=1&end=2`];

    it('skips the search and explains why', () => {
      render(
        <AllProvider initialEntries={allServicesUrl}>
          <SearchTracePage />
        </AllProvider>
      );

      // The query still reaches the hook — the URL is left intact so the link keeps
      // working elsewhere — but the fetch is suppressed rather than going out unscoped.
      const [query, options] = useSearchTracesMock.mock.calls[0];
      expect(query.service).toBe(ALL_SERVICES);
      expect(options).toEqual({ skip: true });
      expect(screen.getByText(/does not support/)).toBeInTheDocument();
    });

    it('runs the search when the backend advertises the capability', () => {
      getConfigMock.mockReturnValue({
        disableFileUploadControl: false,
        backendCapabilities: { searchWithoutServiceName: true },
        tracking: { gaID: null, trackErrors: false, customWebAnalytics: null },
      });

      render(
        <AllProvider initialEntries={allServicesUrl}>
          <SearchTracePage />
        </AllProvider>
      );

      const [query, options] = useSearchTracesMock.mock.calls[0];
      expect(query.service).toBe(ALL_SERVICES);
      expect(options).toEqual({ skip: false });
      expect(screen.queryByText(/does not support/)).not.toBeInTheDocument();
    });
  });

  it('passes null query to useSearchTraces when no service is in URL params', () => {
    render(
      <AllProvider>
        <SearchTracePage />
      </AllProvider>
    );
    const [query] = useSearchTracesMock.mock.calls[0];
    expect(query).toBeNull();
  });

  it('shows a loading indicator when traces are loading', () => {
    useSearchTracesMock.mockReturnValue({ data: undefined, isFetching: true, error: null });
    const { container } = render(
      <AllProvider initialEntries={['/search?service=svc-a']}>
        <SearchTracePage />
      </AllProvider>
    );
    expect(container.querySelector('.LoadingIndicator')).toBeInTheDocument();
  });

  it('shows a search form', () => {
    const { container } = render(
      <AllProvider>
        <SearchTracePage />
      </AllProvider>
    );
    expect(container.querySelector('[data-node-key="searchForm"]')).toBeInTheDocument();
  });

  it('shows an error message if the search query returns an error', () => {
    useSearchTracesMock.mockReturnValue({
      data: undefined,
      isFetching: false,
      error: new Error('big-error'),
    });
    const { container } = render(
      <AllProvider initialEntries={['/search?service=svc-a']}>
        <SearchTracePage />
      </AllProvider>
    );
    expect(container.querySelector('.js-test-error-message')).toBeInTheDocument();
  });

  it('shows the HTTP details of a failed search', () => {
    useSearchTracesMock.mockReturnValue({
      data: undefined,
      isFetching: false,
      error: Object.assign(new Error('Failed to fetch trace summaries: 400 Bad Request'), {
        httpStatus: 400,
        httpUrl: '/api/v3/trace-summaries',
        httpQuery: 'query.serviceName=svc-a',
        httpBody: 'invalid duration',
      }),
    });
    const { container } = render(
      <AllProvider initialEntries={['/search?service=svc-a']}>
        <SearchTracePage />
      </AllProvider>
    );
    const details = container.querySelector('[data-testid="ErrorMessage--details"]');
    expect(details).toHaveTextContent('/api/v3/trace-summaries');
    expect(details).toHaveTextContent('query.serviceName=svc-a');
    expect(details).toHaveTextContent('invalid duration');
  });

  it('shows the logo on homepage (no URL params)', () => {
    const { container } = render(
      <AllProvider>
        <SearchTracePage />
      </AllProvider>
    );
    expect(container.querySelector('.js-test-logo')).toBeInTheDocument();
  });

  it('hides the logo when there are URL search params', () => {
    const { container } = render(
      <AllProvider initialEntries={['/search?service=svc-a']}>
        <SearchTracePage />
      </AllProvider>
    );
    expect(container.querySelector('.js-test-logo')).not.toBeInTheDocument();
  });

  it('hides SearchForm if is embed', () => {
    useEmbeddedStateMock.mockReturnValue({
      version: 'v0',
      searchHideGraph: false,
      timeline: { collapseTitle: false, hideMinimap: false, hideSummary: false },
    });
    const { container } = render(
      <AllProvider>
        <SearchTracePage />
      </AllProvider>
    );
    expect(container.querySelector('[data-node-key="searchForm"]')).not.toBeInTheDocument();
  });

  it('hides logo if is embed', () => {
    useEmbeddedStateMock.mockReturnValue({
      version: 'v0',
      searchHideGraph: false,
      timeline: { collapseTitle: false, hideMinimap: false, hideSummary: false },
    });
    const { container } = render(
      <AllProvider>
        <SearchTracePage />
      </AllProvider>
    );
    expect(container.querySelector('.js-test-logo')).not.toBeInTheDocument();
  });

  it('shows Upload tab by default', () => {
    const { container } = render(
      <AllProvider>
        <SearchTracePage />
      </AllProvider>
    );
    expect(container.querySelector('[data-node-key="fileLoader"]')).toBeInTheDocument();
  });

  it('restores the URL from cached query when mounted at bare /search', async () => {
    const cachedQuery = { service: 'svc-a', start: '100', end: '200', limit: 20, lookback: '1h' };
    useSearchTracesMock.mockReturnValue({
      data: { results: [], query: cachedQuery },
      isFetching: false,
      error: null,
    });

    // Track location changes inside the MemoryRouter so we can assert the URL was restored.
    let capturedSearch = null;
    function LocationCapture() {
      const { useLocation: useLoc } = require('react-router-dom');
      const loc = useLoc();
      capturedSearch = loc.search;
      return null;
    }

    await act(async () => {
      render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={['/search']}>
            <SearchTracePage />
            <LocationCapture />
          </MemoryRouter>
        </QueryClientProvider>
      );
    });

    // useSearchTraces is called with null because bare /search has no service/start/end
    expect(useSearchTracesMock.mock.calls[0][0]).toBeNull();

    // After the useEffect fires, navigate({ replace: true }) should have updated the location
    await waitFor(() => {
      expect(capturedSearch).toContain('service=svc-a');
    });
  });

  it('hides Upload tab if it is disabled via config', () => {
    getConfigMock.mockReturnValue({
      disableFileUploadControl: true,
      tracking: {
        gaID: null,
        trackErrors: false,
        customWebAnalytics: null,
      },
    });
    const { container } = render(
      <AllProvider>
        <SearchTracePage />
      </AllProvider>
    );
    expect(container.querySelector('[data-node-key="fileLoader"]')).not.toBeInTheDocument();
  });

  it('shows collapse button when panel is expanded', () => {
    render(
      <AllProvider>
        <SearchTracePage />
      </AllProvider>
    );
    expect(screen.getByLabelText('Collapse search panel')).toBeInTheDocument();
  });

  it('hides search panel and shows icon buttons when collapsed', async () => {
    const { container } = render(
      <AllProvider>
        <SearchTracePage />
      </AllProvider>
    );
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Collapse search panel'));
    });
    expect(container.querySelector('[data-node-key="searchForm"]')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Open search panel')).toBeInTheDocument();
    expect(screen.getByLabelText('Open upload panel')).toBeInTheDocument();
  });

  it('clicking Search icon button re-opens panel to Search tab', async () => {
    const { container } = render(
      <AllProvider>
        <SearchTracePage />
      </AllProvider>
    );
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Collapse search panel'));
    });
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Open search panel'));
    });
    expect(container.querySelector('[data-node-key="searchForm"]')).toBeInTheDocument();
  });

  it('clicking Upload icon button re-opens panel to Upload tab', async () => {
    const { container } = render(
      <AllProvider>
        <SearchTracePage />
      </AllProvider>
    );
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Collapse search panel'));
    });
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Open upload panel'));
    });
    expect(container.querySelector('[data-node-key="fileLoader"]')).toBeInTheDocument();
  });

  it('hides Upload icon button in collapsed state when upload is disabled', async () => {
    getConfigMock.mockReturnValue({
      disableFileUploadControl: true,
      tracking: { gaID: null, trackErrors: false, customWebAnalytics: null },
    });
    render(
      <AllProvider>
        <SearchTracePage />
      </AllProvider>
    );
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Collapse search panel'));
    });
    expect(screen.queryByLabelText('Open upload panel')).not.toBeInTheDocument();
  });

  it('panel collapse state persists via store', async () => {
    render(
      <AllProvider>
        <SearchTracePage />
      </AllProvider>
    );
    await act(async () => {
      fireEvent.click(screen.getByLabelText('Collapse search panel'));
    });
    expect(useSearchPanelStore.getState().collapsed).toBe(true);
  });
});

describe('useTraceDiffStore', () => {
  beforeEach(() => {
    useTraceDiffStore.setState({ cohort: [], a: null, b: null, cohortSummaries: new Map() });
  });

  it('cohort is initially empty', () => {
    expect(useTraceDiffStore.getState().cohort).toEqual([]);
  });
});

describe('<SearchTracePage> handleTracesLoaded and diffCohort', () => {
  beforeEach(() => {
    lastSearchResultsProps = null;
    lastFileLoaderProps = null;
    queryClient.clear();
    useSearchTracesMock.mockReturnValue({ data: undefined, isFetching: false, error: null });
    getConfigMock.mockReturnValue({
      disableFileUploadControl: false,
      tracking: { gaID: null, trackErrors: false, customWebAnalytics: null },
    });
    useTraceDiffStore.setState({ cohort: [], a: null, b: null, cohortSummaries: new Map() });
    useSearchPanelStore.setState({ panelWidth: 0.25, collapsed: false });
  });

  it('merges uploaded summaries into traceSummaries when FileLoader calls onTracesLoaded', async () => {
    const summary = {
      traceID: 'uploaded-1',
      traceName: 'svc: op',
      rootServiceName: 'svc',
      rootOperationName: 'op',
      startTime: 0,
      duration: 100,
      spanCount: 1,
      errorSpanCount: 0,
      orphanSpanCount: 0,
      services: [],
    };

    render(
      <AllProvider>
        <SearchTracePage />
      </AllProvider>
    );

    // Click the Upload tab to render FileLoader
    const uploadTab = screen.getByText('Upload');
    await act(async () => {
      fireEvent.click(uploadTab);
    });

    expect(lastFileLoaderProps).not.toBeNull();
    await act(async () => {
      lastFileLoaderProps.onTracesLoaded([summary], [{ traceID: 'uploaded-1' }]);
    });

    // With controlled tabs, the tab switch causes a component re-render before onTracesLoaded
    // is called; the React Query cache update may settle in a subsequent render cycle.
    await waitFor(() => {
      expect(lastSearchResultsProps.traceSummaries).toContainEqual(summary);
      expect(lastSearchResultsProps.rawTraces).toContainEqual({ traceID: 'uploaded-1' });
    });
  });

  it('keeps diffCohort traces from prior searches via cached summaries', async () => {
    const summaryInResults = {
      traceID: 'trace-in-results',
      traceName: 'svc: op',
      rootServiceName: 'svc',
      rootOperationName: 'op',
      startTime: 0,
      duration: 100,
      spanCount: 1,
      errorSpanCount: 0,
      orphanSpanCount: 0,
      services: [],
    };
    const summaryFromPriorSearch = {
      traceID: 'trace-not-in-results',
      traceName: 'other: op',
      rootServiceName: 'other',
      rootOperationName: 'op',
      startTime: 0,
      duration: 200,
      spanCount: 2,
      errorSpanCount: 0,
      orphanSpanCount: 0,
      services: [],
    };

    useSearchTracesMock.mockReturnValue({
      data: {
        results: [summaryInResults],
        query: { service: 'svc', start: '', end: '', limit: 20, lookback: '1h' },
      },
      isFetching: false,
      error: null,
    });
    useTraceDiffStore.setState({
      cohort: ['trace-in-results', 'trace-not-in-results'],
      cohortSummaries: new Map([['trace-not-in-results', summaryFromPriorSearch]]),
    });

    render(
      <AllProvider initialEntries={['/search?service=svc']}>
        <SearchTracePage />
      </AllProvider>
    );

    expect(lastSearchResultsProps.diffCohort).toEqual([summaryInResults, summaryFromPriorSearch]);
  });

  it('uploaded caches are cleared when useClearUploadedTraces callback is invoked', async () => {
    const summary = { traceID: 'uploaded-1' };
    queryClient.setQueryData(['uploadedSummaries'], [summary]);
    queryClient.setQueryData(['uploadedRawTraces'], [{ traceID: 'uploaded-1' }]);
    queryClient.setQueryData(['trace', 'uploaded-1'], { traceID: 'uploaded-1' });
    queryClient.setQueryData(['trace', 'backend-1'], { traceID: 'backend-1' });

    const { result } = renderHook(() => useClearUploadedTraces(), {
      wrapper: ({ children }) => <AllProvider>{children}</AllProvider>,
    });

    // Simulate what SearchForm does: invoke the callback returned by useClearUploadedTraces
    await act(async () => {
      result.current();
    });

    expect(queryClient.getQueryData(['uploadedSummaries'])).toEqual([]);
    expect(queryClient.getQueryData(['uploadedRawTraces'])).toEqual([]);
    expect(queryClient.getQueryData(['trace', 'uploaded-1'])).toBeUndefined();
    expect(queryClient.getQueryData(['trace', 'backend-1'])).toBeDefined();
  });
  describe('trace IDs named in the URL', () => {
    const otelTrace = traceID => ({
      traceID,
      traceName: `svc / op-${traceID}`,
      startTime: 1000,
      duration: 500,
      spans: [],
      services: [],
      rootSpans: [],
      orphanSpanCount: 0,
    });

    const renderAt = entry =>
      render(
        <AllProvider initialEntries={[entry]}>
          <SearchTracePage />
        </AllProvider>
      );

    it('loads the listed traces and renders them as results', () => {
      useTracesMock.mockReturnValue(
        new Map([
          ['aaa', { id: 'aaa', state: fetchedState.DONE, data: otelTrace('aaa') }],
          ['bbb', { id: 'bbb', state: fetchedState.DONE, data: otelTrace('bbb') }],
        ])
      );

      renderAt('/search?traceID=aaa&traceID=bbb');

      expect(useTracesMock).toHaveBeenCalledWith(['aaa', 'bbb']);
      expect(lastSearchResultsProps.traceSummaries.map(s => s.traceID)).toEqual(['aaa', 'bbb']);
      expect(lastSearchResultsProps.traceLookupErrors).toEqual([]);
      // The IDs are the query, so the page is not the homepage and the summaries endpoint is not called.
      expect(lastSearchResultsProps.skipMessage).toBe(false);
      expect(useSearchTracesMock.mock.calls[0][0]).toBeNull();
    });

    it('keeps an ID that could not be loaded visible instead of dropping it', () => {
      useTracesMock.mockReturnValue(
        new Map([
          ['aaa', { id: 'aaa', state: fetchedState.DONE, data: otelTrace('aaa') }],
          ['dead', { id: 'dead', state: fetchedState.ERROR, error: new Error('404 Not Found') }],
        ])
      );

      renderAt('/search?traceID=aaa&traceID=dead');

      expect(lastSearchResultsProps.traceSummaries.map(s => s.traceID)).toEqual(['aaa']);
      expect(lastSearchResultsProps.traceLookupErrors).toEqual([
        { traceID: 'dead', error: { message: '404 Not Found' } },
      ]);
    });

    it('shows the loading state while the listed traces are in flight', () => {
      useTracesMock.mockReturnValue(new Map([['aaa', { id: 'aaa', state: fetchedState.LOADING }]]));

      renderAt('/search?traceID=aaa');

      expect(lastSearchResultsProps.loading).toBe(true);
    });

    it('renders what has arrived instead of waiting for a slow ID', () => {
      useTracesMock.mockReturnValue(
        new Map([
          ['aaa', { id: 'aaa', state: fetchedState.DONE, data: otelTrace('aaa') }],
          ['slow', { id: 'slow', state: fetchedState.LOADING }],
        ])
      );

      renderAt('/search?traceID=aaa&traceID=slow');

      expect(lastSearchResultsProps.loading).toBe(false);
      expect(lastSearchResultsProps.traceSummaries.map(s => s.traceID)).toEqual(['aaa']);
    });

    it('renders a failure row even while another ID is still loading', () => {
      useTracesMock.mockReturnValue(
        new Map([
          ['dead', { id: 'dead', state: fetchedState.ERROR, error: new Error('404 Not Found') }],
          ['slow', { id: 'slow', state: fetchedState.LOADING }],
        ])
      );

      renderAt('/search?traceID=dead&traceID=slow');

      expect(lastSearchResultsProps.loading).toBe(false);
      expect(lastSearchResultsProps.traceLookupErrors).toEqual([
        { traceID: 'dead', error: { message: '404 Not Found' } },
      ]);
    });

    it('loads the trace of a span deep link and passes its span IDs through', () => {
      const traceId = 'cccccccccccccccccccccccccccccccc';
      useTracesMock.mockReturnValue(
        new Map([[traceId, { id: traceId, state: fetchedState.DONE, data: otelTrace(traceId) }]])
      );

      renderAt(`/search?span=1a2b%203c4d@${traceId}`);

      expect(useTracesMock).toHaveBeenCalledWith([traceId]);
      expect(lastSearchResultsProps.spanLinks).toEqual({ [traceId]: '1a2b 3c4d' });
      expect(lastSearchResultsProps.traceSummaries.map(s => s.traceID)).toEqual([traceId]);
    });

    it('does not look up any trace for a URL that names none', () => {
      renderAt('/search?service=svc-a');
      expect(useTracesMock).toHaveBeenCalledWith([]);
    });

    it('does not restore a cached search over an ID URL, or merge its results', async () => {
      // A null query makes useSearchTraces subscribe to the most recent cached search, so an ID
      // URL has to skip the hook instead of relying on the query being null.
      const cachedQuery = { service: 'svc-a', start: '100', end: '200', limit: 20, lookback: '1h' };
      const cachedSummary = { ...otelTrace('cached'), spanCount: 0, errorSpanCount: 0 };
      // The real hook returns no data when skipped; with null it would hand back this cached
      // search instead, which is the behaviour an ID URL must not get.
      useSearchTracesMock.mockImplementation((_query, options) =>
        options?.skip
          ? { data: undefined, isFetching: false, error: null }
          : { data: { results: [cachedSummary], query: cachedQuery }, isFetching: false, error: null }
      );
      useTracesMock.mockReturnValue(
        new Map([['aaa', { id: 'aaa', state: fetchedState.DONE, data: otelTrace('aaa') }]])
      );

      let capturedSearch = null;
      function LocationCapture() {
        const { useLocation: useLoc } = require('react-router-dom');
        capturedSearch = useLoc().search;
        return null;
      }

      await act(async () => {
        render(
          <QueryClientProvider client={queryClient}>
            <MemoryRouter initialEntries={['/search?traceID=aaa']}>
              <SearchTracePage />
              <LocationCapture />
            </MemoryRouter>
          </QueryClientProvider>
        );
      });

      expect(useSearchTracesMock.mock.calls[0][1]).toEqual({ skip: true });
      expect(capturedSearch).toBe('?traceID=aaa');
      expect(lastSearchResultsProps.traceSummaries.map(s => s.traceID)).toEqual(['aaa']);
    });

    it('does not let the legacy lookback rewrite drop the IDs', async () => {
      // searchQueryToUrlState() carries no trace IDs, so rewriting a mixed URL would lose them.
      useTracesMock.mockReturnValue(
        new Map([['aaa', { id: 'aaa', state: fetchedState.DONE, data: otelTrace('aaa') }]])
      );

      let capturedSearch = null;
      function LocationCapture() {
        const { useLocation: useLoc } = require('react-router-dom');
        capturedSearch = useLoc().search;
        return null;
      }

      await act(async () => {
        render(
          <QueryClientProvider client={queryClient}>
            <MemoryRouter initialEntries={['/search?traceID=aaa&service=svc&lookback=1h']}>
              <SearchTracePage />
              <LocationCapture />
            </MemoryRouter>
          </QueryClientProvider>
        );
      });

      expect(capturedSearch).toContain('traceID=aaa');
      expect(lastSearchResultsProps.traceSummaries.map(s => s.traceID)).toEqual(['aaa']);
    });

    it('keeps the results area for an ID URL the all-services capability would block', () => {
      getConfigMock.mockReturnValue({
        disableFileUploadControl: false,
        backendCapabilities: { searchWithoutServiceName: false },
        tracking: { gaID: null, trackErrors: false, customWebAnalytics: null },
      });
      useTracesMock.mockReturnValue(
        new Map([['aaa', { id: 'aaa', state: fetchedState.DONE, data: otelTrace('aaa') }]])
      );

      renderAt(`/search?traceID=aaa&service=${ALL_SERVICES}&start=1&end=2`);

      expect(screen.queryByText(/does not support/)).not.toBeInTheDocument();
      expect(lastSearchResultsProps.traceSummaries.map(s => s.traceID)).toEqual(['aaa']);
    });

    it('keeps the Uploaded badge when a URL names an uploaded trace', () => {
      const uploaded = {
        traceID: 'aaa',
        traceName: 'uploaded trace',
        rootServiceName: 'svc',
        rootOperationName: 'op',
        startTime: 1000,
        duration: 500,
        services: [],
      };
      queryClient.setQueryData(['uploadedSummaries'], [uploaded]);
      useTracesMock.mockReturnValue(
        new Map([['aaa', { id: 'aaa', state: fetchedState.DONE, data: otelTrace('aaa') }]])
      );

      renderAt('/search?traceID=aaa');

      expect(lastSearchResultsProps.traceSummaries).toHaveLength(1);
      expect(lastSearchResultsProps.traceSummaries[0].traceName).toBe('uploaded trace');
      expect([...lastSearchResultsProps.uploadedTraceIDs]).toEqual(['aaa']);
    });

    it('does not fetch an ID that names an uploaded trace, by either spelling', () => {
      const shortId = '0123456789abcdef';
      const canonicalId = `0000000000000000${shortId}`;
      queryClient.setQueryData(
        ['uploadedSummaries'],
        [
          {
            traceID: canonicalId,
            traceName: 'uploaded trace',
            rootServiceName: 'svc',
            rootOperationName: 'op',
            startTime: 1000,
            duration: 500,
            services: [],
          },
        ]
      );

      renderAt(`/search?traceID=${shortId}`);

      // Fetching the alias would have written the backend copy over the uploaded trace in the
      // ['trace', id] cache the two share.
      expect(useTracesMock).toHaveBeenCalledWith([]);
      expect(lastSearchResultsProps.traceSummaries.map(s => s.traceName)).toEqual(['uploaded trace']);
      expect([...lastSearchResultsProps.uploadedTraceIDs]).toEqual([canonicalId]);
    });

    it('matches an uploaded trace whose ID the URL spells in upper case', () => {
      const canonicalId = '00000000000000000123456789abcdef';
      queryClient.setQueryData(
        ['uploadedSummaries'],
        [
          {
            traceID: canonicalId,
            traceName: 'uploaded trace',
            rootServiceName: 'svc',
            rootOperationName: 'op',
            startTime: 1000,
            duration: 500,
            services: [],
          },
        ]
      );

      renderAt('/search?traceID=0123456789ABCDEF');

      expect(useTracesMock).toHaveBeenCalledWith([]);
      expect(lastSearchResultsProps.traceSummaries.map(s => s.traceName)).toEqual(['uploaded trace']);
    });

    it('joins the span selections of two spellings of one trace', () => {
      const shortId = '0123456789abcdef';
      const canonicalId = `0000000000000000${shortId}`;
      useTracesMock.mockReturnValue(
        new Map([
          [canonicalId, { id: canonicalId, state: fetchedState.DONE, data: otelTrace(canonicalId) }],
          [shortId, { id: shortId, state: fetchedState.DONE, data: otelTrace(canonicalId) }],
        ])
      );

      renderAt(`/search?span=1111@${canonicalId}&span=2222@${shortId}`);

      expect(lastSearchResultsProps.spanLinks).toEqual({ [canonicalId]: '1111 2222' });
    });

    it('keys span links by the canonical trace ID the summary carries', () => {
      const shortId = '0123456789abcdef';
      const canonicalId = `0000000000000000${shortId}`;
      useTracesMock.mockReturnValue(
        new Map([[shortId, { id: shortId, state: fetchedState.DONE, data: otelTrace(canonicalId) }]])
      );

      renderAt(`/search?span=1a2b@${shortId}`);

      expect(useTracesMock).toHaveBeenCalledWith([shortId]);
      expect(lastSearchResultsProps.spanLinks).toEqual({ [canonicalId]: '1a2b' });
      expect(lastSearchResultsProps.traceSummaries.map(s => s.traceID)).toEqual([canonicalId]);
    });
  });
});
