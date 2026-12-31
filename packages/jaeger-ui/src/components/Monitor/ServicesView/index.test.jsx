// Copyright (c) 2021 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render, screen, cleanup, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import '@testing-library/jest-dom';
import { MonitorATMServicesViewImpl as MonitorATMServicesView } from '.';
import { getLoopbackInterval, getSearchTracesUrl, timeFrameOptions, yAxisTickFormat } from './timeFrameUtils';
import { useServices } from '../../../hooks/useTraceDiscovery';
import { useMetricDimensions } from '../../../hooks/useMetricDimensions';
import { useServiceMetricsQuery, useOperationMetricsQuery } from './useMetricsQuery';
import { ONE_HOUR_MS, TIME_RANGE_OPTIONS } from '../../../utils/time-range-options';
import { getUrlState as getSearchUrlState } from '../../SearchTracePage/url';
import store from '../../../utils/storage';
import {
  serviceMetrics,
  serviceOpsMetrics,
  serviceMetricsWithOneServiceLatency,
  originInitialState,
} from '../metrics.mock';
import * as track from './index.track';

global.ResizeObserver = jest.fn().mockImplementation(function () {
  return { observe: jest.fn(), unobserve: jest.fn(), disconnect: jest.fn() };
});

vi.mock('../../../utils/config/get-config', async () => ({
  default: jest.fn(() => ({
    monitor: {
      docsLink: 'https://www.jaegertracing.io/docs/latest/spm/',
    },
    qualityMetrics: {
      apiEndpoint: '/api/quality-metrics',
    },
  })),
}));

vi.mock('../../../utils/storage', async () => ({
  default: {
    getString: jest.fn(),
    getNumber: jest.fn(),
    getBool: jest.fn(),
    getJSON: jest.fn(),
    set: jest.fn(),
  },
}));

vi.mock('../../../hooks/useTraceDiscovery', async () => ({
  useServices: jest.fn(() => ({ data: ['service1', 'service2'], isLoading: false })),
}));

vi.mock('../../../hooks/useMetricDimensions', async () => ({
  useMetricDimensions: jest.fn(() => ({ data: [], isPending: false })),
}));

vi.mock('./useMetricsQuery', async () => ({
  useServiceMetricsQuery: jest.fn(() => ({
    data: { serviceMetrics, serviceError: originInitialState.serviceError },
    isFetching: false,
    isLoading: false,
  })),
  useOperationMetricsQuery: jest.fn(() => ({
    data: { serviceOpsMetrics, opsError: originInitialState.opsError },
    isFetching: false,
    isLoading: false,
  })),
}));

// Store the default mock implementation for reset in afterEach
const defaultUseServicesImpl = () => ({ data: ['service1', 'service2'], isLoading: false });
const defaultServiceMetricsImpl = () => ({
  data: { serviceMetrics, serviceError: originInitialState.serviceError },
  isFetching: false,
  isLoading: false,
});
const defaultOperationMetricsImpl = () => ({
  data: { serviceOpsMetrics, opsError: originInitialState.opsError },
  isFetching: false,
  isLoading: false,
});

vi.mock('lodash/debounce', async () => mockDefault(fn => fn));

vi.mock('../../common/LoadingIndicator', async () => {
  const { default: ActualLoadingIndicator } = await vi.importActual('../../common/LoadingIndicator');
  return mockDefault(function LoadingIndicator(props) {
    return (
      <div data-testid="loading-indicator">
        <ActualLoadingIndicator {...props} />
      </div>
    );
  });
});

vi.mock('../EmptyState', async () => {
  return mockDefault(function MonitorATMEmptyState() {
    return <div data-testid="empty-state">ATM not configured</div>;
  });
});

vi.mock('./serviceGraph', async () => {
  return mockDefault(function ServiceGraph({ yAxisTickFormat, name, error, width, xDomain }) {
    const testValue = yAxisTickFormat ? yAxisTickFormat(1000) : null;
    return (
      <div
        data-testid={`service-graph-${name?.toLowerCase().replace(/[^a-z0-9]/g, '-')}`}
        data-width={width}
        data-x-domain={JSON.stringify(xDomain)}
      >
        Service Graph: {name}
        {testValue && <span data-testid="tick-format-result">{testValue}</span>}
        {error && <span data-testid="graph-error">Error occurred</span>}
      </div>
    );
  });
});

vi.mock('./operationDetailsTable', async () => {
  return mockDefault(function OperationTableDetails({ loading, error, data }) {
    return (
      <div data-testid="operation-table">
        {loading && <span data-testid="table-loading">Loading operations...</span>}
        {error && <span data-testid="table-error">Error loading operations</span>}
        {data && <span data-testid="table-data">Operations data loaded</span>}
      </div>
    );
  });
});

vi.mock('../../common/SearchableSelect', async () => {
  return mockDefault(function SearchableSelect({
    children,
    value,
    onChange,
    placeholder,
    disabled,
    className,
    'aria-label': ariaLabel,
  }) {
    return (
      <select
        aria-label={ariaLabel}
        data-testid={className}
        value={value}
        onChange={e => {
          if (onChange) {
            const newValue =
              className === 'select-a-timeframe-input' ? parseInt(e.target.value, 10) : e.target.value;
            onChange(newValue);
          }
        }}
        disabled={disabled}
      >
        <option value="">{placeholder}</option>
        {children}
      </select>
    );
  });
});

vi.mock('antd', async () => {
  const actualAntd = await vi.importActual('antd');
  return {
    ...actualAntd,
    Input: {
      ...actualAntd.Input,
      Search: function SearchComponent({ placeholder, className, value, onChange }) {
        return <input data-testid={className} placeholder={placeholder} value={value} onChange={onChange} />;
      },
    },
    Select: {
      Option: function Option({ children, value }) {
        return <option value={value}>{children}</option>;
      },
    },
  };
});

Date.now = jest.fn(() => 1487076708000); // Tue, 14 Feb 2017 12:51:48 GMT'

const renderWithRouter = component => {
  return render(<MemoryRouter>{component}</MemoryRouter>);
};

