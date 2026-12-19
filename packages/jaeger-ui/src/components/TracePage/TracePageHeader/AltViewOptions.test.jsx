// Copyright (c) 2019 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { BrowserRouter } from 'react-router-dom';
import AltViewOptions from './AltViewOptions';
import * as track from './TracePageHeader.track';
import { ETraceViewType } from '../types';
import { jaegerClient } from '../../../api/v3/client';
import { downloadTraces } from '../../../utils/download-traces';
import { queryClient } from '../../../query/app-query-client';

vi.mock('../../../api/v3/client', () => ({ jaegerClient: { fetchTrace: vi.fn() } }));
vi.mock('../../../utils/download-traces', () => ({ downloadTraces: vi.fn() }));

vi.mock('antd', async () => {
  const originalModule = await vi.importActual('antd');
  return {
    ...originalModule,
    Dropdown: ({ children, menu, onOpenChange, autoFocus }) => {
      const menuRef = React.useRef(null);
      return (
        <div data-testid="dropdown">
          <div
            data-testid="dropdown-trigger"
            onClick={() => {
              onOpenChange?.(true);
              // Mirror Ant Design's autoFocus: it focuses this dropdown's
              // own menu root (role="menu") when the menu opens, never an
              // item in another dropdown's portal.
              if (autoFocus) {
                menuRef.current?.focus();
              }
            }}
          >
            {children}
          </div>
          <div data-testid="dropdown-menu" role="menu" tabIndex={0} ref={menuRef}>
            {menu.items.map(item => (
              <div
                key={item.key}
                data-testid={`menu-item-${item.key}`}
                className="ant-dropdown-menu-item"
                role="menuitem"
                tabIndex={-1}
                onClick={() => {
                  // Mirror rc-menu: a mouse click on a menu item calls the
                  // item's onClick, and is ignored when the item is disabled.
                  if (!item.disabled) {
                    item.onClick?.();
                  }
                }}
                onKeyDown={e => {
                  // Mirror rc-menu MenuItem: Enter on a focused menu item
                  // calls the item's onClick. It does not synthesize a
                  // click on the label, and it does not check disabled,
                  // so a disabled item's own handler must guard itself.
                  if (e.key === 'Enter') {
                    item.onClick?.();
                  }
                }}
              >
                {item.label}
              </div>
            ))}
          </div>
        </div>
      );
    },
    message: { error: vi.fn() },
    Button: ({ children, className }) => (
      <button type="button" className={className} data-testid="dropdown-button">
        {children}
      </button>
    ),
  };
});

