// Copyright (c) 2019 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import userEvent from '@testing-library/user-event';
import queryString from 'query-string';
import { BrowserRouter, Link, MemoryRouter, Routes, Route } from 'react-router-dom';

import TraceDiff, { getTraceDiffProps, TraceDiffImpl } from './TraceDiff';
import * as TraceDiffUrl from './url';
import { useTraceDiffStore } from '../../stores/trace-diff-store';
import { fetchedState } from '../../constants';
import { makeOtelSpan } from '../../utils/test/makeOtelSpan';

const mockNavigate = jest.fn();

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

const { useTracesMock, mockTraceDiffHeaderSpy } = vi.hoisted(() => ({
  useTracesMock: jest.fn(),
  mockTraceDiffHeaderSpy: vi.fn(),
}));

vi.mock('../../hooks/useTraceLoading', () => ({
  getCachedTrace: vi.fn(),
  useTraces: (...args) => useTracesMock(...args),
}));

vi.mock('./TraceDiffHeader', async () => {
  return mockDefault(function MockTraceDiffHeader(props) {
    mockTraceDiffHeaderSpy(props);
    return (
      <div data-testid="trace-diff-header">
        <button type="button" data-testid="diff-set-a-btn" onClick={() => props.diffSetA('newAValue')}>
          Set A
        </button>
        <button type="button" data-testid="diff-set-b-btn" onClick={() => props.diffSetB('newBValue')}>
          Set B
        </button>
        <button type="button" data-testid="diff-set-a-empty-btn" onClick={() => props.diffSetA('')}>
          Set A Empty
        </button>
        <button type="button" data-testid="diff-set-b-empty-btn" onClick={() => props.diffSetB('')}>
          Set B Empty
        </button>
      </div>
    );
  });
});

vi.mock('./TraceDiffGraph', async () => {
  return mockDefault(function MockTraceDiffGraph() {
    return <div data-testid="trace-diff-graph">Graph</div>;
  });
});