describe('<MonitorATMServicesView>', () => {
  beforeAll(() => {
    Date.now = jest.fn(() => 1466424490000);
  });

  beforeEach(() => {
    cleanup();
    renderWithRouter(<MonitorATMServicesView />);
  });

  afterEach(() => {
    jest.clearAllMocks();
    useServices.mockReset();
    useServices.mockImplementation(defaultUseServicesImpl);
    useServiceMetricsQuery.mockReset();
    useServiceMetricsQuery.mockImplementation(defaultServiceMetricsImpl);
    useOperationMetricsQuery.mockReset();
    useOperationMetricsQuery.mockImplementation(defaultOperationMetricsImpl);
    cleanup();
  });

  it('does not explode', () => {
    expect(screen.getByText('Service')).toBeInTheDocument();
    expect(screen.getByText('Span Kind')).toBeInTheDocument();
    expect(screen.getByTestId('select-a-service-input')).toBeInTheDocument();
  });

  it('shows a loading indicator when loading services list', () => {
    cleanup();
    useServices.mockReturnValue({ data: [], isLoading: true });
    renderWithRouter(<MonitorATMServicesView />);
    expect(screen.getByTestId('loading-indicator')).toBeInTheDocument();
  });

  it('announces a single loading status when loading services list', () => {
    cleanup();
    useServices.mockReturnValue({ data: [], isLoading: true });
    renderWithRouter(<MonitorATMServicesView />);
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent('Loading services');
  });

  it('do not show a loading indicator once data loaded', () => {
    cleanup();
    useServices.mockReturnValue({ data: ['apple'], isLoading: false });
    renderWithRouter(<MonitorATMServicesView />);
    expect(screen.queryByTestId('loading-indicator')).not.toBeInTheDocument();
    expect(screen.getByText('Service')).toBeInTheDocument();
  });

  it('recalculates graph width when services finish loading (#3539)', async () => {
    cleanup();
    const offsetWidthSpy = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800);

    try {
      useServices.mockReturnValue({ data: [], isLoading: true });
      const { rerender } = renderWithRouter(<MonitorATMServicesView />);
      expect(screen.getByTestId('loading-indicator')).toBeInTheDocument();

      useServices.mockReturnValue({ data: ['apple'], isLoading: false });
      rerender(
        <MemoryRouter>
          <MonitorATMServicesView />
        </MemoryRouter>
      );

      await waitFor(() => {
        const graphs = screen.getAllByTestId(/^service-graph-/);
        expect(graphs.length).toBeGreaterThan(0);
        expect(Number(graphs[0].getAttribute('data-width'))).toBeGreaterThan(300);
      });
    } finally {
      offsetWidthSpy.mockRestore();
    }
  });

  it('uses the service resolution time for the first metrics query', async () => {
    cleanup();
    useServices.mockReturnValue({ data: [], isLoading: true });
    const { rerender } = renderWithRouter(<MonitorATMServicesView />);

    expect(useServiceMetricsQuery).toHaveBeenLastCalledWith(undefined, undefined);

    try {
      Date.now.mockReturnValue(1466424550000);
      useServices.mockReturnValue({ data: ['apple'], isLoading: false });
      rerender(
        <MemoryRouter>
          <MonitorATMServicesView />
        </MemoryRouter>
      );

      await waitFor(() => {
        expect(useServiceMetricsQuery).toHaveBeenLastCalledWith(
          'apple',
          expect.objectContaining({ endTs: 1466424550000 })
        );
      });
    } finally {
      Date.now.mockReturnValue(1466424490000);
    }
  });

  it('refreshes the query timestamp when the resolved service changes', async () => {
    cleanup();
    useServices.mockReturnValue({ data: ['apple'], isLoading: false });
    const { rerender } = renderWithRouter(<MonitorATMServicesView />);

    try {
      Date.now.mockReturnValue(1466424550000);
      useServices.mockReturnValue({ data: ['banana'], isLoading: false });
      rerender(
        <MemoryRouter>
          <MonitorATMServicesView />
        </MemoryRouter>
      );

      await waitFor(() => {
        expect(useServiceMetricsQuery).toHaveBeenLastCalledWith(
          'banana',
          expect.objectContaining({ endTs: 1466424550000 })
        );
      });
    } finally {
      Date.now.mockReturnValue(1466424490000);
    }
  });

  it('renders with one service latency', () => {
    cleanup();
    useServices.mockReturnValue({ data: ['apple'], isLoading: false });
    useServiceMetricsQuery.mockReturnValue({
      data: {
        serviceMetrics: serviceMetricsWithOneServiceLatency,
        serviceError: originInitialState.serviceError,
      },
      isFetching: false,
    });
    renderWithRouter(<MonitorATMServicesView />);
    expect(screen.getByTestId('service-graph-latency--ms-')).toBeInTheDocument();
    expect(screen.getByText(/Operations metrics under/)).toBeInTheDocument();
  });

  it('does not query metrics when no services are available', () => {
    cleanup();
    useServices.mockReturnValue({ data: [], isLoading: false });
    useServiceMetricsQuery.mockReturnValue({ data: undefined, isFetching: false });
    useOperationMetricsQuery.mockReturnValue({ data: undefined, isFetching: false });
    renderWithRouter(<MonitorATMServicesView />);
    expect(useServiceMetricsQuery).toHaveBeenCalledWith(undefined, undefined);
    expect(useOperationMetricsQuery).toHaveBeenCalledWith(undefined, undefined);
  });

  it('advances the query timestamp when consecutive refreshes share the same wall-clock time', async () => {
    cleanup();
    const user = userEvent.setup();
    useServices.mockReturnValue({ data: ['apple'], isLoading: false });
    renderWithRouter(<MonitorATMServicesView />);

    await user.click(screen.getByRole('button', { name: 'Refresh' }));

    await waitFor(() => {
      expect(useServiceMetricsQuery).toHaveBeenLastCalledWith(
        'apple',
        expect.objectContaining({ endTs: 1466424490001 })
      );
    });
  });

  it('ATM snapshot test (DOM)', () => {
    cleanup();
    useServices.mockReturnValue({ data: ['apple', 'orange'], isLoading: false });
    renderWithRouter(<MonitorATMServicesView />);
    expect(screen.getAllByText('Service')[0]).toBeInTheDocument();
    expect(screen.getByText('apple')).toBeInTheDocument();
    expect(screen.getByText('orange')).toBeInTheDocument();
  });

  it('ATM snapshot test with no metrics (DOM)', () => {
    cleanup();
    useServiceMetricsQuery.mockReturnValue({
      data: {
        serviceMetrics: { service_latencies: null, service_call_rate: null, service_error_rate: null },
        serviceError: originInitialState.serviceError,
      },
      isFetching: false,
      isLoading: false,
    });
    renderWithRouter(<MonitorATMServicesView />);
    expect(screen.getAllByText(/No data yet!/)[0]).toBeInTheDocument();
    expect(screen.getByText(/instructions/)).toBeInTheDocument();
  });

  it('does not show no-metrics alert while service metrics are loading', () => {
    cleanup();
    useServiceMetricsQuery.mockReturnValue({
      data: undefined,
      isFetching: true,
      isLoading: true,
    });
    renderWithRouter(<MonitorATMServicesView />);
    expect(screen.queryByText(/No data yet!/)).not.toBeInTheDocument();
  });

  it('does not show no-metrics alert while service metrics are refetching', () => {
    cleanup();
    useServiceMetricsQuery.mockReturnValue({
      data: { serviceMetrics, serviceError: originInitialState.serviceError },
      isFetching: true,
      isLoading: false,
    });
    renderWithRouter(<MonitorATMServicesView />);
    expect(screen.queryByText(/No data yet!/)).not.toBeInTheDocument();
  });

  it('handles null error rate values in metrics', () => {
    cleanup();
    useServices.mockReturnValue({ data: ['apple'], isLoading: false });
    useServiceMetricsQuery.mockReturnValue({
      data: {
        serviceMetrics: {
          service_latencies: serviceMetrics.service_latencies,
          service_error_rate: {
            metricPoints: [
              { x: 1, y: null },
              { x: 2, y: 0.25 },
            ],
            quantile: 0.5,
            serviceName: 'cartservice',
          },
          service_call_rate: serviceMetrics.service_call_rate,
        },
        serviceError: originInitialState.serviceError,
      },
      isFetching: false,
    });
    renderWithRouter(<MonitorATMServicesView />);
    expect(screen.getByTestId('service-graph-error-rate----')).toBeInTheDocument();
    expect(screen.getByText('Service')).toBeInTheDocument();
  });

  it('render one service latency', () => {
    cleanup();
    useServiceMetricsQuery.mockReturnValue({
      data: {
        serviceMetrics: serviceMetricsWithOneServiceLatency,
        serviceError: originInitialState.serviceError,
      },
      isFetching: false,
    });
    renderWithRouter(<MonitorATMServicesView />);
    expect(screen.getByTestId('service-graph-latency--ms-')).toBeInTheDocument();
    expect(screen.getByText('Span Kind')).toBeInTheDocument();
  });

  it('ComponentWillUnmount remove listener', () => {
    const remover = jest.spyOn(global, 'removeEventListener').mockImplementation(() => {});
    const { unmount } = renderWithRouter(<MonitorATMServicesView />);
    unmount();
    expect(remover).toHaveBeenCalled();
  });

  it('resize window test', () => {
    renderWithRouter(<MonitorATMServicesView />);

    global.dispatchEvent(new Event('resize'));
    const spanKindSelectors = screen.getAllByTestId('span-kind-selector');
    expect(spanKindSelectors.length).toBeGreaterThan(0);
    expect(spanKindSelectors[0]).toBeInTheDocument();
  });

  describe('User interactions and tracking', () => {
    let trackSelectServiceSpy;
    let trackSelectSpanKindSpy;
    let trackSelectTimeframeSpy;
    let trackSearchOperationSpy;
    let trackViewAllTracesSpy;

    beforeEach(() => {
      trackSelectServiceSpy = jest.spyOn(track, 'trackSelectService').mockImplementation(() => {});
      trackSelectSpanKindSpy = jest.spyOn(track, 'trackSelectSpanKind').mockImplementation(() => {});
      trackSelectTimeframeSpy = jest.spyOn(track, 'trackSelectTimeframe').mockImplementation(() => {});
      trackSearchOperationSpy = jest.spyOn(track, 'trackSearchOperation').mockImplementation(() => {});
      trackViewAllTracesSpy = jest.spyOn(track, 'trackViewAllTraces').mockImplementation(() => {});
    });

    afterEach(() => {
      trackSelectServiceSpy.mockRestore();
      trackSelectSpanKindSpy.mockRestore();
      trackSelectTimeframeSpy.mockRestore();
      trackSearchOperationSpy.mockRestore();
      trackViewAllTracesSpy.mockRestore();
    });

    it('should handle service change and call tracking', async () => {
      cleanup();
      const user = userEvent.setup();
      useServices.mockReturnValue({ data: ['apple', 'orange'], isLoading: false });

      renderWithRouter(<MonitorATMServicesView />);

      const serviceSelect = screen.getByTestId('select-a-service-input');
      await user.selectOptions(serviceSelect, 'orange');

      await waitFor(() => {
        expect(trackSelectServiceSpy).toHaveBeenCalledWith('orange');
      });
    });

    it('should handle span kind change and call tracking', async () => {
      cleanup();
      const user = userEvent.setup();
      useServices.mockReturnValue({ data: ['apple'], isLoading: false });

      renderWithRouter(<MonitorATMServicesView />);

      const spanKindSelect = screen.getByTestId('span-kind-selector');
      await user.selectOptions(spanKindSelect, 'client');

      await waitFor(() => {
        expect(trackSelectSpanKindSpy).toHaveBeenCalledWith('Client');
      });
    });

    it('should handle timeframe change and call tracking', async () => {
      cleanup();
      const user = userEvent.setup();
      useServices.mockReturnValue({ data: ['apple'], isLoading: false });

      renderWithRouter(<MonitorATMServicesView />);

      const timeframeSelect = screen.getByTestId('select-a-timeframe-input');
      await user.selectOptions(timeframeSelect, String(2 * 3600000));

      await waitFor(() => {
        expect(trackSelectTimeframeSpy).toHaveBeenCalledWith('2 hours');
      });
    });

    describe('horizontal axis of the charts', () => {
      const step = 60 * 1000;
      const metric = (...timestamps) => ({ max: 1, metricPoints: timestamps.map(x => ({ x, y: 1 })) });
      // Returns each axis as offsets from the start and the end of the requested range.
      const renderAxes = getMetrics => {
        useServiceMetricsQuery.mockImplementation((_, query) => ({
          data: {
            serviceMetrics: query ? getMetrics(query.endTs) : null,
            serviceError: originInitialState.serviceError,
          },
          isFetching: false,
          isLoading: false,
        }));
        store.getNumber.mockReturnValue(ONE_HOUR_MS);
        cleanup();
        renderWithRouter(<MonitorATMServicesView />);
        const { endTs, lookback } = useServiceMetricsQuery.mock.lastCall[1];
        return screen.getAllByTestId(/^service-graph-/).map(graph => {
          const [start, end] = JSON.parse(graph.dataset.xDomain);
          return [start - (endTs - lookback), end - endTs];
        });
      };

      it.each([
        ['before the end of the range', -1, 0],
        ['on the end of the range', 0, 0],
        ['one step after the end of the range', step, step],
      ])('has the right end when the last data point is %s', (_, last, axisEnd) => {
        const axes = renderAxes(endTs => ({
          service_latencies: [metric(endTs - 2 * step, endTs + last)],
          service_call_rate: metric(endTs - 2 * step, endTs + last),
          service_error_rate: metric(endTs - 2 * step, endTs + last),
        }));

        expect(axes).toEqual([
          [0, axisEnd],
          [0, axisEnd],
          [0, axisEnd],
        ]);
      });

      it.each(['service_latencies', 'service_call_rate', 'service_error_rate'])(
        'ends at the last data point when only %s has a late one',
        lateMetric => {
          const axes = renderAxes(endTs => {
            const last = name => metric(endTs + (name === lateMetric ? step : 0));
            return {
              service_latencies: [last('other'), last('service_latencies')],
              service_call_rate: last('service_call_rate'),
              service_error_rate: last('service_error_rate'),
            };
          });

          expect(axes).toEqual([
            [0, step],
            [0, step],
            [0, step],
          ]);
        }
      );

      it('ignores a last data point with an invalid timestamp', () => {
        const axes = renderAxes(endTs => ({
          service_latencies: [metric(endTs, NaN)],
          service_call_rate: metric(endTs + step),
          service_error_rate: metric(endTs),
        }));

        expect(axes).toEqual([
          [0, step],
          [0, step],
          [0, step],
        ]);
      });

      it('is the same for a chart whose metric has no data', () => {
        const axes = renderAxes(endTs => ({
          service_latencies: null,
          service_call_rate: metric(endTs + step),
          service_error_rate: metric(),
        }));

        expect(axes).toEqual([
          [0, step],
          [0, step],
          [0, step],
        ]);
      });
    });

    it('should test yAxisTickFormat function through ServiceGraph', () => {
      cleanup();
      useServices.mockReturnValue({ data: ['apple'], isLoading: false });

      renderWithRouter(<MonitorATMServicesView />);

      const tickFormatResult = screen.getAllByTestId('tick-format-result')[0];
      expect(tickFormatResult).toBeInTheDocument();
      expect(tickFormatResult).toHaveTextContent('1');
    });

    it('search test', async () => {
      cleanup();
      const user = userEvent.setup();
      useServices.mockReturnValue({ data: ['apple'], isLoading: false });

      renderWithRouter(<MonitorATMServicesView />);

      const searchInput = screen.getByTestId('select-operation-input');

      await user.type(searchInput, 'place');
      expect(searchInput.value).toBe('place');
      expect(trackSearchOperationSpy).toHaveBeenCalledWith('place');

      await user.clear(searchInput);
      await user.type(searchInput, 'qqq');
      expect(searchInput.value).toBe('qqq');
      expect(trackSearchOperationSpy).toHaveBeenCalledWith('qqq');

      await user.clear(searchInput);
      expect(searchInput.value).toBe('');
    });

    it('Error in serviceLatencies', () => {
      cleanup();
      const someError = new Error('some API error');
      useServices.mockReturnValue({ data: ['apple', 'orange'], isLoading: false });

      useServiceMetricsQuery.mockReturnValue({
        data: {
          serviceMetrics,
          serviceError: {
            ...originInitialState.serviceError,
            service_latencies_50: someError,
          },
        },
        isFetching: false,
      });
      renderWithRouter(<MonitorATMServicesView />);
      expect(screen.getByText('Service')).toBeInTheDocument();

      cleanup();
      useServiceMetricsQuery.mockReturnValue({
        data: {
          serviceMetrics,
          serviceError: {
            service_latencies_50: someError,
            service_latencies_75: someError,
            service_latencies_95: someError,
            service_call_rate: null,
            service_error_rate: null,
          },
        },
        isFetching: false,
      });
      renderWithRouter(<MonitorATMServicesView />);
      expect(screen.getByTestId('graph-error')).toBeInTheDocument();
    });

    it('Should track view all traces', async () => {
      cleanup();
      const user = userEvent.setup();
      useServices.mockReturnValue({ data: ['apple', 'orange'], isLoading: false });

      renderWithRouter(<MonitorATMServicesView />);

      const viewAllTracesLink = screen.getByText('View all traces');
      await user.click(viewAllTracesLink);
      expect(trackViewAllTracesSpy).toHaveBeenCalled();
    });
  });
});