describe('AltViewOptions', () => {
  let trackViewChange;

  const props = {
    viewType: ETraceViewType.TraceTimelineViewer,
    traceID: 'test trace ID',
    onTraceViewChange: jest.fn(),
    disableJsonView: false,
  };

  beforeAll(() => {
    trackViewChange = jest.spyOn(track, 'trackViewChange');
  });

  afterEach(() => {
    jest.clearAllMocks();
    cleanup();
    queryClient.removeQueries({ queryKey: ['uploadedSummaries'] });
    queryClient.removeQueries({ queryKey: ['uploadedRawTraces'] });
  });

  const setUploaded = (traceID, raw) => {
    queryClient.setQueryData(['uploadedSummaries'], [{ traceID }]);
    queryClient.setQueryData(['uploadedRawTraces'], [raw]);
  };

  const renderComponent = (customProps = {}) => {
    const mergedProps = { ...props, ...customProps };
    return render(
      <BrowserRouter>
        <AltViewOptions {...mergedProps} />
      </BrowserRouter>
    );
  };

  it('renders dropdown button displaying the current view type', () => {
    renderComponent();
    const button = screen.getByTestId('dropdown-button');
    expect(button).toHaveTextContent('Trace Timeline');
  });

  it('moves focus inside the menu when the dropdown opens', async () => {
    renderComponent();
    const menu = screen.getByTestId('dropdown-menu');
    expect(document.activeElement).not.toBe(menu);
    fireEvent.click(screen.getByTestId('dropdown-button'));
    // Ant Design's autoFocus focuses this dropdown's menu root, so focus is
    // inside [role="menu"] and the global shortcut guard in TracePage engages.
    await waitFor(() => expect(document.activeElement).toBe(menu));
    expect(document.activeElement.closest('[role="menu"]')).toBe(menu);
  });

  it('does not focus a menu item in a hidden dropdown opened earlier', async () => {
    // Ant Design keeps closed dropdowns mounted in a portal with
    // .ant-dropdown-hidden, so a hidden dropdown's items can appear earlier
    // in the DOM than this dropdown's items. Focus must land in this
    // dropdown's own menu, not on the hidden item.
    const hidden = document.createElement('div');
    hidden.className = 'ant-dropdown ant-dropdown-hidden';
    hidden.innerHTML =
      '<ul class="ant-dropdown-menu" role="menu">' +
      '<li class="ant-dropdown-menu-item" tabindex="-1" data-testid="hidden-menu-item">Hidden</li>' +
      '</ul>';
    document.body.appendChild(hidden);
    try {
      renderComponent();
      const menu = screen.getByTestId('dropdown-menu');
      fireEvent.click(screen.getByTestId('dropdown-button'));
      await waitFor(() => expect(document.activeElement).toBe(menu));
      expect(document.activeElement).not.toBe(screen.getByTestId('hidden-menu-item'));
      expect(document.activeElement.closest('[role="menu"]')).toBe(menu);
    } finally {
      hidden.remove();
    }
  });

  it('shows "Alternate Views" when viewType is not in MENU_ITEMS', () => {
    renderComponent({ viewType: 'UnknownViewType' });
    const button = screen.getByTestId('dropdown-button');
    expect(button).toHaveTextContent('Alternate Views');
  });

  it('shows all alternate view options except current view', () => {
    renderComponent();

    expect(screen.queryByTestId('menu-item-TraceTimelineViewer')).not.toBeInTheDocument();

    expect(screen.getByTestId('menu-item-TraceGraph')).toBeInTheDocument();
    expect(screen.getByTestId('menu-item-TraceStatistics')).toBeInTheDocument();
    expect(screen.getByTestId('menu-item-TraceSpansView')).toBeInTheDocument();
    expect(screen.getByTestId('menu-item-TraceFlamegraph')).toBeInTheDocument();
    expect(screen.getByTestId('menu-item-TraceLogs')).toBeInTheDocument();
    expect(screen.getByTestId('menu-item-GenAITimelineViewer')).toBeInTheDocument();
    expect(screen.getByTestId('menu-item-trace-json')).toBeInTheDocument();
    expect(screen.getByTestId('menu-item-trace-json-unadjusted')).toBeInTheDocument();
  });

  it('always shows GenAI View regardless of trace type', () => {
    renderComponent();
    expect(screen.getByTestId('menu-item-GenAITimelineViewer')).toBeInTheDocument();
  });

  it('hides json links when disableJsonView is true', () => {
    renderComponent({ disableJsonView: true });

    expect(screen.queryByTestId('menu-item-trace-json')).not.toBeInTheDocument();
    expect(screen.queryByTestId('menu-item-trace-json-unadjusted')).not.toBeInTheDocument();
    expect(screen.queryByTestId('menu-item-trace-json-download')).not.toBeInTheDocument();

    expect(screen.getByTestId('menu-item-TraceGraph')).toBeInTheDocument();
    expect(screen.getByTestId('menu-item-TraceStatistics')).toBeInTheDocument();
  });

  it.each([
    [ETraceViewType.TraceGraph, 'menu-item-TraceGraph'],
    [ETraceViewType.TraceStatistics, 'menu-item-TraceStatistics'],
    [ETraceViewType.TraceSpansView, 'menu-item-TraceSpansView'],
    [ETraceViewType.TraceFlamegraph, 'menu-item-TraceFlamegraph'],
    [ETraceViewType.TraceLogs, 'menu-item-TraceLogs'],
    [ETraceViewType.GenAITimelineViewer, 'menu-item-GenAITimelineViewer'],
  ])('tracks and changes view for %s', (viewType, testId) => {
    renderComponent({ viewType: ETraceViewType.TraceTimelineViewer });
    fireEvent.click(screen.getByTestId(testId));
    expect(props.onTraceViewChange).toHaveBeenCalledWith(viewType);
    expect(trackViewChange).toHaveBeenCalledWith(viewType);
  });

  it.each([
    [ETraceViewType.TraceGraph, 'menu-item-TraceGraph'],
    [ETraceViewType.TraceStatistics, 'menu-item-TraceStatistics'],
    [ETraceViewType.TraceSpansView, 'menu-item-TraceSpansView'],
    [ETraceViewType.TraceFlamegraph, 'menu-item-TraceFlamegraph'],
    [ETraceViewType.TraceLogs, 'menu-item-TraceLogs'],
    [ETraceViewType.GenAITimelineViewer, 'menu-item-GenAITimelineViewer'],
  ])('selects a view with Enter for %s', (viewType, testId) => {
    // Before this fix the handler lived only on a nested anchor with no href,
    // and rc-menu calls the item's onClick on Enter without clicking the
    // label, so Enter on a focused item did nothing.
    renderComponent({ viewType: ETraceViewType.TraceTimelineViewer });
    fireEvent.keyDown(screen.getByTestId(testId), { key: 'Enter' });
    expect(props.onTraceViewChange).toHaveBeenCalledWith(viewType);
    expect(trackViewChange).toHaveBeenCalledWith(viewType);
  });

  it('starts a download with Enter', async () => {
    const traceID = 'abc123';
    const traceIdHex = traceID.padStart(32, '0');
    const wire = { resourceSpans: [] };
    jaegerClient.fetchTrace.mockResolvedValue(wire);
    renderComponent({ traceID });

    fireEvent.keyDown(screen.getByTestId('menu-item-trace-json-download'), { key: 'Enter' });

    await waitFor(() => expect(downloadTraces).toHaveBeenCalledWith([wire], `trace-${traceIdHex}.json`));
    expect(jaegerClient.fetchTrace).toHaveBeenCalledWith(traceIdHex);
  });

  it('ignores Enter while a backend download is in flight', async () => {
    let resolveFetch;
    jaegerClient.fetchTrace.mockReturnValue(
      new Promise(resolve => {
        resolveFetch = resolve;
      })
    );
    renderComponent({ traceID: 'abc123' });

    const item = screen.getByTestId('menu-item-trace-json-download');
    fireEvent.keyDown(item, { key: 'Enter' });
    await waitFor(() => expect(item).toHaveTextContent('Downloading Trace…'));
    // rc-menu still calls the item's onClick on Enter while it is disabled,
    // so the downloadingRef guard in downloadTrace is what stops the second
    // download, not the disabled flag.
    fireEvent.keyDown(item, { key: 'Enter' });
    expect(jaegerClient.fetchTrace).toHaveBeenCalledTimes(1);

    resolveFetch({ resourceSpans: [] });
    await waitFor(() => expect(item).toHaveTextContent('Download Trace (OTLP JSON)'));
    expect(downloadTraces).toHaveBeenCalledTimes(1);
  });

  it('renders JSON links to the v3 trace endpoint', () => {
    const traceID = '0123456789abcdef0123456789abcdef';
    renderComponent({ traceID });

    const jsonMenuItem = screen.getByTestId('menu-item-trace-json');
    const jsonLink = jsonMenuItem.querySelector('a');
    expect(jsonLink).toHaveAttribute('href', `/api/v3/traces/${traceID}?prettyPrint=true`);

    const rawJsonMenuItem = screen.getByTestId('menu-item-trace-json-unadjusted');
    const rawJsonLink = rawJsonMenuItem.querySelector('a');
    expect(rawJsonLink).toHaveAttribute('href', `/api/v3/traces/${traceID}?rawTraces=true&prettyPrint=true`);
  });

  it('pads short trace IDs to 32 hex characters in JSON links', () => {
    renderComponent({ traceID: 'abc123' });

    const jsonLink = screen.getByTestId('menu-item-trace-json').querySelector('a');
    expect(jsonLink).toHaveAttribute('href', `/api/v3/traces/${'abc123'.padStart(32, '0')}?prettyPrint=true`);
  });

  it('downloads the trace as returned by the backend', async () => {
    const traceID = 'abc123';
    const traceIdHex = traceID.padStart(32, '0');
    const wire = { resourceSpans: [] };
    jaegerClient.fetchTrace.mockResolvedValue(wire);
    const trackJsonDownload = vi.spyOn(track, 'trackJsonDownload');
    renderComponent({ traceID });

    fireEvent.click(screen.getByTestId('menu-item-trace-json-download'));

    await waitFor(() => expect(downloadTraces).toHaveBeenCalledWith([wire], `trace-${traceIdHex}.json`));
    expect(jaegerClient.fetchTrace).toHaveBeenCalledWith(traceIdHex);
    expect(trackJsonDownload).toHaveBeenCalled();
  });

  it('shows an error when the trace download fails', async () => {
    const { message } = await import('antd');
    jaegerClient.fetchTrace.mockRejectedValue(new Error('boom'));
    renderComponent({ traceID: 'abc123' });

    fireEvent.click(screen.getByTestId('menu-item-trace-json-download'));

    await waitFor(() => expect(message.error).toHaveBeenCalledWith('Failed to download trace: boom'));
    expect(downloadTraces).not.toHaveBeenCalled();
  });

  it('reports non-Error rejections in the download error message', async () => {
    const { message } = await import('antd');
    jaegerClient.fetchTrace.mockRejectedValue('offline');
    renderComponent({ traceID: 'abc123' });

    fireEvent.click(screen.getByTestId('menu-item-trace-json-download'));

    await waitFor(() => expect(message.error).toHaveBeenCalledWith('Failed to download trace: offline'));
  });

  it('downloads an uploaded OTLP trace from the upload cache instead of the backend', () => {
    const traceID = '0123456789abcdef0123456789abcdef';
    const raw = { resourceSpans: [{ scopeSpans: [{ spans: [{ traceId: traceID }] }] }] };
    setUploaded(traceID, raw);
    renderComponent({ traceID });

    fireEvent.click(screen.getByTestId('menu-item-trace-json-download'));

    expect(downloadTraces).toHaveBeenCalledWith([raw], `trace-${traceID}.json`);
    expect(jaegerClient.fetchTrace).not.toHaveBeenCalled();
  });

  it('hides the download for an uploaded legacy Jaeger JSON trace', () => {
    setUploaded('abc123', { traceID: 'abc123', spans: [], processes: {} });
    renderComponent({ traceID: 'abc123' });

    expect(screen.queryByTestId('menu-item-trace-json-download')).not.toBeInTheDocument();
    expect(screen.getByTestId('menu-item-trace-json')).toBeInTheDocument();
  });

  it('ignores clicks while a backend download is in flight', async () => {
    let resolveFetch;
    jaegerClient.fetchTrace.mockReturnValue(
      new Promise(resolve => {
        resolveFetch = resolve;
      })
    );
    renderComponent({ traceID: 'abc123' });

    const item = screen.getByTestId('menu-item-trace-json-download');
    fireEvent.click(item);
    await waitFor(() => expect(item).toHaveTextContent('Downloading Trace…'));
    expect(item.querySelector('a')).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(item);
    expect(jaegerClient.fetchTrace).toHaveBeenCalledTimes(1);

    resolveFetch({ resourceSpans: [] });
    await waitFor(() => expect(item).toHaveTextContent('Download Trace (OTLP JSON)'));
    expect(downloadTraces).toHaveBeenCalledTimes(1);
  });

  it('updates dropdown text when view type changes', () => {
    const { rerender } = renderComponent({ viewType: ETraceViewType.TraceTimelineViewer });
    expect(screen.getByTestId('dropdown-button')).toHaveTextContent('Trace Timeline');

    const rerenderWithViewType = (viewType, expectedText) => {
      rerender(
        <BrowserRouter>
          <AltViewOptions {...props} viewType={viewType} />
        </BrowserRouter>
      );
      expect(screen.getByTestId('dropdown-button')).toHaveTextContent(expectedText);
    };

    rerenderWithViewType(ETraceViewType.TraceGraph, 'Trace Graph');
    rerenderWithViewType(ETraceViewType.TraceStatistics, 'Trace Statistics');
    rerenderWithViewType(ETraceViewType.TraceSpansView, 'Trace Spans Table');
    rerenderWithViewType(ETraceViewType.TraceFlamegraph, 'Trace Flamegraph');
    rerenderWithViewType(ETraceViewType.TraceLogs, 'Trace Logs');
  });

  it('excludes current view from dropdown options for all view types', () => {
    const viewTypes = [
      { type: ETraceViewType.TraceTimelineViewer, testId: 'menu-item-TraceTimelineViewer' },
      { type: ETraceViewType.TraceGraph, testId: 'menu-item-TraceGraph' },
      { type: ETraceViewType.TraceStatistics, testId: 'menu-item-TraceStatistics' },
      { type: ETraceViewType.TraceSpansView, testId: 'menu-item-TraceSpansView' },
      { type: ETraceViewType.TraceFlamegraph, testId: 'menu-item-TraceFlamegraph' },
      { type: ETraceViewType.TraceLogs, testId: 'menu-item-TraceLogs' },
      { type: ETraceViewType.GenAITimelineViewer, testId: 'menu-item-GenAITimelineViewer' },
    ];

    viewTypes.forEach(({ type, testId }) => {
      cleanup();
      renderComponent({ viewType: type });
      expect(screen.queryByTestId(testId)).not.toBeInTheDocument();
    });
  });
});