describe('TraceDiff', () => {
  const defaultA = 'trace-id-a';
  const defaultB = 'trace-id-b';
  const defaultCohortIds = ['trace-id-cohort-0', 'trace-id-cohort-1', 'trace-id-cohort-2'];
  const defaultCohort = [defaultA, defaultB, ...defaultCohortIds];
  const defaultProps = {
    a: defaultA,
    b: defaultB,
    cohort: defaultCohort,
  };

  // Helper function to render with router context
  const renderWithRouter = component => {
    return render(<BrowserRouter>{component}</BrowserRouter>);
  };
  const newAValue = 'newAValue';
  const newBValue = 'newBValue';
  const nonDefaultCohortId = 'non-default-cohort-id';
  let getUrlSpy;

  beforeAll(() => {
    getUrlSpy = jest.spyOn(TraceDiffUrl, 'getUrl');
  });

  beforeEach(() => {
    useTracesMock.mockReturnValue(new Map(defaultCohort.map(id => [id, { id, state: fetchedState.DONE }])));
    getUrlSpy.mockClear();
    mockNavigate.mockClear();
    mockTraceDiffHeaderSpy.mockClear();
    useTraceDiffStore.setState({
      a: defaultA,
      b: defaultB,
      cohort: defaultCohort,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('derives split trace IDs and a deduplicated cohort from the route without a Redux provider', () => {
    render(
      <MemoryRouter initialEntries={['/trace/first...second?cohort=first&cohort=third&cohort=third']}>
        <Routes>
          <Route path="/trace/:id" element={<TraceDiff />} />
        </Routes>
      </MemoryRouter>
    );
    expect(useTracesMock).toHaveBeenLastCalledWith(['first', 'second', 'third']);
    expect(useTraceDiffStore.getState()).toMatchObject({
      a: 'first',
      b: 'second',
      cohort: ['first', 'second', 'third'],
    });
  });

  it('restores the global Compare selection from a fresh timeline deep link', () => {
    useTraceDiffStore.setState({ a: null, b: null, cohort: [] });
    useTracesMock.mockReturnValue(new Map());
    render(
      <MemoryRouter initialEntries={['/trace/first...second?cohort=third&view=timeline']}>
        <Routes>
          <Route path="/trace/:id" element={<TraceDiff />} />
        </Routes>
      </MemoryRouter>
    );
    expect(useTraceDiffStore.getState()).toMatchObject({
      a: 'first',
      b: 'second',
      cohort: ['first', 'second', 'third'],
    });
  });

  it('preserves an empty left slot when returning from a right-only timeline link', () => {
    useTracesMock.mockReturnValue(new Map());
    render(
      <MemoryRouter initialEntries={['/trace/...right?cohort=other&view=timeline']}>
        <Routes>
          <Route path="/trace/:id" element={<TraceDiff />} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByRole('link', { name: 'View Comparison' })).toHaveAttribute(
      'href',
      '/trace/...right?cohort=right&cohort=other'
    );
  });

  it('renders one timeline row for different IDs that resolve to the same trace', () => {
    const data = { traceID: 'abcd', startTime: 100, endTime: 200, spans: [] };
    useTracesMock.mockReturnValue(
      new Map(['alias-one', 'alias-two'].map(id => [id, { id, state: fetchedState.DONE, data: { ...data } }]))
    );
    render(
      <MemoryRouter initialEntries={['/trace/alias-one...alias-two?view=timeline']}>
        <Routes>
          <Route path="/trace/:id" element={<TraceDiff />} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getAllByRole('region', { name: 'Trace abcd' })).toHaveLength(1);
  });

  it('uses a common time origin and identifies traces that could not be loaded', async () => {
    const makeTrace = (id, startTime, endTime) => ({
      id,
      state: fetchedState.DONE,
      data: {
        traceID: id,
        traceName: id,
        startTime,
        endTime,
        spans: [makeOtelSpan({ traceID: id, name: `${id} span`, startTime, endTime })],
      },
    });
    const loaded = [makeTrace('later', 1_003_000, 1_004_000), makeTrace('earlier', 1_000_000, 1_001_000)];
    useTracesMock.mockReturnValue(
      new Map([
        ...loaded.map(trace => [trace.id, trace]),
        ['missing', { id: 'missing', state: fetchedState.ERROR }],
      ])
    );
    render(
      <MemoryRouter initialEntries={['/trace/later...earlier?cohort=missing&view=timeline']}>
        <Routes>
          <Route path="/trace/:id" element={<TraceDiff />} />
        </Routes>
      </MemoryRouter>
    );

    expect(useTracesMock).toHaveBeenLastCalledWith(['later', 'earlier', 'missing']);
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load trace missing.');
    expect(screen.getByRole('link', { name: 'View Comparison' })).toHaveAttribute(
      'href',
      '/trace/later...earlier?cohort=later&cohort=earlier&cohort=missing'
    );
    const laterTrace = within(screen.getByRole('region', { name: 'Trace later' }));
    expect(laterTrace.getByRole('img', { name: 'Starts at 3ms, lasts 1ms' })).toBeInTheDocument();
    const bar = laterTrace.getByRole('img');
    expect(bar.style.left).toContain('min(75%,');
    expect(bar.style.width).toBe('25%');
    expect(laterTrace.queryByText(/later span/)).not.toBeInTheDocument();
    await userEvent.click(laterTrace.getByRole('button', { name: 'Show spans (1)' }));
    expect(laterTrace.getByText(/later span/)).toBeInTheDocument();
    expect(laterTrace.getAllByRole('img', { name: 'Starts at 3ms, lasts 1ms' })).toHaveLength(2);
  });

  it('distinguishes simultaneous zero-duration traces with the same name', () => {
    const ids = ['aaaaaaaa12345678', 'aaaaaaaa87654321'].map(id => id.padStart(32, '0'));
    useTracesMock.mockReturnValue(
      new Map(
        ids.map(id => [
          id,
          {
            id,
            state: fetchedState.DONE,
            data: { traceID: id, traceName: 'checkout', startTime: 100, endTime: 100, spans: [] },
          },
        ])
      )
    );
    render(
      <MemoryRouter initialEntries={['/trace/aaaaaaaa12345678...aaaaaaaa87654321?view=timeline']}>
        <Routes>
          <Route path="/trace/:id" element={<TraceDiff />} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByRole('link', { name: 'checkout (12345678)' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'checkout (87654321)' })).toBeInTheDocument();
    expect(screen.getByText('0μs')).toBeInTheDocument();
    expect(screen.getByText('1μs')).toBeInTheDocument();
    for (const bar of screen.getAllByRole('img')) {
      expect(bar.style.left).toContain('min(0%,');
      expect(bar.style.width).toBe('0%');
    }
  });

  it('keeps the selected span page when a trace is collapsed and reopened', async () => {
    const spans = Array.from({ length: 101 }, (_, i) =>
      makeOtelSpan({
        traceID: 'first',
        spanID: String(i + 1),
        name: `operation ${i + 1}`,
        startTime: 100,
        endTime: 200,
      })
    );
    useTracesMock.mockReturnValue(
      new Map([
        [
          'first',
          {
            id: 'first',
            state: fetchedState.DONE,
            data: { traceID: 'first', startTime: 100, endTime: 200, spans },
          },
        ],
      ])
    );
    render(
      <MemoryRouter initialEntries={['/trace/first...second?view=timeline']}>
        <Routes>
          <Route path="/trace/:id" element={<TraceDiff />} />
        </Routes>
      </MemoryRouter>
    );
    const trace = within(screen.getByRole('region', { name: 'Trace first' }));
    const expand = () => userEvent.click(trace.getByRole('button', { name: 'Show spans (101)' }));
    await expand();
    expect(trace.getByText(/operation 100$/)).toBeInTheDocument();
    expect(trace.queryByText(/operation 101$/)).not.toBeInTheDocument();
    await userEvent.click(trace.getByText('2'));
    expect(trace.queryByText(/operation 100$/)).not.toBeInTheDocument();
    expect(trace.getByText(/operation 101$/)).toBeInTheDocument();
    await userEvent.click(trace.getByRole('button', { name: 'Hide spans' }));
    await expand();
    expect(trace.getByText(/operation 101$/)).toBeInTheDocument();
  });

  it('preserves TraceDiffHeader prop references across search-only URL updates', async () => {
    useTracesMock.mockReturnValue(
      new Map(['first', 'second', 'third'].map(id => [id, { id, state: fetchedState.DONE }]))
    );
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/trace/first...second?cohort=first&cohort=third&uiFind=foo']}>
        <Routes>
          <Route
            path="/trace/:id"
            element={
              <>
                <TraceDiff />
                <Link to="/trace/first...second?cohort=first&cohort=third&uiFind=bar">Search</Link>
                <Link to="/trace/first...second?cohort=first&cohort=third&cohort=fourth&uiFind=bar">
                  Add Cohort
                </Link>
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    );

    const callsBeforeSearch = mockTraceDiffHeaderSpy.mock.calls.length;
    const beforeProps = mockTraceDiffHeaderSpy.mock.calls[callsBeforeSearch - 1][0];

    await user.click(screen.getByRole('link', { name: 'Search' }));

    const callsAfterSearch = mockTraceDiffHeaderSpy.mock.calls.length;
    expect(callsAfterSearch).toBeGreaterThan(callsBeforeSearch);
    const afterSearchProps = mockTraceDiffHeaderSpy.mock.calls[callsAfterSearch - 1][0];

    expect(afterSearchProps.a).toBe(beforeProps.a);
    expect(afterSearchProps.b).toBe(beforeProps.b);
    expect(afterSearchProps.cohort).toBe(beforeProps.cohort);
    expect(afterSearchProps.diffSetA).toBe(beforeProps.diffSetA);
    expect(afterSearchProps.diffSetB).toBe(beforeProps.diffSetB);

    useTracesMock.mockReturnValue(
      new Map(['first', 'second', 'third', 'fourth'].map(id => [id, { id, state: fetchedState.DONE }]))
    );
    await user.click(screen.getByRole('link', { name: 'Add Cohort' }));

    const afterCohortProps =
      mockTraceDiffHeaderSpy.mock.calls[mockTraceDiffHeaderSpy.mock.calls.length - 1][0];
    expect(afterCohortProps.cohort).not.toBe(afterSearchProps.cohort);
    expect(afterCohortProps.cohort.map(trace => trace.id)).toEqual(['first', 'second', 'third', 'fourth']);
  });

  describe('syncStates', () => {
    it('forces state if a is inconsistent between url and store', () => {
      renderWithRouter(<TraceDiffImpl {...defaultProps} a={newAValue} />);

      expect(useTraceDiffStore.getState().a).toBe(newAValue);
      expect(useTraceDiffStore.getState().b).toBe(defaultProps.b);
      expect(useTraceDiffStore.getState().cohort).toEqual(defaultProps.cohort);
    });

    it('forces state if b is inconsistent between url and store', () => {
      renderWithRouter(<TraceDiffImpl {...defaultProps} b={newBValue} />);

      expect(useTraceDiffStore.getState().a).toBe(defaultProps.a);
      expect(useTraceDiffStore.getState().b).toBe(newBValue);
      expect(useTraceDiffStore.getState().cohort).toEqual(defaultProps.cohort);
    });

    it('forces state if cohort size has changed', () => {
      const newCohort = [...defaultProps.cohort, nonDefaultCohortId];
      const { unmount } = renderWithRouter(<TraceDiffImpl {...defaultProps} cohort={newCohort} />);

      expect(useTraceDiffStore.getState().cohort).toEqual(newCohort);
      unmount();

      useTraceDiffStore.setState({ a: defaultA, b: defaultB, cohort: [] });
      renderWithRouter(<TraceDiffImpl {...defaultProps} />);

      expect(useTraceDiffStore.getState().cohort).toEqual(defaultProps.cohort);
    });

    it('forces state if cohort entry has changed', () => {
      const newCohort = [...defaultProps.cohort.slice(1), nonDefaultCohortId];
      renderWithRouter(<TraceDiffImpl {...defaultProps} cohort={newCohort} />);

      expect(useTraceDiffStore.getState().cohort).toEqual(newCohort);
    });

    it('does not force state if cohorts have same values in differing orders', () => {
      const reversed = defaultProps.cohort.slice().reverse();
      useTraceDiffStore.setState({ a: defaultA, b: defaultB, cohort: reversed });
      renderWithRouter(<TraceDiffImpl {...defaultProps} />);

      expect(useTraceDiffStore.getState().cohort).toEqual(reversed);
    });
  });

  it('calls useTraces with the full cohort', () => {
    renderWithRouter(<TraceDiffImpl {...defaultProps} />);
    expect(useTracesMock).toHaveBeenCalledWith(defaultCohort);
  });

  it('updates url when TraceDiffHeader sets a or b', async () => {
    const user = userEvent.setup();
    renderWithRouter(<TraceDiffImpl {...defaultProps} />);

    await user.click(screen.getByTestId('diff-set-a-btn'));
    expect(getUrlSpy).toHaveBeenLastCalledWith({
      a: newAValue,
      b: defaultProps.b,
      cohort: defaultProps.cohort,
    });

    await user.click(screen.getByTestId('diff-set-b-btn'));
    expect(getUrlSpy).toHaveBeenLastCalledWith({
      a: defaultProps.a,
      b: newBValue,
      cohort: defaultProps.cohort,
    });

    await user.click(screen.getByTestId('diff-set-a-empty-btn'));
    expect(getUrlSpy).toHaveBeenLastCalledWith({
      a: defaultProps.a,
      b: defaultProps.b,
      cohort: defaultProps.cohort,
    });

    await user.click(screen.getByTestId('diff-set-b-empty-btn'));
    expect(getUrlSpy).toHaveBeenLastCalledWith({
      a: defaultProps.a,
      b: defaultProps.b,
      cohort: defaultProps.cohort,
    });

    expect(mockNavigate).toHaveBeenCalledTimes(4);
  });

  describe('render', () => {
    it('renders both header and graph components', () => {
      renderWithRouter(<TraceDiffImpl {...defaultProps} />);

      expect(screen.getByTestId('trace-diff-header')).toBeInTheDocument();
      expect(screen.getByTestId('trace-diff-graph')).toBeInTheDocument();
    });

    it('handles a and b not in tracesData returned by the query', () => {
      useTracesMock.mockReturnValue(new Map());
      renderWithRouter(<TraceDiffImpl {...defaultProps} />);

      expect(screen.getByTestId('trace-diff-header')).toBeInTheDocument();
      expect(screen.getByTestId('trace-diff-graph')).toBeInTheDocument();
    });

    it('handles absent a and b', () => {
      renderWithRouter(<TraceDiffImpl {...defaultProps} a={null} b={null} />);

      expect(screen.getByTestId('trace-diff-header')).toBeInTheDocument();
      expect(screen.getByTestId('trace-diff-graph')).toBeInTheDocument();
    });

    it('memoizes traceA, traceB, and cohortData across re-renders when comparison data is unchanged', () => {
      useTracesMock.mockReturnValue(new Map());
      const { rerender } = render(<TraceDiffImpl {...defaultProps} />, { wrapper: BrowserRouter });
      const firstCallProps = mockTraceDiffHeaderSpy.mock.calls[0][0];

      rerender(<TraceDiffImpl {...defaultProps} />);
      const secondCallProps = mockTraceDiffHeaderSpy.mock.calls[1][0];

      expect(secondCallProps.a).toBe(firstCallProps.a);
      expect(secondCallProps.b).toBe(firstCallProps.b);
      expect(secondCallProps.cohort).toBe(firstCallProps.cohort);
    });
  });

  describe('TraceDiff--graphWrapper top offset', () => {
    it('applies top offset to graph wrapper based on header height', () => {
      const originalResizeObserver = window.ResizeObserver;
      window.ResizeObserver = jest.fn().mockImplementation(function () {
        return { observe: jest.fn(), unobserve: jest.fn(), disconnect: jest.fn() };
      });

      const originalGetBoundingClientRect = Element.prototype.getBoundingClientRect;
      Element.prototype.getBoundingClientRect = jest.fn().mockImplementation(function () {
        if (
          this.hasAttribute &&
          this.hasAttribute('data-testid') &&
          this.getAttribute('data-testid') === 'trace-diff-header'
        ) {
          return { height: 100 };
        }
        return originalGetBoundingClientRect.call(this);
      });

      renderWithRouter(<TraceDiffImpl {...defaultProps} />);

      const graphWrapper = document.querySelector('.TraceDiff--graphWrapper');
      expect(graphWrapper).toHaveStyle('--trace-diff-header-height: 0px');
      window.ResizeObserver = originalResizeObserver;
      Element.prototype.getBoundingClientRect = originalGetBoundingClientRect;
    });

    it('calls setGraphTopOffset and updates graphTopOffset state on header ref change', () => {
      // This test verifies the component structure and initial behavior
      // The actual height calculation is tested by the component's useEffect which runs when the ref is set during mount
      const { container } = renderWithRouter(<TraceDiffImpl {...defaultProps} />);
      const headerWrapper = container.querySelector('[data-testid="trace-diff-header"]').parentElement;
      const graphWrapper = container.querySelector('.TraceDiff--graphWrapper');
      expect(headerWrapper).toBeInTheDocument();
      expect(graphWrapper).toBeInTheDocument();
      expect(graphWrapper).toHaveStyle('--trace-diff-header-height: 0px');
    });

    it('setGraphTopOffset with different height', () => {
      const mockHeight = 50;

      // Mock clientHeight to trigger the state update
      Object.defineProperty(HTMLDivElement.prototype, 'clientHeight', {
        configurable: true,
        value: mockHeight,
      });

      const { container, rerender } = renderWithRouter(<TraceDiffImpl {...defaultProps} />);
      rerender(<TraceDiffImpl {...defaultProps} />);

      const graphWrapper = container.querySelector('.TraceDiff--graphWrapper');
      expect(graphWrapper).toHaveStyle(`--trace-diff-header-height: ${mockHeight}px`);

      Object.defineProperty(HTMLDivElement.prototype, 'clientHeight', {
        configurable: true,
        value: 0,
      });
    });

    it('setGraphTopOffset when clientHeight is undefined', () => {
      Object.defineProperty(HTMLDivElement.prototype, 'clientHeight', {
        configurable: true,
        value: undefined,
      });

      const { container } = renderWithRouter(<TraceDiffImpl {...defaultProps} />);
      const graphWrapper = container.querySelector('.TraceDiff--graphWrapper');
      expect(graphWrapper).toHaveStyle('--trace-diff-header-height: 0px');

      Object.defineProperty(HTMLDivElement.prototype, 'clientHeight', {
        configurable: true,
        value: 0,
      });
    });
  });

  describe('getTraceDiffProps', () => {
    const getOwnProps = ({ a = defaultA, b = defaultB, cohortIds = defaultCohortIds } = {}) => ({
      params: { a, b },
      search: queryString.stringify({ cohort: cohortIds }),
    });

    it('gets a and b from ownProps', () => {
      expect(getTraceDiffProps(getOwnProps())).toEqual(
        expect.objectContaining({
          a: defaultA,
          b: defaultB,
        })
      );
    });

    it('defaults cohort to empty array if a, b, and cohort are not available', () => {
      expect(getTraceDiffProps(getOwnProps({ a: null, b: null, cohortIds: [] })).cohort).toEqual([]);
    });

    it('gets cohort from ownProps.search and ownProps.params', () => {
      expect(getTraceDiffProps(getOwnProps()).cohort).toEqual([defaultA, defaultB, ...defaultCohortIds]);
    });

    it('filters falsy values from cohort', () => {
      expect(getTraceDiffProps(getOwnProps({ a: null })).cohort).toEqual([defaultB, ...defaultCohortIds]);

      expect(getTraceDiffProps(getOwnProps({ b: null })).cohort).toEqual([defaultA, ...defaultCohortIds]);

      const extendedCohort = [...defaultCohortIds, '', nonDefaultCohortId];
      expect(getTraceDiffProps(getOwnProps({ cohortIds: extendedCohort })).cohort).toEqual([
        defaultA,
        defaultB,
        ...defaultCohortIds,
        nonDefaultCohortId,
      ]);
    });

    it('filters redundant values from cohort', () => {
      const cohortWithExtra = [...defaultCohortIds, nonDefaultCohortId];
      expect(
        getTraceDiffProps(getOwnProps({ a: nonDefaultCohortId, cohortIds: cohortWithExtra })).cohort
      ).toEqual([nonDefaultCohortId, defaultB, ...defaultCohortIds]);

      expect(
        getTraceDiffProps(getOwnProps({ b: nonDefaultCohortId, cohortIds: cohortWithExtra })).cohort
      ).toEqual([defaultA, nonDefaultCohortId, ...defaultCohortIds]);

      const cohortWithDuplicate = [...defaultCohortIds, nonDefaultCohortId, nonDefaultCohortId];
      expect(getTraceDiffProps(getOwnProps({ cohortIds: cohortWithDuplicate })).cohort).toEqual([
        defaultA,
        defaultB,
        ...defaultCohortIds,
        nonDefaultCohortId,
      ]);
    });

    describe('v6 id param parsing (params.id contains "...")', () => {
      const makeIdProps = id => ({ params: { id } });

      it('splits params.id on "..." to extract a and b, falling back to undefined for empty sides', () => {
        const { a, b } = getTraceDiffProps(makeIdProps(`${defaultA}...${defaultB}`));
        expect(a).toBe(defaultA);
        expect(b).toBe(defaultB);

        expect(getTraceDiffProps(makeIdProps(`${defaultA}...`)).b).toBeUndefined();
        expect(getTraceDiffProps(makeIdProps(`...${defaultB}`)).a).toBeUndefined();
      });

      it('skips id parsing when params.a is already set or id has no "..."', () => {
        const withA = getTraceDiffProps({ params: { a: defaultA, id: `other...${defaultB}` } });
        expect(withA.a).toBe(defaultA);
        expect(withA.b).toBeUndefined();

        const noSep = getTraceDiffProps(makeIdProps(defaultA));
        expect(noSep.a).toBeUndefined();
        expect(noSep.b).toBeUndefined();
      });
    });
  });
});