describe('<MonitorATMServicesView> URL query params', () => {
  beforeEach(() => {
    cleanup();
    jest.clearAllMocks();
    store.getString.mockReturnValue(undefined);
    store.getNumber.mockReturnValue(undefined);
    useServices.mockReturnValue({ data: ['service1', 'service2'], isLoading: false });
    useServiceMetricsQuery.mockImplementation(defaultServiceMetricsImpl);
    useOperationMetricsQuery.mockImplementation(defaultOperationMetricsImpl);
  });

  afterEach(() => {
    jest.clearAllMocks();
    useServices.mockReset();
    useServices.mockImplementation(defaultUseServicesImpl);
    useServiceMetricsQuery.mockReset();
    useServiceMetricsQuery.mockImplementation(defaultServiceMetricsImpl);
    useOperationMetricsQuery.mockReset();
    useOperationMetricsQuery.mockImplementation(defaultOperationMetricsImpl);
    cleanup();
  });

  it('seeds filters from URL query params', () => {
    renderWithRouter(<MonitorATMServicesView search="?service=service2&spanKind=client&timeframe=3600000" />);

    expect(screen.getByTestId('select-a-service-input').value).toBe('service2');
    expect(screen.getByTestId('span-kind-selector').value).toBe('client');
    expect(screen.getByTestId('select-a-timeframe-input').value).toBe('3600000');
  });

  it('does not persist URL-sourced filters to localStorage', () => {
    renderWithRouter(<MonitorATMServicesView search="?service=service2&spanKind=client&timeframe=3600000" />);

    expect(store.set).not.toHaveBeenCalledWith('lastAtmSearchService', expect.anything());
    expect(store.set).not.toHaveBeenCalledWith('lastAtmSearchSpanKind', expect.anything());
    expect(store.set).not.toHaveBeenCalledWith('lastAtmSearchTimeframe', expect.anything());
  });

  it('falls back to defaults and persists them when no URL params are present', () => {
    renderWithRouter(<MonitorATMServicesView search="" />);

    expect(store.set).toHaveBeenCalledWith('lastAtmSearchService', 'service1');
    expect(store.set).toHaveBeenCalledWith('lastAtmSearchSpanKind', 'server');
  });

  it('ignores invalid URL params and falls back to defaults', () => {
    renderWithRouter(<MonitorATMServicesView search="?spanKind=bogus&timeframe=notanumber" />);

    expect(screen.getByTestId('span-kind-selector').value).toBe('server');
    expect(store.set).toHaveBeenCalledWith('lastAtmSearchSpanKind', 'server');
  });

  it('persists a URL-seeded filter once the user changes it', async () => {
    const trackSpy = jest.spyOn(track, 'trackSelectSpanKind').mockImplementation(() => {});
    const user = userEvent.setup();

    renderWithRouter(<MonitorATMServicesView search="?spanKind=client" />);

    expect(store.set).not.toHaveBeenCalledWith('lastAtmSearchSpanKind', expect.anything());

    await user.selectOptions(screen.getByTestId('span-kind-selector'), 'server');

    await waitFor(() => {
      expect(store.set).toHaveBeenCalledWith('lastAtmSearchSpanKind', 'server');
    });

    trackSpy.mockRestore();
  });

  it('falls back to a loaded service when the URL service is not recognized', () => {
    renderWithRouter(<MonitorATMServicesView search="?service=evil%26foo=bar" />);

    expect(useServiceMetricsQuery).toHaveBeenCalledWith('service1', expect.anything());
    expect(useOperationMetricsQuery).toHaveBeenCalledWith('service1', expect.anything());
    expect(store.set).not.toHaveBeenCalledWith('lastAtmSearchService', expect.anything());
  });

  it('falls back to stored service when URL service is invalid', () => {
    store.getString.mockImplementation(key => {
      if (key === 'lastAtmSearchService') return 'service2';
      return undefined;
    });

    renderWithRouter(<MonitorATMServicesView search="?service=missing" />);

    expect(screen.getByTestId('select-a-service-input').value).toBe('service2');
    expect(useServiceMetricsQuery).toHaveBeenCalledWith('service2', expect.anything());
    expect(store.set).not.toHaveBeenCalledWith('lastAtmSearchService', expect.anything());
  });

  it('updates filters and the query timestamp when search changes without remounting', async () => {
    const { rerender } = renderWithRouter(<MonitorATMServicesView search="?service=service1" />);

    expect(screen.getByTestId('select-a-service-input').value).toBe('service1');

    try {
      Date.now.mockReturnValue(1466424550000);
      rerender(
        <MemoryRouter>
          <MonitorATMServicesView search="?service=service2&spanKind=client" />
        </MemoryRouter>
      );

      expect(screen.getByTestId('select-a-service-input').value).toBe('service2');
      expect(screen.getByTestId('span-kind-selector').value).toBe('client');
      await waitFor(() => {
        expect(useServiceMetricsQuery).toHaveBeenLastCalledWith(
          'service2',
          expect.objectContaining({ endTs: 1466424550000 })
        );
      });
    } finally {
      Date.now.mockReturnValue(1466424490000);
    }
  });

  it('does not surface an unrecognized URL service in the View all traces link', () => {
    renderWithRouter(<MonitorATMServicesView search="?service=evil%26foo=bar" />);

    const href = screen.getByText('View all traces').getAttribute('href');
    expect(href).toContain('service=service1');
    expect(href).not.toContain('evil');
  });

  it.each(['orders&v2', 'a+b', 'svc#1'])(
    'links View all traces to a search for %s in a new tab',
    serviceName => {
      useServices.mockReturnValue({ data: ['service1', serviceName], isLoading: false });
      renderWithRouter(
        <MonitorATMServicesView search={`?service=${encodeURIComponent(serviceName)}&timeframe=300000`} />
      );

      const link = screen.getByText('View all traces');
      const { service, lookback, start, end } = getSearchUrlState(
        new URL(link.getAttribute('href'), 'http://localhost').search
      );
      expect(service).toBe(serviceName);
      expect(lookback).toBe('5m');
      expect(Number(end) - Number(start)).toBe(300000 * 1000);
      expect(link).toHaveAttribute('target', '_blank');
    }
  );

  it('does not link View all traces when no service is available', () => {
    useServices.mockReturnValue({ data: [], isLoading: false });
    renderWithRouter(<MonitorATMServicesView />);

    expect(screen.getByText(/Aggregation of all/)).toBeInTheDocument();
    expect(screen.queryByText('View all traces')).not.toBeInTheDocument();
  });
});

