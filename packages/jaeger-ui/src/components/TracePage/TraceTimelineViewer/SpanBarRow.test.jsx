// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';

import SpanBarRow, { SpanListTooltip, TOOLTIP_SPAN_LIMIT } from './SpanBarRow';
import { SpanPillActionsContext } from './spanPillActions';
import SpanTreeOffset from './SpanTreeOffset';
import SpanBar from './SpanBar';
import { makeAttributes } from '../../../model/attributes';
import { GEN_AI_REQUEST_MODEL } from '../../../utils/genai/attributes';

vi.mock('./SpanTreeOffset', async importOriginal => ({
  ...(await importOriginal()),
  default: jest.fn(({ isCollapsed, onClick }) => (
    <div data-testid="span-tree-offset" onClick={onClick}>
      SpanTreeOffset: {isCollapsed ? 'collapsed' : 'expanded'}
    </div>
  )),
}));

vi.mock('./ReferencesButton', () => ({
  default: jest.fn(({ tooltipText, links, children }) => (
    <button
      type="button"
      data-testid="references-button"
      data-tooltip={tooltipText}
      data-references={JSON.stringify(links)}
    >
      {children}
    </button>
  )),
}));

vi.mock('./SpanBar', () => ({
  default: jest.fn(() => <div data-testid="span-bar">SpanBar</div>),
}));

vi.mock('./utils', async importOriginal => {
  const actual = await importOriginal();
  return {
    ...actual,
    formatDurationCompact: jest.fn(d => `formatted-${d}`),
  };
});

// SpanPill throws without a SpanPillActionsContext provider. In the app the trace page is that
// provider; a test that renders a row with pills wraps it in this one.
const spanPillActions = { applyVerb: vi.fn(), disabledReasons: () => ({ keep: null, hide: null }) };
function SpanPillActionsProvider({ children }) {
  return (
    <SpanPillActionsContext.Provider value={spanPillActions}>{children}</SpanPillActionsContext.Provider>
  );
}