describe('<MonitorATMServicesView> URL write-back', () => {
  const mockNavigate = jest.fn();

  beforeEach(() => {
    cleanup();
    jest.clearAllMocks();
    store.getString.mockReturnValue(undefined);
    store.getNumber.mockReturnValue(undefined);
    useServices.mockReturnValue({ data: ['service1', 'service2'], isLoading: false });
    useServiceMetricsQuery.mockImplementation(defaultServiceMetricsImpl);
    useOperationMetricsQuery.mockImplementation(defaultOperationMetricsImpl);
  });

  afterEach(() => {
    jest.clearAllMocks();
    useServices.mockReset();
    useServices.mockImplementation(defaultUseServicesImpl);
    useServiceMetricsQuery.mockReset();
    useServiceMetricsQuery.mockImplementation(defaultServiceMetricsImpl);
    useOperationMetricsQuery.mockReset();
    useOperationMetricsQuery.mockImplementation(defaultOperationMetricsImpl);
    cleanup();
  });

  it('updates the URL when the user changes the service filter', async () => {
    const user = userEvent.setup();
    renderWithRouter(<MonitorATMServicesView navigate={mockNavigate} search="" />);

    await user.selectOptions(screen.getByTestId('select-a-service-input'), 'service2');

    expect(mockNavigate).toHaveBeenCalledWith(expect.stringContaining('service=service2'), { replace: true });
  });

  it('updates the URL when the user changes the span kind filter', async () => {
    const user = userEvent.setup();
    renderWithRouter(<MonitorATMServicesView navigate={mockNavigate} search="?service=service1" />);

    await user.selectOptions(screen.getByTestId('span-kind-selector'), 'client');

    expect(mockNavigate).toHaveBeenCalledWith(
      expect.stringMatching(/service=service1.*spanKind=client|spanKind=client.*service=service1/),
      { replace: true }
    );
  });

  it('preserves unrelated query params when updating the URL', async () => {
    const user = userEvent.setup();
    renderWithRouter(<MonitorATMServicesView navigate={mockNavigate} search="?uiEmbed=v0" />);

    await user.selectOptions(screen.getByTestId('select-a-service-input'), 'service2');

    expect(mockNavigate).toHaveBeenCalledWith(expect.stringContaining('uiEmbed=v0'), { replace: true });
    expect(mockNavigate).toHaveBeenCalledWith(expect.stringContaining('service=service2'), {
      replace: true,
    });
  });

  it('persists a URL-seeded filter after write-back updates search', async () => {
    const user = userEvent.setup();
    let rerenderView = () => {};

    const navigate = jest.fn(url => {
      const nextSearch = url.includes('?') ? url.slice(url.indexOf('?')) : '';
      rerenderView(
        <MemoryRouter>
          <MonitorATMServicesView navigate={navigate} search={nextSearch} />
        </MemoryRouter>
      );
    });

    const { rerender } = renderWithRouter(
      <MonitorATMServicesView navigate={navigate} search="?spanKind=client" />
    );
    rerenderView = rerender;

    expect(store.set).not.toHaveBeenCalledWith('lastAtmSearchSpanKind', expect.anything());

    await user.selectOptions(screen.getByTestId('span-kind-selector'), 'server');

    await waitFor(() => {
      expect(navigate).toHaveBeenCalled();
      expect(store.set).toHaveBeenCalledWith('lastAtmSearchSpanKind', 'server');
    });
  });
});

describe('<MonitorATMServicesView> on page load', () => {
  beforeEach(() => {
    cleanup();
    useServices.mockReturnValue({ data: ['apple'], isLoading: false });
    useServiceMetricsQuery.mockImplementation(defaultServiceMetricsImpl);
    useOperationMetricsQuery.mockImplementation(defaultOperationMetricsImpl);
    renderWithRouter(<MonitorATMServicesView />);
  });

  afterEach(() => {
    cleanup();
    jest.clearAllMocks();
  });

  it('calls metric hooks with the active service on mount', () => {
    expect(useServiceMetricsQuery).toHaveBeenCalledWith(
      'apple',
      expect.objectContaining({ endTs: 1466424490000 })
    );
    expect(useOperationMetricsQuery).toHaveBeenCalledWith(
      'apple',
      expect.objectContaining({ endTs: 1466424490000 })
    );
  });
});

describe('<MonitorATMServicesView> dimension filters', () => {
  const dimensions = [
    { name: 'deployment.environment', displayName: 'Environment', values: ['prod', 'staging'] },
    { name: 'k8s.cluster', values: ['east', 'west'] },
    { name: 'free.text' },
  ];
  const emptyMetrics = () => ({
    data: {
      serviceMetrics: { service_latencies: null, service_call_rate: null, service_error_rate: null },
      serviceError: originInitialState.serviceError,
    },
    isFetching: false,
    isLoading: false,
  });
  const NO_MATCH = 'No metrics match the selected filters.';

  const advertise = (data, isPending = false) => useMetricDimensions.mockReturnValue({ data, isPending });
  const saveFilters = filters => store.getJSON.mockReturnValue(filters);
  const dropdown = (name = 'Environment') => screen.getByRole('combobox', { name });
  const choose = async (value, name) => {
    const select = dropdown(name);
    await userEvent.selectOptions(select, within(select).getByRole('option', { name: value }));
  };
  const lastQuery = () => useServiceMetricsQuery.mock.lastCall[1];
  const queries = () => useServiceMetricsQuery.mock.calls.map(([, query]) => query).filter(Boolean);
  const savedFilters = () =>
    store.set.mock.calls.filter(([key]) => key === 'lastAtmSearchFilters').map(([, value]) => value);

  // Renders the view with a router stand-in that feeds each navigation back in as the new search.
  const renderView = (initialSearch = '') => {
    let rerender;
    const view = search => (
      <MemoryRouter>
        <MonitorATMServicesView navigate={navigate} search={search} />
      </MemoryRouter>
    );
    const navigate = jest.fn(url => rerender(view(url.slice(url.indexOf('?')))));
    ({ rerender } = render(view(initialSearch)));
    const urlFilters = () => new URLSearchParams(navigate.mock.lastCall[0].split('?')[1]).getAll('filter');
    return { navigate, urlFilters, setSearch: search => rerender(view(search)) };
  };

  beforeEach(() => {
    cleanup();
    jest.clearAllMocks();
    useServices.mockImplementation(defaultUseServicesImpl);
    useServiceMetricsQuery.mockImplementation(defaultServiceMetricsImpl);
    useOperationMetricsQuery.mockImplementation(defaultOperationMetricsImpl);
    advertise(dimensions);
  });

  afterEach(() => {
    cleanup();
    store.getJSON.mockReset();
    store.set.mockReset();
    useMetricDimensions.mockReturnValue({ data: [], isPending: false });
    useServiceMetricsQuery.mockImplementation(defaultServiceMetricsImpl);
    useOperationMetricsQuery.mockImplementation(defaultOperationMetricsImpl);
  });

  it('shows a dropdown per dimension with values, labelled by display name or name', () => {
    renderView();

    expect(screen.getByRole('heading', { name: 'Environment' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'k8s.cluster' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'free.text' })).not.toBeInTheDocument();
    expect(screen.getAllByTestId('dimension-selector')).toHaveLength(2);
    expect(within(dropdown()).getAllByRole('option', { name: /./ })[0]).toHaveTextContent('All');
    expect(lastQuery()).not.toHaveProperty('filter');
  });

  it.each([
    ['an empty list', { data: [], isPending: false }],
    ['a discovery error', { data: undefined, isPending: false, isError: true }],
  ])('shows no dropdown and queries unfiltered data on %s', (_case, discovery) => {
    saveFilters({ 'deployment.environment': 'prod' });
    useMetricDimensions.mockReturnValue(discovery);
    renderView('?filter=deployment.environment:prod');

    expect(screen.queryByTestId('dimension-selector')).not.toBeInTheDocument();
    expect(screen.getByText('Span Kind')).toBeInTheDocument();
    expect(lastQuery()).toBeDefined();
    expect(lastQuery()).not.toHaveProperty('filter');
  });

  it('sends the selections with all metrics queries, adds them to the URL and saves them', async () => {
    const trackSpy = jest.spyOn(track, 'trackSelectDimension');
    const { urlFilters } = renderView();
    const previousEndTime = lastQuery().endTs;

    await choose('prod');
    await choose('west', 'k8s.cluster');

    const expected = ['deployment.environment:prod', 'k8s.cluster:west'];
    expect(lastQuery().filter).toEqual(expected);
    expect(lastQuery().endTs).toBeGreaterThan(previousEndTime);
    expect(useOperationMetricsQuery.mock.lastCall[1]).toBe(lastQuery());
    expect(urlFilters()).toEqual(expected);
    expect(savedFilters().at(-1)).toEqual({ 'deployment.environment': 'prod', 'k8s.cluster': 'west' });
    expect(dropdown()).toHaveValue('prod');
    expect(trackSpy).toHaveBeenCalledWith('k8s.cluster', 'west');
  });

  it('removes the filter on "All" and does not bring back the saved one', async () => {
    saveFilters({ 'deployment.environment': 'prod' });
    store.set.mockImplementation((key, value) => {
      if (key === 'lastAtmSearchFilters') saveFilters(value);
    });
    const { urlFilters } = renderView();
    expect(lastQuery().filter).toEqual(['deployment.environment:prod']);

    await choose('All');

    expect(urlFilters()).toEqual([]);
    expect(lastQuery()).not.toHaveProperty('filter');
    expect(dropdown()).toHaveValue('');
  });

  it('keeps "All" when saving the filters fails and the saved ones stay readable', async () => {
    saveFilters({ 'deployment.environment': 'prod' });
    // store.set is a no-op, as when localStorage rejects the write: getJSON keeps the old value.
    const { urlFilters } = renderView();
    expect(lastQuery().filter).toEqual(['deployment.environment:prod']);

    await choose('All');

    expect(urlFilters()).toEqual([]);
    expect(lastQuery()).not.toHaveProperty('filter');
    expect(dropdown()).toHaveValue('');
  });

  it('restores the saved filters on external navigation after a no-op navigation', async () => {
    saveFilters({ 'deployment.environment': 'prod' });
    const { setSearch } = renderView('?service=service1&spanKind=server&timeframe=3600000');
    expect(lastQuery().filter).toEqual(['deployment.environment:prod']);

    // The save fails and the URL has no filter, so choosing "All" navigates to the same search.
    await choose('All');
    expect(lastQuery()).not.toHaveProperty('filter');

    setSearch('');

    expect(lastQuery().filter).toEqual(['deployment.environment:prod']);
  });

  it('keeps the selections on Refresh', async () => {
    renderView('?filter=deployment.environment:prod');
    const previousEndTime = lastQuery().endTs;

    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));

    expect(lastQuery().filter).toEqual(['deployment.environment:prod']);
    expect(lastQuery().endTs).toBeGreaterThan(previousEndTime);
  });

  it('prefers URL filters over saved ones, without merging or saving them', async () => {
    saveFilters({ 'deployment.environment': 'prod', 'k8s.cluster': 'west' });
    const { urlFilters } = renderView('?filter=deployment.environment:staging');

    await userEvent.selectOptions(screen.getByTestId('span-kind-selector'), 'client');

    expect(lastQuery().filter).toEqual(['deployment.environment:staging']);
    expect(urlFilters()).toEqual(['deployment.environment:staging']);
    expect(savedFilters()).toEqual([]);
  });

  it('restores saved filters and adds them to the URL when another control changes', async () => {
    saveFilters({ 'k8s.cluster': 'west' });
    const { urlFilters } = renderView();
    expect(lastQuery().filter).toEqual(['k8s.cluster:west']);
    expect(dropdown('k8s.cluster')).toHaveValue('west');

    await userEvent.selectOptions(screen.getByTestId('select-a-service-input'), 'service2');
    expect(urlFilters()).toEqual(['k8s.cluster:west']);

    await userEvent.selectOptions(screen.getByTestId('select-a-timeframe-input'), String(2 * ONE_HOUR_MS));
    expect(urlFilters()).toEqual(['k8s.cluster:west']);
  });

  it('follows an external URL change', () => {
    const { setSearch } = renderView('?filter=deployment.environment:prod');

    setSearch('?filter=deployment.environment:staging');

    expect(lastQuery().filter).toEqual(['deployment.environment:staging']);
    expect(dropdown()).toHaveValue('staging');
  });

  it('does not remove an unparsable URL filter when another control changes', async () => {
    saveFilters({ 'k8s.cluster': 'west' });
    const { urlFilters } = renderView('?filter=junk');

    await userEvent.selectOptions(screen.getByTestId('span-kind-selector'), 'client');

    expect(urlFilters()).toEqual(['junk']);
    expect(lastQuery()).not.toHaveProperty('filter');
  });

  it.each([
    ['a removed value', '?filter=deployment.environment:qa'],
    ['a removed dimension', '?filter=removed.dimension:x'],
    ['a free-text dimension', '?filter=free.text:x'],
  ])('shows "All" and sends no filter for %s', (_case, search) => {
    renderView(search);

    expect(dropdown()).toHaveValue('');
    expect(lastQuery()).not.toHaveProperty('filter');
  });

  it('drops stale entries once the user changes a selection', async () => {
    const { urlFilters } = renderView('?filter=removed.dimension:x');

    await choose('prod');

    expect(urlFilters()).toEqual(['deployment.environment:prod']);
    expect(savedFilters().at(-1)).toEqual({ 'deployment.environment': 'prod' });
  });

  it.each([['prod'], [['prod']], [{ 'deployment.environment': 1 }], [null]])(
    'ignores the malformed saved value %j',
    stored => {
      saveFilters(stored);
      advertise([], true);
      renderView();

      expect(lastQuery()).toBeDefined();
      expect(lastQuery()).not.toHaveProperty('filter');
    }
  );

  it.each([
    ['the URL', '?filter=deployment.environment:prod', undefined],
    ['localStorage', '', { 'deployment.environment': 'prod' }],
  ])(
    'waits for discovery before the first metrics request when %s holds a filter',
    (_source, search, stored) => {
      saveFilters(stored);
      advertise(undefined, true);
      useServiceMetricsQuery.mockImplementation(emptyMetrics);
      const { setSearch } = renderView(search);

      expect(queries()).toEqual([]);
      expect(screen.getByTestId('select-a-service-input')).toBeDisabled();
      expect(screen.getByTestId('table-loading')).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      advertise(dimensions);
      setSearch(search);

      expect(queries().length).toBeGreaterThan(0);
      queries().forEach(query => expect(query.filter).toEqual(['deployment.environment:prod']));
    }
  );

  it('does not wait for discovery when no filter is held', () => {
    advertise(undefined, true);
    renderView();

    expect(lastQuery()).toBeDefined();
  });

  it('says no metrics match when a filtered result is empty', () => {
    useServiceMetricsQuery.mockImplementation(emptyMetrics);
    renderView('?filter=deployment.environment:prod');

    expect(screen.getByRole('alert')).toHaveTextContent(NO_MATCH);
    expect(screen.queryByText(/No data yet/)).not.toBeInTheDocument();
  });

  it('keeps the setup instructions when an unfiltered result is empty', () => {
    useServiceMetricsQuery.mockImplementation(emptyMetrics);
    renderView('?filter=deployment.environment:qa');

    expect(screen.getByRole('alert')).toHaveTextContent('No data yet!');
    expect(screen.queryByText(NO_MATCH)).not.toBeInTheDocument();
  });
});