describe('<SpanBarRow>', () => {
  const spanID = 'some-id';
  const defaultProps = {
    className: 'a-class-name',
    color: 'color-a',
    criticalPath: [],
    nameColumnWidth: 0.5,
    isCollapsed: false,
    isDetailExpanded: false,
    isSearchMatch: false,
    timelineBarsVisible: true,
    onDetailToggled: jest.fn(),
    onChildrenToggled: jest.fn(),
    numTicks: 5,
    rpc: {
      viewStart: 0.25,
      viewEnd: 0.75,
      color: 'color-b',
      operationName: 'rpc-op-name',
      serviceName: 'rpc-service-name',
    },
    hasOwnError: false,
    hasChildError: false,
    getViewedBounds: jest.fn().mockReturnValue({ start: 0.5, end: 0.6 }),
    span: {
      traceId: 'trace-id',
      spanID: spanID,
      name: 'op-name',
      kind: 'SERVER',
      startTime: 100,
      endTime: 200,
      duration: 100,
      attributes: makeAttributes([]),
      events: [],
      links: [],
      status: { code: 'OK' },
      resource: { attributes: makeAttributes([]), serviceName: 'service-name' },
      instrumentationScope: { name: 'scope' },
      depth: 0,
      hasChildren: true,
      childSpans: [{ spanID: 'child-span-id' }],
      relativeStartTime: 100,
      inboundLinks: [],
      warnings: null,
    },
    traceStartTime: 0,
    focusSpan: jest.fn(),
    spanPillsEnabled: false,
    useOtelTerms: false,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    defaultProps.onDetailToggled.mockReset();
    defaultProps.onChildrenToggled.mockReset();
  });

  it('renders correctly with essential elements', () => {
    render(<SpanBarRow {...defaultProps} />);
    expect(screen.getByTestId('span-tree-offset')).toBeVisible();
    expect(screen.getByRole('switch')).toBeVisible();
  });

  it('draws collapsed gaps as one element, however many gaps there are', () => {
    const { rerender } = render(<SpanBarRow {...defaultProps} />);
    expect(screen.queryByTestId('collapsed-gap-bands')).not.toBeInTheDocument();
    rerender(<SpanBarRow {...defaultProps} showCollapsedGaps />);
    expect(screen.getAllByTestId('collapsed-gap-bands')).toHaveLength(1);
  });

  it('triggers onDetailToggled when view area is clicked', () => {
    render(<SpanBarRow {...defaultProps} />);
    const spanView = screen.getByTestId('span-bar').closest('div.span-view');
    fireEvent.click(spanView);
    expect(defaultProps.onDetailToggled).toHaveBeenCalledTimes(1);
    expect(defaultProps.onDetailToggled).toHaveBeenCalledWith(spanID);
  });

  it('triggers onDetailToggled when Enter is pressed on span name', () => {
    render(<SpanBarRow {...defaultProps} />);
    const spanName = screen.getByRole('switch');
    fireEvent.keyDown(spanName, { key: 'Enter' });
    expect(defaultProps.onDetailToggled).toHaveBeenCalledTimes(1);
    expect(defaultProps.onDetailToggled).toHaveBeenCalledWith(spanID);
  });

  it('triggers onDetailToggled when Space is pressed on span name', () => {
    render(<SpanBarRow {...defaultProps} />);
    const spanName = screen.getByRole('switch');
    fireEvent.keyDown(spanName, { key: ' ' });
    expect(defaultProps.onDetailToggled).toHaveBeenCalledTimes(1);
    expect(defaultProps.onDetailToggled).toHaveBeenCalledWith(spanID);
  });

  it.each(['shiftKey', 'altKey', 'ctrlKey', 'metaKey'])(
    'triggers onDetailToggled when Enter or Space is pressed with %s on span name',
    modifier => {
      const onDetailToggled = jest.fn();
      render(<SpanBarRow {...defaultProps} onDetailToggled={onDetailToggled} />);
      const spanName = screen.getByRole('switch');
      fireEvent.keyDown(spanName, { key: 'Enter', [modifier]: true });
      fireEvent.keyDown(spanName, { key: ' ', [modifier]: true });
      expect(onDetailToggled).toHaveBeenCalledTimes(2);
      expect(onDetailToggled).toHaveBeenCalledWith(spanID);
    }
  );

  it('does not toggle children when an arrow is pressed on a focused span pill', () => {
    const onChildrenToggled = jest.fn();
    const parentKeyDown = jest.fn();
    render(
      <div onKeyDown={parentKeyDown}>
        <SpanBarRow
          {...defaultProps}
          isCollapsed
          onChildrenToggled={onChildrenToggled}
          spanPillsEnabled
          span={{
            ...defaultProps.span,
            attributes: makeAttributes([{ key: 'http.status_code', value: '200' }]),
          }}
        />
      </div>,
      { wrapper: SpanPillActionsProvider }
    );
    const pill = screen.getByLabelText('http.status_code: 200');
    fireEvent.keyDown(pill, { key: 'ArrowRight' });
    expect(onChildrenToggled).not.toHaveBeenCalled();
    expect(parentKeyDown).toHaveBeenCalledTimes(1);
  });

  it('does not trigger onDetailToggled for other keys on span name', () => {
    render(<SpanBarRow {...defaultProps} />);
    const spanName = screen.getByRole('switch');
    fireEvent.keyDown(spanName, { key: 'Tab' });
    expect(defaultProps.onDetailToggled).not.toHaveBeenCalled();
  });

  it('triggers onChildrenToggled and stops propagation when ArrowRight is pressed on a collapsed parent span', () => {
    const onChildrenToggled = jest.fn();
    const parentKeyDown = jest.fn();
    const props = {
      ...defaultProps,
      isCollapsed: true,
      span: { ...defaultProps.span, hasChildren: true },
      onChildrenToggled,
    };
    render(
      <div onKeyDown={parentKeyDown}>
        <SpanBarRow {...props} />
      </div>
    );
    const spanName = screen.getByRole('switch');
    fireEvent.keyDown(spanName, { key: 'ArrowRight' });
    expect(onChildrenToggled).toHaveBeenCalledWith(defaultProps.span.spanID);
    expect(parentKeyDown).not.toHaveBeenCalled();
  });

  it('triggers onChildrenToggled and stops propagation when ArrowLeft is pressed on an expanded parent span', () => {
    const onChildrenToggled = jest.fn();
    const parentKeyDown = jest.fn();
    const props = {
      ...defaultProps,
      isCollapsed: false,
      span: { ...defaultProps.span, hasChildren: true },
      onChildrenToggled,
    };
    render(
      <div onKeyDown={parentKeyDown}>
        <SpanBarRow {...props} />
      </div>
    );
    const spanName = screen.getByRole('switch');
    fireEvent.keyDown(spanName, { key: 'ArrowLeft' });
    expect(onChildrenToggled).toHaveBeenCalledWith(defaultProps.span.spanID);
    expect(parentKeyDown).not.toHaveBeenCalled();
  });

  it('does not trigger onChildrenToggled or stop propagation when ArrowRight is pressed on an expanded parent span', () => {
    const onChildrenToggled = jest.fn();
    const parentKeyDown = jest.fn();
    const props = {
      ...defaultProps,
      isCollapsed: false,
      span: { ...defaultProps.span, hasChildren: true },
      onChildrenToggled,
    };
    render(
      <div onKeyDown={parentKeyDown}>
        <SpanBarRow {...props} />
      </div>
    );
    const spanName = screen.getByRole('switch');
    fireEvent.keyDown(spanName, { key: 'ArrowRight' });
    expect(onChildrenToggled).not.toHaveBeenCalled();
    expect(parentKeyDown).toHaveBeenCalledTimes(1);
  });

  it('does not trigger onChildrenToggled or stop propagation when ArrowLeft is pressed on a collapsed parent span', () => {
    const onChildrenToggled = jest.fn();
    const parentKeyDown = jest.fn();
    const props = {
      ...defaultProps,
      isCollapsed: true,
      span: { ...defaultProps.span, hasChildren: true },
      onChildrenToggled,
    };
    render(
      <div onKeyDown={parentKeyDown}>
        <SpanBarRow {...props} />
      </div>
    );
    const spanName = screen.getByRole('switch');
    fireEvent.keyDown(spanName, { key: 'ArrowLeft' });
    expect(onChildrenToggled).not.toHaveBeenCalled();
    expect(parentKeyDown).toHaveBeenCalledTimes(1);
  });

  it('does not trigger onChildrenToggled or stop propagation when arrows are pressed on a leaf span', () => {
    const onChildrenToggled = jest.fn();
    const parentKeyDown = jest.fn();
    const props = {
      ...defaultProps,
      isCollapsed: true,
      span: { ...defaultProps.span, hasChildren: false, childSpans: [] },
      onChildrenToggled,
    };
    render(
      <div onKeyDown={parentKeyDown}>
        <SpanBarRow {...props} />
      </div>
    );
    const spanName = screen.getByRole('switch');
    fireEvent.keyDown(spanName, { key: 'ArrowRight' });
    fireEvent.keyDown(spanName, { key: 'ArrowLeft' });
    expect(onChildrenToggled).not.toHaveBeenCalled();
    expect(parentKeyDown).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['ArrowRight', true],
    ['ArrowLeft', false],
  ])('consumes the repeats of a held %s that toggled the children', (key, isCollapsed) => {
    const onChildrenToggled = jest.fn();
    const parentKeyDown = jest.fn();
    const renderRow = collapsed => (
      <div onKeyDown={parentKeyDown}>
        <SpanBarRow {...defaultProps} isCollapsed={collapsed} onChildrenToggled={onChildrenToggled} />
      </div>
    );
    const { rerender } = render(renderRow(isCollapsed));
    const spanName = screen.getByRole('switch');
    fireEvent.keyDown(spanName, { key });
    rerender(renderRow(!isCollapsed));
    expect(fireEvent.keyDown(spanName, { key, repeat: true })).toBe(false);
    expect(fireEvent.keyDown(spanName, { key, repeat: true })).toBe(false);
    expect(onChildrenToggled).toHaveBeenCalledTimes(1);
    expect(parentKeyDown).not.toHaveBeenCalled();

    // Another key pressed while the arrow is held does not end the arrow's press.
    fireEvent.keyDown(spanName, { key: 'Control' });
    parentKeyDown.mockClear();
    expect(fireEvent.keyDown(spanName, { key, repeat: true })).toBe(false);
    expect(parentKeyDown).not.toHaveBeenCalled();

    // A modifier added while the arrow is held leaves the repeats to the global shortcuts until
    // it is released.
    expect(fireEvent.keyDown(spanName, { key, repeat: true, shiftKey: true })).toBe(true);
    expect(parentKeyDown).toHaveBeenCalledTimes(1);
    expect(fireEvent.keyDown(spanName, { key, repeat: true })).toBe(false);
    expect(parentKeyDown).toHaveBeenCalledTimes(1);
    parentKeyDown.mockClear();

    // A fresh press has nothing to toggle, so it and its repeats reach the global shortcuts.
    fireEvent.keyDown(spanName, { key });
    fireEvent.keyDown(spanName, { key, repeat: true });
    expect(onChildrenToggled).toHaveBeenCalledTimes(1);
    expect(parentKeyDown).toHaveBeenCalledTimes(2);
  });

  it.each(['shiftKey', 'altKey', 'ctrlKey', 'metaKey'])(
    'leaves modified arrows (%s) to the global shortcuts without toggling children',
    modifier => {
      const onChildrenToggled = jest.fn();
      const parentKeyDown = jest.fn();
      const collapsed = { ...defaultProps, isCollapsed: true, onChildrenToggled };
      const expanded = { ...collapsed, isCollapsed: false };
      const { rerender } = render(
        <div onKeyDown={parentKeyDown}>
          <SpanBarRow {...collapsed} span={{ ...defaultProps.span, hasChildren: true }} />
        </div>
      );
      expect(fireEvent.keyDown(screen.getByRole('switch'), { key: 'ArrowRight', [modifier]: true })).toBe(
        true
      );
      rerender(
        <div onKeyDown={parentKeyDown}>
          <SpanBarRow {...expanded} span={{ ...defaultProps.span, hasChildren: true }} />
        </div>
      );
      expect(fireEvent.keyDown(screen.getByRole('switch'), { key: 'ArrowLeft', [modifier]: true })).toBe(
        true
      );
      expect(onChildrenToggled).not.toHaveBeenCalled();
      expect(parentKeyDown).toHaveBeenCalledTimes(2);
    }
  );

  it('preserves visible text in accessible name without overriding via aria-label', () => {
    render(<SpanBarRow {...defaultProps} />);
    const spanName = screen.getByRole('switch');
    expect(spanName).not.toHaveAttribute('aria-label');
  });

  it('triggers onChildrenToggled when SpanTreeOffset is clicked', () => {
    render(<SpanBarRow {...defaultProps} />);
    const treeOffset = screen.getByTestId('span-tree-offset');
    fireEvent.click(treeOffset);
    expect(defaultProps.onChildrenToggled).toHaveBeenCalledTimes(1);
    expect(defaultProps.onChildrenToggled).toHaveBeenCalledWith(spanID);
  });

  it('shows ReferencesButton when span has multiple references', () => {
    const span = {
      ...defaultProps.span,
      links: [
        { traceId: 't1', spanID: 's1', attributes: [] },
        { traceId: 't2', spanID: 's2', attributes: [] },
      ],
    };
    render(<SpanBarRow {...defaultProps} span={span} />);
    const btn = screen.getByTestId('references-button');
    expect(btn).toBeVisible();
    expect(btn).toHaveAttribute('data-tooltip', 'Contains multiple references');
  });

  it('shows tooltip for a single downstream reference', () => {
    const span = {
      ...defaultProps.span,
      inboundLinks: [{ traceId: 't1', spanID: 's1', attributes: [] }],
    };
    render(<SpanBarRow {...defaultProps} span={span} />);
    const btn = screen.getByTestId('references-button');
    expect(btn).toBeVisible();
    expect(btn).toHaveAttribute('data-tooltip', 'This span is referenced by another span');
  });

  it('shows tooltip for multiple downstream references', () => {
    const span = {
      ...defaultProps.span,
      inboundLinks: [
        { traceId: 't1', spanID: 's1', attributes: [] },
        { traceId: 't2', spanID: 's2', attributes: [] },
      ],
    };
    render(<SpanBarRow {...defaultProps} span={span} />);
    const btn = screen.getByTestId('references-button');
    expect(btn).toBeVisible();
    expect(btn).toHaveAttribute('data-tooltip', 'This span is referenced by multiple other spans');
  });

  it('renders with noInstrumentedServer', () => {
    const props = {
      ...defaultProps,
      rpc: null,
      noInstrumentedServer: {
        color: 'color-c',
        serviceName: 'no-instrumented-service',
      },
    };
    render(<SpanBarRow {...props} />);
    expect(screen.getByText('no-instrumented-service')).toBeVisible();
  });

  it('renders with error icon when hasOwnError is true', () => {
    const props = {
      ...defaultProps,
      hasOwnError: true,
      hasChildError: false,
    };
    render(<SpanBarRow {...props} />);
    expect(document.querySelector('.SpanBarRow--errorIcon')).toBeInTheDocument();
  });

  it('shows the status message of the span in the tooltip of the error icon', async () => {
    const span = { ...defaultProps.span, status: { code: 'ERROR', message: 'connection refused' } };
    render(<SpanBarRow {...defaultProps} span={span} hasOwnError />);
    fireEvent.mouseEnter(document.querySelector('.SpanBarRow--errorIconWrap'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('connection refused');
  });

  it('loads the tooltip of the error icon on the first hover', () => {
    const span = { ...defaultProps.span, status: { code: 'ERROR', message: 'connection refused' } };
    render(<SpanBarRow {...defaultProps} span={span} hasOwnError />);
    const errorIconWrap = document.querySelector('.SpanBarRow--errorIconWrap');
    expect(errorIconWrap.querySelector('.LazyTooltip--anchor')).not.toBeInTheDocument();
    fireEvent.mouseEnter(errorIconWrap);
    expect(errorIconWrap.querySelector('.LazyTooltip--anchor')).toBeInTheDocument();
    expect(screen.getByRole('tooltip')).toHaveTextContent('connection refused');
  });

  it('applies is-detail-expanded class when isDetailExpanded is true', () => {
    const props = {
      ...defaultProps,
      isDetailExpanded: true,
    };
    render(<SpanBarRow {...props} />);
    const link = screen.getByRole('switch');
    expect(link).toHaveClass('span-name', 'is-detail-expanded');
  });

  it('applies is-search-match classes when isSearchMatch is true', () => {
    const props = {
      ...defaultProps,
      isSearchMatch: true,
    };
    render(<SpanBarRow {...props} />);
    const row = screen.getByTestId('span-bar').closest('.span-row');
    expect(row).toHaveClass('is-search-match');
    const wrapper = screen.getByTestId('span-tree-offset').parentElement;
    expect(wrapper).toHaveClass('span-name-wrapper', 'is-search-match');
  });

  describe('search match badge', () => {
    const queryBadge = () => screen.queryByRole('img', { name: /search/ });
    const isRowHighlighted = () =>
      screen.getByTestId('span-bar').closest('.span-row').classList.contains('is-search-match');

    it.each([
      {
        rowDescription: 'is a search match and hides no search matches',
        isSearchMatch: true,
        collapsedSearchMatchCount: 0,
        expectedName: 'Matches the search',
        expectedText: '',
      },
      {
        rowDescription: 'is a search match and hides 3',
        isSearchMatch: true,
        collapsedSearchMatchCount: 3,
        expectedName: 'Matches the search; 3 search matches hidden in this collapsed span',
        expectedText: '+3',
      },
      {
        rowDescription: 'is not a search match and hides 3',
        isSearchMatch: false,
        collapsedSearchMatchCount: 3,
        expectedName: '3 search matches hidden in this collapsed span',
        expectedText: '3',
      },
      {
        rowDescription: 'is not a search match and hides 1',
        isSearchMatch: false,
        collapsedSearchMatchCount: 1,
        expectedName: '1 search match hidden in this collapsed span',
        expectedText: '1',
      },
    ])(
      'shows a badge on a row that $rowDescription',
      ({ isSearchMatch, collapsedSearchMatchCount, expectedName, expectedText }) => {
        render(
          <SpanBarRow
            {...defaultProps}
            isSearchMatch={isSearchMatch}
            collapsedSearchMatchCount={collapsedSearchMatchCount}
          />
        );
        const badge = queryBadge();
        expect(badge).toHaveAccessibleName(expectedName);
        expect(badge.textContent).toBe(expectedText);
        expect(badge.querySelector('svg')).toBeInTheDocument();
        expect(isRowHighlighted()).toBe(isSearchMatch);
      }
    );

    it('shows no badge on a row that is not a search match and hides none', () => {
      render(<SpanBarRow {...defaultProps} isSearchMatch={false} collapsedSearchMatchCount={0} />);
      expect(queryBadge()).not.toBeInTheDocument();
      expect(isRowHighlighted()).toBe(false);
    });

    it('shows the name of the badge in a tooltip on hover', () => {
      render(<SpanBarRow {...defaultProps} isSearchMatch collapsedSearchMatchCount={3} />);
      fireEvent.mouseEnter(queryBadge());
      expect(screen.getByRole('tooltip')).toHaveTextContent(
        'Matches the search; 3 search matches hidden in this collapsed span'
      );
    });

    it('places the badge in the name column, outside the wrapper that grows on hover', () => {
      render(<SpanBarRow {...defaultProps} isSearchMatch collapsedSearchMatchCount={3} />);
      const wrapper = screen.getByTestId('span-tree-offset').parentElement;
      expect(wrapper).toHaveClass('span-name-wrapper');
      expect(wrapper).not.toContainElement(queryBadge());
      expect(queryBadge().parentElement).toBe(wrapper.parentElement);
    });

    it('reserves the width of the badge with a hidden spacer only on a row that has a badge', () => {
      const { rerender } = render(
        <SpanBarRow {...defaultProps} isSearchMatch collapsedSearchMatchCount={123} />
      );
      const wrapper = screen.getByTestId('span-tree-offset').parentElement;
      const spacer = screen.getByTestId('search-match-badge-spacer');
      expect(wrapper.lastElementChild).toBe(spacer);
      expect(spacer.textContent).toBe('+123');
      expect(spacer.textContent).toBe(queryBadge().textContent);
      expect(spacer.querySelector('svg')).toBeInTheDocument();
      expect(spacer).toHaveAttribute('aria-hidden', 'true');
      // The row exposes one element with the name of the badge, which is the badge.
      expect(screen.getAllByRole('img', { name: /search/ })).toEqual([queryBadge()]);
      expect(queryBadge()).not.toBe(spacer);

      rerender(<SpanBarRow {...defaultProps} isSearchMatch={false} collapsedSearchMatchCount={0} />);
      expect(screen.queryByTestId('search-match-badge-spacer')).not.toBeInTheDocument();
    });

    describe('description of the child-count toggle', () => {
      const getToggle = () => screen.getByRole('button', { name: /^(Expand|Collapse) child spans$/ });
      let renderMockSpanTreeOffset;

      // These tests read the toggle, so they render the SpanTreeOffset component in place of its mock.
      beforeEach(async () => {
        const { default: ActualSpanTreeOffset } = await vi.importActual('./SpanTreeOffset');
        renderMockSpanTreeOffset = SpanTreeOffset.getMockImplementation();
        SpanTreeOffset.mockImplementation(props => <ActualSpanTreeOffset {...props} />);
      });

      afterEach(() => {
        SpanTreeOffset.mockImplementation(renderMockSpanTreeOffset);
      });

      it('describes the toggle of a collapsed row that hides search matches by the badge', () => {
        render(
          <SpanBarRow {...defaultProps} isCollapsed isSearchMatch={false} collapsedSearchMatchCount={3} />
        );
        // The test asserts the reference and the name of its target, because jest-dom computes
        // an accessible description without the aria-label of the element that it points at.
        const describingElement = document.getElementById(getToggle().getAttribute('aria-describedby'));
        expect(describingElement).toBe(queryBadge());
        expect(describingElement).toHaveAccessibleName('3 search matches hidden in this collapsed span');
        expect(screen.getByTestId('search-match-badge-spacer')).not.toHaveAttribute('id');
      });

      it('gives the toggle of a row without a badge no description', () => {
        render(<SpanBarRow {...defaultProps} isSearchMatch={false} collapsedSearchMatchCount={0} />);
        expect(getToggle()).not.toHaveAttribute('aria-describedby');
      });
    });
  });

  it('applies is-children-collapsed class when isParent is true and isCollapsed is true', () => {
    const props = {
      ...defaultProps,
      isCollapsed: true,
    };
    render(<SpanBarRow {...props} />);
    const svcName = screen.getByText('service-name').closest('.span-svc-name');
    expect(svcName).toHaveClass('span-svc-name', 'is-children-collapsed');
  });

  describe('tree-only mode (timelineBarsVisible=false)', () => {
    // TraceTimelineViewer passes nameColumnWidth=1 when timeline bars are hidden.
    const barsHiddenProps = { ...defaultProps, timelineBarsVisible: false, nameColumnWidth: 1 };

    it('does not render the span-view cell', () => {
      render(<SpanBarRow {...barsHiddenProps} />);
      expect(screen.queryByTestId('span-bar')).not.toBeInTheDocument();
    });

    it('renders the span name column at full width', () => {
      const { container } = render(<SpanBarRow {...barsHiddenProps} />);
      const nameCell = container.querySelector('.span-name-column');
      expect(nameCell).toHaveStyle('flex-basis: 100%');
      expect(nameCell).toHaveStyle('max-width: 100%');
    });
  });

  describe('span pills', () => {
    it('renders pills with error styling for 5xx status codes', () => {
      render(
        <SpanBarRow
          {...defaultProps}
          spanPillsEnabled
          span={{
            ...defaultProps.span,
            attributes: makeAttributes([{ key: 'http.status_code', value: '500' }]),
          }}
        />,
        { wrapper: SpanPillActionsProvider }
      );
      const errorPill = screen.getByLabelText('http.status_code: 500');
      expect(errorPill).toBeInTheDocument();
      expect(errorPill).toHaveClass('is-error');
    });

    it('renders neutral pills without error styling for non-5xx', () => {
      render(
        <SpanBarRow
          {...defaultProps}
          spanPillsEnabled
          span={{
            ...defaultProps.span,
            attributes: makeAttributes([{ key: 'http.status_code', value: '200' }]),
          }}
        />,
        { wrapper: SpanPillActionsProvider }
      );
      const pill = screen.getByLabelText('http.status_code: 200');
      expect(pill).toBeInTheDocument();
      expect(pill).not.toHaveClass('is-error');
    });

    it('does not render pills when spanPillsEnabled is false', () => {
      render(
        <SpanBarRow
          {...defaultProps}
          spanPillsEnabled={false}
          span={{
            ...defaultProps.span,
            attributes: makeAttributes([{ key: 'http.status_code', value: '200' }]),
          }}
        />,
        { wrapper: SpanPillActionsProvider }
      );
      expect(screen.queryByLabelText(/http\.status_code/)).not.toBeInTheDocument();
    });

    it('renders a pill for gen_ai.request.model', () => {
      render(
        <SpanBarRow
          {...defaultProps}
          spanPillsEnabled
          span={{
            ...defaultProps.span,
            attributes: makeAttributes([{ key: GEN_AI_REQUEST_MODEL, value: 'gpt-4o' }]),
          }}
        />,
        { wrapper: SpanPillActionsProvider }
      );
      const pill = screen.getByLabelText('gen_ai.request.model: gpt-4o');
      expect(pill).toBeInTheDocument();
      expect(pill).not.toHaveClass('is-error');
    });

    it('renders both an http status pill and a gen_ai.request.model pill when both are present', () => {
      render(
        <SpanBarRow
          {...defaultProps}
          spanPillsEnabled
          span={{
            ...defaultProps.span,
            attributes: makeAttributes([
              { key: 'http.status_code', value: '500' },
              { key: GEN_AI_REQUEST_MODEL, value: 'claude-3-haiku' },
            ]),
          }}
        />,
        { wrapper: SpanPillActionsProvider }
      );
      expect(screen.getByLabelText('http.status_code: 500')).toBeInTheDocument();
      expect(screen.getByLabelText('gen_ai.request.model: claude-3-haiku')).toBeInTheDocument();
    });

    it('renders multiple pills from span attributes', () => {
      render(
        <SpanBarRow
          {...defaultProps}
          spanPillsEnabled
          span={{
            ...defaultProps.span,
            attributes: makeAttributes([
              { key: 'http.status_code', value: '200' },
              { key: 'http.method', value: 'GET' },
            ]),
          }}
        />,
        { wrapper: SpanPillActionsProvider }
      );
      expect(screen.getByLabelText('http.status_code: 200')).toBeInTheDocument();
      expect(screen.getByLabelText('http.method: GET')).toBeInTheDocument();
    });

    it('shows the pill label and value as a tooltip on hover', async () => {
      render(
        <SpanBarRow
          {...defaultProps}
          spanPillsEnabled
          span={{
            ...defaultProps.span,
            attributes: makeAttributes([{ key: 'http.status_code', value: '200' }]),
          }}
        />,
        { wrapper: SpanPillActionsProvider }
      );
      fireEvent.mouseEnter(screen.getByLabelText('http.status_code: 200').parentElement);
      expect(await screen.findByRole('tooltip')).toHaveTextContent('http.status_code: 200');
    });

    it('shows the full label and value in the tooltip, so a CSS-truncated pill value is still discoverable on hover', async () => {
      const longModel = 'gpt-4o-2024-08-06-fine-tuned-deployment-name';
      render(
        <SpanBarRow
          {...defaultProps}
          spanPillsEnabled
          span={{
            ...defaultProps.span,
            attributes: makeAttributes([{ key: GEN_AI_REQUEST_MODEL, value: longModel }]),
          }}
        />,
        { wrapper: SpanPillActionsProvider }
      );
      const pill = screen.getByLabelText(`gen_ai.request.model: ${longModel}`);
      fireEvent.mouseEnter(pill.parentElement);
      expect(await screen.findByRole('tooltip')).toHaveTextContent(`gen_ai.request.model: ${longModel}`);
    });
  });

  it('sets longLabel and hintSide to right when viewStart <= 1 - viewEnd', () => {
    const getViewedBounds = jest.fn().mockReturnValue({ start: 0.2, end: 0.3 });
    const props = {
      ...defaultProps,
      getViewedBounds,
      span: {
        ...defaultProps.span,
        startTime: 100,
        duration: 50,
      },
    };
    render(<SpanBarRow {...props} />);
    expect(SpanBar).toHaveBeenCalledWith(
      expect.objectContaining({
        longLabel: 'formatted-50 | service-name::op-name',
        hintSide: 'right',
      }),
      undefined
    );
  });

  describe('GenAI icon', () => {
    it('shows no GenAI icon for a standard span', () => {
      render(<SpanBarRow {...defaultProps} />);
      expect(
        screen.queryByRole('img', { name: /LLM call|MCP Tool call|AI Agent|Retrieval|GenAI span/ })
      ).not.toBeInTheDocument();
    });

    it('shows an LLM call icon when span.genAIKind=LLM_CALL', () => {
      const span = { ...defaultProps.span, genAIKind: 'LLM_CALL' };
      render(<SpanBarRow {...defaultProps} span={span} />);
      expect(screen.getByRole('img', { name: 'LLM call' })).toBeInTheDocument();
    });

    it('shows a tool call icon when span.genAIKind=TOOL_CALL', () => {
      const span = { ...defaultProps.span, genAIKind: 'TOOL_CALL' };
      render(<SpanBarRow {...defaultProps} span={span} />);
      expect(screen.getByRole('img', { name: 'MCP Tool call' })).toBeInTheDocument();
    });

    it('shows an agent icon when span.genAIKind=AGENT', () => {
      const span = { ...defaultProps.span, genAIKind: 'AGENT' };
      render(<SpanBarRow {...defaultProps} span={span} />);
      expect(screen.getByRole('img', { name: 'AI Agent' })).toBeInTheDocument();
    });

    it('shows a retrieval icon when span.genAIKind=RETRIEVAL', () => {
      const span = { ...defaultProps.span, genAIKind: 'RETRIEVAL' };
      render(<SpanBarRow {...defaultProps} span={span} />);
      expect(screen.getByRole('img', { name: 'Retrieval' })).toBeInTheDocument();
    });

    it('shows a generic GenAI icon when span.genAIKind=UNKNOWN_GENAI', () => {
      const span = { ...defaultProps.span, genAIKind: 'UNKNOWN_GENAI' };
      render(<SpanBarRow {...defaultProps} span={span} />);
      expect(screen.getByRole('img', { name: 'GenAI span' })).toBeInTheDocument();
    });

    it('renders exactly one icon for a GenAI span — kind icon, not also a namespace icon (#4217)', () => {
      const span = {
        ...defaultProps.span,
        genAIKind: 'LLM_CALL',
        attributes: makeAttributes([{ key: 'gen_ai.system', value: 'openai' }]),
      };
      const { container } = render(<SpanBarRow {...defaultProps} span={span} />);
      expect(container.querySelectorAll('.SpanDecorationIcon')).toHaveLength(1);
      expect(screen.getByRole('img', { name: 'LLM call' })).toBeInTheDocument();
    });

    it('still renders exactly one icon when a GenAI span also carries http attributes (#4217)', () => {
      // Root HTTP server span for a GenAI agent often carries both gen_ai.* and
      // http.* attributes. The unified resolver must not fall through to http.
      const span = {
        ...defaultProps.span,
        genAIKind: 'AGENT',
        attributes: makeAttributes([
          { key: 'gen_ai.operation.name', value: 'invoke_agent' },
          { key: 'http.request.method', value: 'POST' },
          { key: 'http.response.status_code', value: 200 },
        ]),
      };
      const { container } = render(<SpanBarRow {...defaultProps} span={span} />);
      expect(container.querySelectorAll('.SpanDecorationIcon')).toHaveLength(1);
      expect(screen.getByRole('img', { name: 'AI Agent' })).toBeInTheDocument();
    });

    it('renders the decoration icon before the error icon', () => {
      const span = { ...defaultProps.span, genAIKind: 'LLM_CALL' };
      const { container } = render(<SpanBarRow {...defaultProps} span={span} hasOwnError />);
      const svcName = container.querySelector('.span-svc-name');
      const decoration = svcName.querySelector('.SpanDecorationIcon');
      const error = svcName.querySelector('.SpanBarRow--errorIcon');
      expect(decoration).toBeTruthy();
      expect(error).toBeTruthy();
      // DOCUMENT_POSITION_FOLLOWING (4): error comes after decoration in the tree.
      expect(decoration.compareDocumentPosition(error) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });
  describe('lift mode', () => {
    const filteredOutSpan = {
      spanID: 'hidden-1',
      name: 'gateway',
      resource: { serviceName: 'mcp-gateway' },
    };
    const errorSpan = { spanID: 'err-1', name: 'GET /pods', resource: { serviceName: 'k8s-api' } };
    const liftedTree = {
      parentOf: () => null,
      isLastChild: () => false,
      depthOf: () => 1,
      childCount: () => 0,
      liftedPast: () => [filteredOutSpan],
      filteredOutErrors: () => [errorSpan, errorSpan, errorSpan, errorSpan, errorSpan, errorSpan, errorSpan],
      filteredOutErrorIDs: () => new Set(['err-1']),
    };

    it('draws the indent guides from the lifted tree', () => {
      render(<SpanBarRow {...defaultProps} tree={liftedTree} />);
      // The recorded span has a child; the lifted tree reports none and draws the row as a root.
      expect(SpanTreeOffset.mock.lastCall[0]).toEqual(
        expect.objectContaining({ ancestors: [], childCount: 0 })
      );
    });

    it('marks a lifted row with the connector glyph and names the hidden spans on hover', async () => {
      render(<SpanBarRow {...defaultProps} tree={liftedTree} />);
      fireEvent.mouseEnter(screen.getByTestId('lifted-glyph'));
      const tooltip = await screen.findByRole('tooltip');
      expect(tooltip).toHaveTextContent('Lifted past 1 hidden span');
      expect(tooltip.querySelectorAll('li')).toHaveLength(1);
      expect(tooltip.querySelector('li')).toHaveTextContent('mcp-gateway::gateway');
    });

    it('shows a hidden-errors badge whose hover text names at most a few spans', () => {
      render(<SpanBarRow {...defaultProps} tree={liftedTree} />);
      expect(screen.getByTestId('hidden-errors')).toHaveTextContent('7 hidden errors');
      const { container } = render(
        <SpanListTooltip heading="Hidden" spans={liftedTree.filteredOutErrors()} />
      );
      const items = container.querySelectorAll('li');
      expect(items).toHaveLength(TOOLTIP_SPAN_LIMIT + 1);
      expect(items[0]).toHaveTextContent('k8s-api::GET /pods');
      expect(items[TOOLTIP_SPAN_LIMIT]).toHaveTextContent('and 1 more');
    });

    it('reads whether the row has children from the tree, not from the span', () => {
      render(<SpanBarRow {...defaultProps} tree={liftedTree} />);
      expect(screen.queryByTestId('lifted-glyph')).toBeInTheDocument();
      expect(screen.queryByTestId('hidden-errors')).toBeInTheDocument();
      // The SpanTreeOffset mock toggles children through onClick; with no children the row passes none.
      fireEvent.click(screen.getByTestId('span-tree-offset'));
      expect(defaultProps.onChildrenToggled).not.toHaveBeenCalled();
    });

    it('renders neither the glyph nor the badge for a span of the plain tree', () => {
      render(<SpanBarRow {...defaultProps} />);
      expect(screen.queryByTestId('lifted-glyph')).toBeNull();
      expect(screen.queryByTestId('hidden-errors')).toBeNull();
    });
  });

  describe('showServiceName', () => {
    it('renders the service name by default', () => {
      render(<SpanBarRow {...defaultProps} rpc={null} />);
      expect(screen.getByText('service-name')).not.toHaveClass('SpanBarRow--visuallyHidden');
    });

    it('renders the service name when showServiceName is true', () => {
      render(<SpanBarRow {...defaultProps} rpc={null} showServiceName />);
      expect(screen.getByText('service-name')).not.toHaveClass('SpanBarRow--visuallyHidden');
    });

    it('visually hides the service name when showServiceName is false', () => {
      render(<SpanBarRow {...defaultProps} rpc={null} showServiceName={false} />);
      expect(screen.getByText('service-name')).toHaveClass('SpanBarRow--visuallyHidden');
      expect(screen.getByRole('switch', { name: /service-name\s*op-name/ })).toBeInTheDocument();
    });

    it('still shows the operation name when service name is hidden', () => {
      render(<SpanBarRow {...defaultProps} rpc={null} showServiceName={false} />);
      expect(screen.getByText('op-name')).toBeInTheDocument();
    });

    it('keeps service name visible when rpc is present even if showServiceName is false', () => {
      const rpc = {
        color: '#f00',
        operationName: 'rpc-op',
        serviceName: 'rpc-service',
        viewEnd: 1,
        viewStart: 0,
      };
      render(<SpanBarRow {...defaultProps} rpc={rpc} showServiceName={false} />);
      expect(screen.getByText('service-name')).not.toHaveClass('SpanBarRow--visuallyHidden');
      expect(screen.getByText('rpc-service')).toBeInTheDocument();
    });

    it('keeps service name visible when noInstrumentedServer is present even if showServiceName is false', () => {
      const noInstrumentedServer = {
        serviceName: 'peer-service',
        color: '#0f0',
      };
      render(
        <SpanBarRow
          {...defaultProps}
          rpc={null}
          noInstrumentedServer={noInstrumentedServer}
          showServiceName={false}
        />
      );
      expect(screen.getByText('service-name')).not.toHaveClass('SpanBarRow--visuallyHidden');
      expect(screen.getByText('peer-service')).toBeInTheDocument();
    });

    it('keeps service name visible when operationName is empty even if showServiceName is false', () => {
      const span = { ...defaultProps.span, name: '' };
      render(<SpanBarRow {...defaultProps} span={span} rpc={null} showServiceName={false} />);
      expect(screen.getByText('service-name')).not.toHaveClass('SpanBarRow--visuallyHidden');
    });

    it('applies is-children-collapsed to endpoint-name when showServiceName is false and children are collapsed', () => {
      render(<SpanBarRow {...defaultProps} rpc={null} showServiceName={false} isCollapsed />);
      const endpoint = screen.getByText('op-name');
      expect(endpoint).toHaveClass('endpoint-name', 'is-children-collapsed');
    });
  });

  describe('custom attribute columns', () => {
    it('renders attribute cells, adjusts timeline cell width, shows LazyTooltip on hover, and toggles detail on click', () => {
      const span = {
        ...defaultProps.span,
        attributes: makeAttributes([
          { key: 'http.status_code', value: 201 },
          { key: 'empty.attr', value: '' },
        ]),
        resource: {
          serviceName: 'service-name',
          attributes: makeAttributes([{ key: 'service.version', value: '3.1.0' }]),
        },
      };
      const attributeColumns = [
        { key: 'http.status_code', width: 0.1 },
        { key: 'service.version', width: 0.15 },
        { key: 'empty.attr', width: 0.05 },
        { key: 'missing.attr', width: 0.05 },
      ];

      const { container } = render(
        <SpanBarRow {...defaultProps} nameColumnWidth={0.3} span={span} attributeColumns={attributeColumns} />
      );

      const attrCells = container.querySelectorAll('.SpanBarRow--attributeCell');
      expect(attrCells).toHaveLength(4);
      expect(attrCells[0]).toHaveTextContent('201');
      expect(attrCells[1]).toHaveTextContent('3.1.0');
      expect(attrCells[2]).toHaveTextContent('');
      expect(attrCells[3]).toHaveTextContent('');

      // Timeline cell width: 1 - 0.3 (name) - 0.35 (attrs) = 0.35 -> 35%
      const timelineCell = container.querySelector('.span-view');
      expect(parseFloat(timelineCell.style.flexBasis)).toBeCloseTo(35);

      fireEvent.mouseEnter(attrCells[0].querySelector('.SpanBarRow--attributeValue'));
      expect(screen.getByRole('tooltip')).toHaveTextContent('http.status_code: 201');

      fireEvent.click(attrCells[1]);
      expect(defaultProps.onDetailToggled).toHaveBeenCalledWith(defaultProps.span.spanID);
    });
  });
});