describe('getLoopbackInterval()', () => {
  it('undefined value', () => {
    expect(getLoopbackInterval()).toBe('');
  });

  it('timeframe NOT exists', () => {
    expect(getLoopbackInterval(111)).toBe('');
  });

  it('timeframe exists', () => {
    expect(getLoopbackInterval(48 * 3600000)).toBe('2 days');
  });
});

describe('timeFrameOptions', () => {
  it('includes shared search time ranges through 2 days', () => {
    const maxMonitorTimeframe = 48 * ONE_HOUR_MS;
    const expectedValues = TIME_RANGE_OPTIONS.filter(({ valueMs }) => valueMs <= maxMonitorTimeframe).map(
      ({ valueMs }) => valueMs
    );

    expect(timeFrameOptions.map(({ value }) => value)).toEqual(expectedValues);
  });
});

describe('getSearchTracesUrl', () => {
  const parse = url => getSearchUrlState(new URL(url, 'http://localhost').search);

  it.each(timeFrameOptions)('uses a valid lookback for $label', ({ value }) => {
    const { lookback } = parse(getSearchTracesUrl('service1', 1000000, value));
    expect(lookback).toBe(TIME_RANGE_OPTIONS.find(({ valueMs }) => valueMs === value).lookback);
  });

  it('keeps every param when the operation name is very long', () => {
    const operation = 'a'.repeat(8000);
    const {
      service,
      operation: op,
      start,
      end,
    } = parse(getSearchTracesUrl('orders&v2', 1000000, ONE_HOUR_MS, operation));
    expect(service).toBe('orders&v2');
    expect(op).toBe(operation);
    expect(start).toBe(`${1000000 - ONE_HOUR_MS}000`);
    expect(end).toBe('1000000000');
  });
});

describe('yAxisTickFormat', () => {
  it('value is 2 second', () => {
    const timeInMs = 1000;
    const displayTimeUnit = 'seconds';
    expect(yAxisTickFormat(timeInMs, displayTimeUnit)).toBe(1);
  });
});
