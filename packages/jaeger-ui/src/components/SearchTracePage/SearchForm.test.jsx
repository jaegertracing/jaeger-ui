// Copyright (c) 2026 The Jaeger Authors.
// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

const { mockUseIsSearchFetching, mockUseConfig } = vi.hoisted(() => ({
  mockUseIsSearchFetching: jest.fn().mockReturnValue(false),
  mockUseConfig: jest.fn(),
}));

vi.mock('../common/SearchableSelect', () => {
  const MockSearchableSelect = ({
    onChange,
    'data-testid': testId,
    disabled,
    value,
    children,
    allowCustomValue,
  }) => {
    if (onChange && testId) {
      MockSearchableSelect.onChangeFns[testId] = onChange;
    }
    if (testId) {
      MockSearchableSelect.disabled[testId] = disabled;
      MockSearchableSelect.children[testId] = children;
      MockSearchableSelect.values[testId] = value;
      MockSearchableSelect.allowCustomValue[testId] = allowCustomValue;
    }
    return <div data-testid={`mock-select-${testId}`} data-disabled={disabled} data-value={value} />;
  };
  MockSearchableSelect.onChangeFns = {};
  MockSearchableSelect.disabled = {};
  MockSearchableSelect.children = {};
  MockSearchableSelect.values = {};
  MockSearchableSelect.allowCustomValue = {};
  return mockDefault(MockSearchableSelect);
});
vi.mock('../../hooks/useConfig', () => ({
  useConfig: mockUseConfig,
}));
vi.mock('../../hooks/useTraceDiscovery', () => ({
  useServices: jest.fn(() => ({
    data: ['svcA', 'svcB'],
    isLoading: false,
    error: null,
  })),
  useSpanNames: jest.fn(() => ({
    data: [
      { name: 'A', spanKind: 'server' },
      { name: 'B', spanKind: 'client' },
    ],
    isLoading: false,
  })),
  useIsSearchFetching: mockUseIsSearchFetching,
}));
vi.mock('./useUploadedTraces', () => ({
  useClearUploadedTraces: jest.fn(() => jest.fn()),
}));
vi.mock('../../utils/config/get-config', () => ({
  default: jest.fn(() => ({ search: {} })),
}));

import React from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { render, fireEvent, waitFor, cleanup, screen } from '@testing-library/react';
import { act } from 'react';
import '@testing-library/jest-dom';
import dayjs from 'dayjs';
import queryString from 'query-string';
import SearchableSelect from '../common/SearchableSelect';

import SearchFormWithLocation, {
  applyAdjustTime,
  convertQueryParamsToFormDates,
  convTagsLogfmt,
  getUnixTimeStampInMSFromForm,
  getSearchFormProps,
  optionsWithinMaxLookback,
  submitForm,
  traceIDsToQuery,
  SearchFormImpl as SearchForm,
  validateDurationFields,
  validateDurationRange,
  validateTimeRange,
} from './SearchForm';
import * as markers from './SearchForm.markers';
import { ALL_SERVICES, ALL_OPERATIONS } from '../../constants/search-form';
import { useServices, useSpanNames } from '../../hooks/useTraceDiscovery';
import { AppQueryClientProvider } from '../../query/app-query-client';
import getConfig from '../../utils/config/get-config';

function makeDateParams(dateOffset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + dateOffset || 0);
  date.setSeconds(0);
  date.setMilliseconds(0);
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const dateStr = [date.getFullYear(), '-', month < 10 ? '0' : '', month, '-', day < 10 ? '0' : '', day].join(
    ''
  );
  return {
    date,
    dateStr,
    dateTimeStr: date.toTimeString().slice(0, 5),
  };
}

const defaultProps = {
  dataCenters: ['dc1'],
  handleSubmit: () => {},
  submitFormHandler: jest.fn().mockReturnValue('/search'),
};

const baseUiConfig = {
  useOpenTelemetryTerms: false,
  search: {
    maxLookback: { label: '2 days', value: '2d' },
    adjustEndTime: '1m',
    maxLimit: 1500,
  },
  backendCapabilities: {},
};

// The default backend advertises no capabilities, which is what an older query service
// or a Cassandra-backed one reports; individual tests override backendCapabilities.
mockUseConfig.mockImplementation(() => baseUiConfig);

describe('conversion utils', () => {
  describe('getUnixTimeStampInMSFromForm()', () => {
    it('converts correctly', () => {
      const { date: startSrc, dateStr: startDate, dateTimeStr: startDateTime } = makeDateParams(-1);
      const { date: endSrc, dateStr: endDate, dateTimeStr: endDateTime } = makeDateParams(0);
      const { start, end } = getUnixTimeStampInMSFromForm({
        startDate,
        startDateTime,
        endDate,
        endDateTime,
      });
      expect(start).toBe(`${startSrc.valueOf()}000`);
      expect(end).toBe(`${endSrc.valueOf()}000`);
    });
  });

  describe('convertQueryParamsToFormDates()', () => {
    it('converts correctly', () => {
      const { queryStartDate, queryStartDateTime, queryEndDate, queryEndDateTime } =
        convertQueryParamsToFormDates({
          start: '946720800000000', // Jan 1, 2000 10:00 AM
          end: '946807200000000', // Jan 2, 2000 10:00 AM
        });

      expect(queryStartDate).toBe('2000-01-01');
      expect(queryStartDateTime).toBe('10:00');
      expect(queryEndDate).toBe('2000-01-02');
      expect(queryEndDateTime).toBe('10:00');
    });
  });

  describe('convTagsLogfmt()', () => {
    it('converts logfmt formatted string to JSON', () => {
      const input = 'http.status_code=404 span.kind=client key="with a long value"';
      const target = JSON.stringify({
        'http.status_code': '404',
        'span.kind': 'client',
        key: 'with a long value',
      });
      expect(convTagsLogfmt(input)).toBe(target);
    });

    // https://github.com/jaegertracing/jaeger/issues/550#issuecomment-352850811
    it('converts all values to strings', () => {
      const input = 'aBoolKey error=true num=9';
      const target = JSON.stringify({
        aBoolKey: 'true',
        error: 'true',
        num: '9',
      });
      expect(convTagsLogfmt(input)).toBe(target);
    });
  });

  describe('traceIDsToQuery()', () => {
    it('splits on ","', () => {
      const strs = ['a', 'b', 'c'];
      expect(traceIDsToQuery(strs.join(','))).toEqual(strs);
    });

    it('returns null if traceIDs is falsy', () => {
      expect(traceIDsToQuery(null)).toBe(null);
      expect(traceIDsToQuery(undefined)).toBe(null);
      expect(traceIDsToQuery('')).toBe(null);
    });
  });
});

describe('lookback utils', () => {
  describe('applyAdjustTime', () => {
    const minuteInMicroseconds = 60 * 1000 * 1000;
    const now = new Date();
    const nowInMicroseconds = now.valueOf() * 1000;

    it('returns original timestamp when adjustTime is undefined', () => {
      expect(applyAdjustTime(nowInMicroseconds, undefined)).toBe(nowInMicroseconds);
    });

    it('returns original timestamp when adjustTime is null', () => {
      expect(applyAdjustTime(nowInMicroseconds, null)).toBe(nowInMicroseconds);
    });

    it('returns original timestamp when adjustTime is empty string', () => {
      expect(applyAdjustTime(nowInMicroseconds, '')).toBe(nowInMicroseconds);
    });

    it('subtracts 1 minute from timestamp for adjustTime="1m"', () => {
      const adjusted = applyAdjustTime(nowInMicroseconds, '1m');
      expect(nowInMicroseconds - adjusted).toBe(minuteInMicroseconds);
    });

    it('subtracts 5 minutes from timestamp for adjustTime="5m"', () => {
      const adjusted = applyAdjustTime(nowInMicroseconds, '5m');
      expect(nowInMicroseconds - adjusted).toBe(5 * minuteInMicroseconds);
    });

    it('subtracts 30 seconds from timestamp for adjustTime="30s"', () => {
      const secondInMicroseconds = 1000 * 1000;
      const adjusted = applyAdjustTime(nowInMicroseconds, '30s');
      expect(nowInMicroseconds - adjusted).toBe(30 * secondInMicroseconds);
    });
  });

  describe('optionsWithinMaxLookback', () => {
    const threeHoursOfExpectedOptions = [
      {
        label: '5 minutes',
        value: '5m',
      },
      {
        label: '15 minutes',
        value: '15m',
      },
      {
        label: '30 minutes',
        value: '30m',
      },
      {
        label: '1 hour',
        value: '1h',
      },
      {
        label: '2 hours',
        value: '2h',
      },
      {
        label: '3 hours',
        value: '3h',
      },
    ];

    it('memoizes correctly', () => {
      const firstCallOptions = optionsWithinMaxLookback(threeHoursOfExpectedOptions[0]);
      const secondCallOptions = optionsWithinMaxLookback(threeHoursOfExpectedOptions[0]);
      const thirdCallOptions = optionsWithinMaxLookback(threeHoursOfExpectedOptions[1]);
      expect(secondCallOptions).toBe(firstCallOptions);
      expect(thirdCallOptions).not.toBe(firstCallOptions);
    });

    it('returns options within config.search.maxLookback', () => {
      const configValue = threeHoursOfExpectedOptions[threeHoursOfExpectedOptions.length - 1];
      const options = optionsWithinMaxLookback(configValue);

      expect(options.length).toBe(threeHoursOfExpectedOptions.length);
      options.forEach((option, i) => {
        expect(option.props.value).toBe(threeHoursOfExpectedOptions[i].value);
        expect(option.props.children).toBe(`Last ${threeHoursOfExpectedOptions[i].label}`);
      });
    });

    it("includes config.search.maxLookback if it's not part of standard options", () => {
      const configValue = {
        label: '4 Hours - configValue',
        value: '4h',
      };
      const expectedOptions = [...threeHoursOfExpectedOptions, configValue];
      const options = optionsWithinMaxLookback(configValue);

      expect(options.length).toBe(expectedOptions.length);
      options.forEach((option, i) => {
        expect(option.props.value).toBe(expectedOptions[i].value);
        expect(option.props.children).toBe(`Last ${expectedOptions[i].label}`);
      });
    });

    it('uses config.search.maxLookback in place of standard option it is not equal to but is equivalent to', () => {
      const configValue = {
        label: '180 minutes is equivalent to 3 hours',
        value: '180m',
      };

      const expectedOptions = [...threeHoursOfExpectedOptions.slice(0, -1), configValue];
      const options = optionsWithinMaxLookback(configValue);

      expect(options.length).toBe(expectedOptions.length);
      options.forEach((option, i) => {
        expect(option.props.value).toBe(expectedOptions[i].value);
        expect(option.props.children).toBe(`Last ${expectedOptions[i].label}`);
      });
    });
  });
});

describe('submitForm()', () => {
  const LOOKBACK_VALUE = 2;
  const LOOKBACK_UNIT = 's';
  let fields;

  function getUrlParams(url) {
    return queryString.parse(url.slice(url.indexOf('?') + 1));
  }

  beforeEach(() => {
    fields = {
      lookback: `${LOOKBACK_VALUE}${LOOKBACK_UNIT}`,
      operation: 'op-a',
      resultsLimit: 20,
      service: 'svc-a',
    };
  });

  it('ignores `fields.operation` when it is the reserved any-operation value', () => {
    fields.operation = ALL_OPERATIONS;
    const url = submitForm(fields);
    const { operation } = getUrlParams(url);
    expect(operation).toBe(undefined);
  });

  it('expects operation to be value defined in beforeEach', () => {
    const url = submitForm(fields);
    const { operation } = getUrlParams(url);
    expect(operation).toBe('op-a');
  });

  it('expects operation to be value assigned before call is made', () => {
    fields.operation = 'test';
    const url = submitForm(fields);
    const { operation } = getUrlParams(url);
    expect(operation).toBe('test');
  });

  describe('`fields.lookback`', () => {
    function getUrlDuration(url) {
      const { start, end } = getUrlParams(url);
      const diffMs = (Number(end) - Number(start)) / 1000;
      return dayjs.duration(diffMs);
    }

    it('subtracts `lookback` from `fields.end`', () => {
      const url = submitForm(fields);
      expect(getUrlDuration(url).asSeconds()).toBe(LOOKBACK_VALUE);
    });

    it('parses `lookback` double digit options', () => {
      const lookbackDoubleDigitValue = 12;
      fields.lookback = `${lookbackDoubleDigitValue}h`;
      const url = submitForm(fields);
      expect(getUrlDuration(url).asHours()).toBe(lookbackDoubleDigitValue);
    });

    it('processes form dates when `lookback` is "custom"', () => {
      const { date: startSrc, dateStr: startDate, dateTimeStr: startDateTime } = makeDateParams(-1);
      const { date: endSrc, dateStr: endDate, dateTimeStr: endDateTime } = makeDateParams(0);
      fields = {
        ...fields,
        startDate,
        startDateTime,
        endDate,
        endDateTime,
        lookback: 'custom',
      };
      const url = submitForm(fields);
      const { start, end } = getUrlParams(url);
      expect(start).toBe(`${startSrc.valueOf()}000`);
      expect(end).toBe(`${endSrc.valueOf()}000`);
    });
  });

  describe('`fields.tags`', () => {
    it('is ignored when `fields.tags` is falsy', () => {
      fields.tags = undefined;
      const url = submitForm(fields);
      const { tags } = getUrlParams(url);
      expect(tags).toBe(undefined);
    });

    it('is parsed when `fields.tags` is truthy', () => {
      const input = 'http.status_code=404 span.kind=client key="with a long value"';
      const target = JSON.stringify({
        'http.status_code': '404',
        'span.kind': 'client',
        key: 'with a long value',
      });
      fields.tags = input;
      const url = submitForm(fields);
      const { tags } = getUrlParams(url);
      expect(tags).toEqual(target);
    });
  });

  describe('`fields.{minDuration,maxDuration}', () => {
    it('retains values as-is when they are truthy', () => {
      fields.minDuration = 'some-min';
      fields.maxDuration = 'some-max';
      const url = submitForm(fields);
      const { minDuration, maxDuration } = getUrlParams(url);
      expect(minDuration).toBe(fields.minDuration);
      expect(maxDuration).toBe(fields.maxDuration);
    });

    it('omits values when they are falsy', () => {
      fields.minDuration = undefined;
      fields.maxDuration = undefined;
      const url = submitForm(fields);
      const { minDuration, maxDuration } = getUrlParams(url);
      expect(minDuration).toBe(undefined);
      expect(maxDuration).toBe(undefined);
    });
  });
});

function wrapForm(ui) {
  return (
    <AppQueryClientProvider>
      <MemoryRouter>{ui}</MemoryRouter>
    </AppQueryClientProvider>
  );
}

function renderForm(ui) {
  return render(wrapForm(ui));
}

describe('<SearchForm>', () => {
  afterEach(cleanup);
  beforeEach(() => {
    jest.clearAllMocks();
    SearchableSelect.onChangeFns = {};
    SearchableSelect.disabled = {};
    SearchableSelect.children = {};
    SearchableSelect.values = {};
    SearchableSelect.allowCustomValue = {};
    mockUseConfig.mockImplementation(() => baseUiConfig);
  });

  it('uses URL defaults and submits through the router without a Redux provider', async () => {
    function CurrentSearch() {
      return <output data-testid="current-search">{useLocation().search}</output>;
    }
    render(
      <MemoryRouter initialEntries={['/search?service=svcA&operation=A&limit=500&lookback=2h']}>
        <SearchFormWithLocation />
        <CurrentSearch />
      </MemoryRouter>
    );
    expect(SearchableSelect.values.service).toBe('svcA');
    expect(SearchableSelect.values.operation).toBe('A');
    fireEvent.change(document.querySelector('input[name="resultsLimit"]'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find Traces' }));
    await waitFor(() => {
      expect(queryString.parse(screen.getByTestId('current-search').textContent)).toMatchObject({
        service: 'svcA',
        operation: 'A',
        limit: '100',
        lookback: '2h',
      });
    });
  });

  it('does not inherit lastSearch operation when URL navigates to a different service without operation', async () => {
    localStorage.setItem('lastSearch', JSON.stringify({ service: 'frontend', operation: 'GET /checkout' }));
    function CurrentSearch() {
      return <output data-testid="current-search">{useLocation().search}</output>;
    }
    try {
      render(
        <MemoryRouter initialEntries={['/search?service=worker-svc&lookback=1h']}>
          <SearchFormWithLocation />
          <CurrentSearch />
        </MemoryRouter>
      );
      expect(SearchableSelect.values.service).toBe('worker-svc');
      expect(SearchableSelect.values.operation).toBe(ALL_OPERATIONS);
      fireEvent.click(screen.getByRole('button', { name: 'Find Traces' }));
      await waitFor(() => {
        const submitted = queryString.parse(screen.getByTestId('current-search').textContent);
        expect(submitted.service).toBe('worker-svc');
        expect(submitted.operation).toBeUndefined();
      });
      expect(JSON.parse(localStorage.getItem('lastSearch'))).toEqual({
        service: 'worker-svc',
        operation: ALL_OPERATIONS,
      });
    } finally {
      localStorage.clear();
    }
  });

  it('enables operations when a service is selected', async () => {
    renderForm(<SearchForm {...defaultProps} initialValues={{ service: 'svcA' }} />);

    await waitFor(() => expect(SearchableSelect.disabled.operation).toBe(false));
  });

  it('keeps operation disabled when no service selected', () => {
    renderForm(<SearchForm {...defaultProps} />);

    expect(SearchableSelect.disabled.operation).toBe(true);
  });

  // Both reserved dropdown entries read the same way, and the operation one follows the
  // Operation/Span Name toggle like its field label does.
  it.each([
    [false, 'All Operations'],
    [true, 'All Span Names'],
  ])('labels the any-operation entry for useOpenTelemetryTerms=%s', (useOpenTelemetryTerms, expected) => {
    mockUseConfig.mockImplementation(() => ({ ...baseUiConfig, useOpenTelemetryTerms }));

    renderForm(<SearchForm key={`op-label-${useOpenTelemetryTerms}`} {...defaultProps} />);

    const labelOf = value =>
      React.Children.toArray(SearchableSelect.children.operation).find(child => child.props.value === value)
        ?.props.children;
    expect(labelOf(ALL_OPERATIONS)).toBe(expected);
  });

  it('says a name outside the list may be typed', async () => {
    const { container } = renderForm(
      <SearchForm key="op-hint" {...defaultProps} initialValues={{ service: 'svcA' }} />
    );

    const operationField = container
      .querySelector('[data-testid="mock-select-operation"]')
      .closest('.ant-form-item');
    fireEvent.mouseEnter(operationField.querySelector('.SearchForm--hintTrigger'));

    expect(await screen.findByText(/type a name that is not in the list/)).toBeInTheDocument();
  });

  describe('All Services option', () => {
    const serviceOptionValues = () =>
      React.Children.toArray(SearchableSelect.children.service).map(child => child.props.value);

    const withAllServicesSupport = () =>
      mockUseConfig.mockImplementation(() => ({
        ...baseUiConfig,
        backendCapabilities: { searchWithoutServiceName: true },
      }));

    it('is offered when the backend advertises searchWithoutServiceName', () => {
      withAllServicesSupport();

      renderForm(<SearchForm key="all-svc-on" {...defaultProps} />);

      expect(serviceOptionValues()).toEqual([ALL_SERVICES, 'svcA', 'svcB']);
    });

    it('is withheld when the backend does not advertise the capability', () => {
      renderForm(<SearchForm key="all-svc-off" {...defaultProps} />);

      expect(serviceOptionValues()).toEqual(['svcA', 'svcB']);
    });

    it('enables submission once selected, and offers no name to pick from', async () => {
      withAllServicesSupport();
      const { container } = renderForm(
        <SearchForm key="all-svc-selected" {...defaultProps} initialValues={{ service: ALL_SERVICES }} />
      );

      const submitButton = container.querySelector(`[data-test="${markers.SUBMIT_BTN}"]`);
      expect(submitButton).not.toBeDisabled();
      // Names are enumerated per service, so there is no list to offer across all of them,
      // but the field stays open for a typed one.
      await waitFor(() => expect(useSpanNames).toHaveBeenCalledWith(null));
      expect(SearchableSelect.disabled.operation).toBe(false);
      expect(SearchableSelect.allowCustomValue.operation).toBe(true);
    });

    it('keeps an operation carried alongside it', () => {
      withAllServicesSupport();

      renderForm(
        <SearchForm
          key="all-svc-with-op"
          {...defaultProps}
          initialValues={{ service: ALL_SERVICES, operation: 'someOperation' }}
        />
      );

      expect(SearchableSelect.values.operation).toBe('someOperation');
    });

    it('falls back to no selection when the backend cannot search without a service', () => {
      const { container } = renderForm(
        <SearchForm key="all-svc-unsupported" {...defaultProps} initialValues={{ service: ALL_SERVICES }} />
      );

      expect(SearchableSelect.values.service).toBeUndefined();
      const submitButton = container.querySelector(`[data-test="${markers.SUBMIT_BTN}"]`);
      expect(submitButton).toBeDisabled();
    });
  });

  it('shows custom date inputs when lookback is set to "custom"', () => {
    const props = {
      ...defaultProps,
      initialValues: {
        lookback: 'custom',
        startDate: '2020-01-01',
        startDateTime: '00:00',
        endDate: '2020-01-02',
        endDateTime: '00:00',
      },
    };

    const { container } = renderForm(<SearchForm key="custom-date" {...props} />);

    const startDateInput = container.querySelector('input[name="startDate"]');
    const endDateInput = container.querySelector('input[name="endDate"]');

    expect(startDateInput).toBeInTheDocument();
    expect(endDateInput).toBeInTheDocument();
  });

  it('disables the submit button when a service is not selected', () => {
    const { container } = renderForm(
      <SearchForm key="disabled-no-svc" {...defaultProps} initialValues={{ service: '-' }} />
    );

    const submitButton = container.querySelector(`[data-test="${markers.SUBMIT_BTN}"]`);
    expect(submitButton).toBeDisabled();
  });

  it('disables the submit button when the form has invalid data', () => {
    const { container } = renderForm(
      <SearchForm
        key="disabled-invalid"
        {...defaultProps}
        invalid={true}
        initialValues={{ service: 'svcA' }}
      />
    );

    const submitButton = container.querySelector(`[data-test="${markers.SUBMIT_BTN}"]`);
    expect(submitButton).toBeDisabled();
  });

  it('disables the submit button when duration is invalid', () => {
    const { container } = renderForm(
      <SearchForm key="duration-val" {...defaultProps} initialValues={{ service: 'svcA' }} />
    );

    const submitButton = container.querySelector(`[data-test="${markers.SUBMIT_BTN}"]`);
    expect(submitButton).not.toBeDisabled();

    const minDurationInput = container.querySelector('input[name="minDuration"]');
    for (const invalidValue of ['1kg', '1,000ms', 'abs1s']) {
      fireEvent.change(minDurationInput, { target: { value: invalidValue } });
      expect(submitButton).toBeDisabled();
    }
  });

  describe('range validation', () => {
    const submitButtonOf = container => container.querySelector(`[data-test="${markers.SUBMIT_BTN}"]`);
    const customRange = {
      service: 'svcA',
      lookback: 'custom',
      startDate: '2026-12-11',
      startDateTime: '18:00',
      endDate: '2026-12-10',
      endDateTime: '09:00',
    };

    it('ties each range error to the inputs it is about, only while it applies', () => {
      const initialValues = {
        service: 'svcA',
        lookback: 'custom',
        startDate: '2024-01-02',
        startDateTime: '10:00',
        endDate: '2024-01-01',
        endDateTime: '10:00',
        minDuration: '2s',
        maxDuration: '1s',
      };
      const { container } = renderForm(
        <SearchForm key="range-aria" {...defaultProps} initialValues={initialValues} />
      );
      const input = name => container.querySelector(`input[name="${name}"]`);
      for (const name of ['endDate', 'endDateTime']) {
        expect(input(name)).toHaveAttribute('aria-invalid', 'true');
        expect(input(name)).toHaveAccessibleDescription('End time must not be before start time');
      }
      expect(input('maxDuration')).toHaveAttribute('aria-invalid', 'true');
      expect(input('maxDuration')).toHaveAccessibleDescription('Min Duration must not exceed Max Duration');

      fireEvent.change(input('endDate'), { target: { value: '2024-01-03' } });
      fireEvent.change(input('maxDuration'), { target: { value: '3s' } });
      for (const name of ['endDate', 'endDateTime', 'maxDuration']) {
        expect(input(name)).not.toHaveAttribute('aria-invalid');
        expect(input(name)).not.toHaveAttribute('aria-describedby');
      }
    });

    it('disables the submit button and explains why when the end time is before the start time', async () => {
      const { container } = renderForm(
        <SearchForm key="range-time" {...defaultProps} initialValues={customRange} />
      );
      expect(screen.getByText('End time must not be before start time')).toBeInTheDocument();
      expect(submitButtonOf(container)).toBeDisabled();

      fireEvent.change(container.querySelector('input[name="endDate"]'), { target: { value: '2026-12-12' } });
      await waitFor(() =>
        expect(screen.queryByText('End time must not be before start time')).not.toBeInTheDocument()
      );
      expect(submitButtonOf(container)).not.toBeDisabled();
    });

    it('ignores the dates when the lookback is not custom', () => {
      const { container } = renderForm(
        <SearchForm
          key="range-time-lookback"
          {...defaultProps}
          initialValues={{ ...customRange, lookback: '1h' }}
        />
      );
      expect(screen.queryByText('End time must not be before start time')).not.toBeInTheDocument();
      expect(submitButtonOf(container)).not.toBeDisabled();
    });

    it('disables the submit button and explains why when min duration exceeds max duration', async () => {
      const { container } = renderForm(
        <SearchForm key="range-duration" {...defaultProps} initialValues={{ service: 'svcA' }} />
      );
      const minInput = container.querySelector('input[name="minDuration"]');
      const maxInput = container.querySelector('input[name="maxDuration"]');

      fireEvent.change(minInput, { target: { value: '5s' } });
      fireEvent.change(maxInput, { target: { value: '100ms' } });
      expect(screen.getByText('Min Duration must not exceed Max Duration')).toBeInTheDocument();
      expect(submitButtonOf(container)).toBeDisabled();

      fireEvent.change(maxInput, { target: { value: '5s' } });
      await waitFor(() =>
        expect(screen.queryByText('Min Duration must not exceed Max Duration')).not.toBeInTheDocument()
      );
      expect(submitButtonOf(container)).not.toBeDisabled();
    });
  });

  it('uses config.search.maxLimit', () => {
    const { container } = renderForm(<SearchForm {...defaultProps} />);
    const limitInput = container.querySelector('input[name="resultsLimit"]');
    expect(limitInput).toHaveAttribute('max', '1500');
  });

  it('updates state when tags input changes', () => {
    const { container } = renderForm(<SearchForm {...defaultProps} />);

    const tagsInput = container.querySelector('input[name="tags"]');
    fireEvent.change(tagsInput, { target: { value: 'new=tag' } });

    expect(tagsInput.value).toBe('new=tag');
  });

  it('prevents default form submission behavior', async () => {
    const { container } = renderForm(<SearchForm {...defaultProps} initialValues={{ service: 'svcA' }} />);
    const form = container.querySelector('form');

    await waitFor(() =>
      expect(container.querySelector(`[data-test="${markers.SUBMIT_BTN}"]`)).not.toBeDisabled()
    );

    fireEvent.submit(form);

    await waitFor(() => expect(defaultProps.submitFormHandler).toHaveBeenCalled());

    expect(defaultProps.submitFormHandler).toHaveBeenCalledWith(
      expect.objectContaining({ service: 'svcA' }),
      '1m',
      expect.any(Boolean)
    );
  });

  describe('error handling', () => {
    afterEach(() => {
      jest.clearAllMocks();
    });

    it('shows loading indicator while services are loading and list is empty', () => {
      useServices.mockReturnValue({
        data: [],
        isLoading: true,
        error: null,
      });

      const { container } = renderForm(<SearchForm {...defaultProps} />);

      expect(container.querySelector('.LoadingIndicator')).toBeInTheDocument();
      expect(container.querySelector('form')).not.toBeInTheDocument();
    });

    it('shows the services error and disables submission when no service is selected', () => {
      useServices.mockReturnValue({
        data: undefined,
        isLoading: false,
        error: new Error('Failed to fetch services'),
      });

      const { container } = renderForm(<SearchForm {...defaultProps} />);

      // Should still render the form
      expect(container.querySelector('form')).toBeInTheDocument();

      // Should display error message for services
      expect(container.textContent).toContain('Error loading services: Failed to fetch services');
      expect(container.querySelector('[data-testid="ErrorMessage--details"]')).not.toBeInTheDocument();
      expect(container.querySelector(`[data-test="${markers.SUBMIT_BTN}"]`)).toBeDisabled();
    });

    it.each([
      {
        field: 'services',
        hook: 'services',
        message: 'Failed to fetch services: 400 Bad Request',
        httpUrl: '/api/v3/services',
      },
      {
        field: 'operations',
        hook: 'spanNames',
        message: 'Failed to fetch span names for service "svcA": 400 Bad Request',
        httpUrl: '/api/v3/operations',
      },
    ])('shows the response body when $field fail to load', async ({ field, hook, message, httpUrl }) => {
      const error = Object.assign(new Error(message), {
        httpStatus: 400,
        httpUrl,
        httpBody: 'invalid service name',
      });
      useServices.mockReturnValue(
        hook === 'services'
          ? { data: undefined, isLoading: false, error }
          : { data: ['svcA'], isLoading: false, error: null }
      );
      useSpanNames.mockReturnValue(
        hook === 'spanNames'
          ? { data: undefined, isLoading: false, error }
          : { data: [], isLoading: false, error: null }
      );

      const { container } = renderForm(<SearchForm {...defaultProps} initialValues={{ service: 'svcA' }} />);

      await waitFor(() => {
        expect(container.textContent).toContain(`Error loading ${field}: ${message}`);
      });
      expect(container.querySelector('[data-testid="ErrorMessage--details"]')).toHaveTextContent(
        'invalid service name'
      );
    });

    it('shows the span names error and keeps the submit button enabled', async () => {
      useServices.mockReturnValue({
        data: ['svcA', 'svcB'],
        isLoading: false,
        error: null,
      });

      useSpanNames.mockReturnValue({
        data: undefined,
        isLoading: false,
        error: new Error('Failed to fetch span names'),
      });

      const { container } = renderForm(<SearchForm {...defaultProps} initialValues={{ service: 'svcA' }} />);

      // Should still render the form
      expect(container.querySelector('form')).toBeInTheDocument();

      // Should display error message for operations
      await waitFor(() => {
        expect(container.textContent).toContain('Error loading operations: Failed to fetch span names');
        expect(container.querySelector(`[data-test="${markers.SUBMIT_BTN}"]`)).not.toBeDisabled();
      });
    });
  });
});

describe('SearchForm onChange handlers', () => {
  afterEach(cleanup);
  beforeEach(() => {
    jest.clearAllMocks();
    SearchableSelect.onChangeFns = {};
    SearchableSelect.disabled = {};
    SearchableSelect.children = {};
    SearchableSelect.values = {};
    SearchableSelect.allowCustomValue = {};
    mockUseConfig.mockImplementation(() => baseUiConfig);
  });

  it('updates form data when onChange handlers are triggered', async () => {
    const props = {
      ...defaultProps,
      initialValues: {
        lookback: 'custom',
        startDate: '2025-08-06',
        startDateTime: '18:19',
        endDate: '2025-08-06',
        endDateTime: '18:19',
        service: 'svcA',
      },
    };

    const { getByTestId, container } = renderForm(<SearchForm key="on-change" {...props} />);

    // Service
    await act(async () => {
      SearchableSelect.onChangeFns.service('testService');
    });
    await waitFor(() =>
      expect(getByTestId('mock-select-service').getAttribute('data-value')).toBe('testService')
    );

    // Operation
    await act(async () => {
      SearchableSelect.onChangeFns.operation('testOperation');
    });
    await waitFor(() =>
      expect(getByTestId('mock-select-operation').getAttribute('data-value')).toBe('testOperation')
    );

    // Date/Time inputs (should be visible initially because lookback is 'custom')
    await waitFor(() => expect(container.querySelector('input[name="startDate"]')).not.toBeNull());
    const startDateInput = container.querySelector('input[name="startDate"]');
    await act(async () => {
      fireEvent.change(startDateInput, { target: { value: '2025-08-07' } });
    });
    await waitFor(() => expect(startDateInput.value).toBe('2025-08-07'));

    const startDateTimeInput = container.querySelector('input[name="startDateTime"]');
    await act(async () => {
      fireEvent.change(startDateTimeInput, { target: { value: '10:00' } });
    });
    await waitFor(() => expect(startDateTimeInput.value).toBe('10:00'));

    const endDateInput = container.querySelector('input[name="endDate"]');
    await act(async () => {
      fireEvent.change(endDateInput, { target: { value: '2025-08-08' } });
    });
    await waitFor(() => expect(endDateInput.value).toBe('2025-08-08'));

    const endDateTimeInput = container.querySelector('input[name="endDateTime"]');
    await act(async () => {
      fireEvent.change(endDateTimeInput, { target: { value: '11:00' } });
    });
    await waitFor(() => expect(endDateTimeInput.value).toBe('11:00'));

    // Lookback (testing change from 'custom' to '2h')
    await act(async () => {
      SearchableSelect.onChangeFns.lookback('2h');
    });
    await waitFor(() => expect(getByTestId('mock-select-lookback').getAttribute('data-value')).toBe('2h'));

    const resultsLimitInput = container.querySelector('input[name="resultsLimit"]');
    await act(async () => {
      fireEvent.change(resultsLimitInput, { target: { value: '100' } });
    });
    await waitFor(() => expect(resultsLimitInput.value).toBe('100'));

    const tagsInput = container.querySelector('input[name="tags"]');
    await act(async () => {
      fireEvent.change(tagsInput, { target: { value: 'error=true' } });
    });
    await waitFor(() => expect(tagsInput.value).toBe('error=true'));

    const maxDurationInput = container.querySelector('input[name="maxDuration"]');
    await act(async () => {
      fireEvent.change(maxDurationInput, { target: { value: '5s' } });
    });
    await waitFor(() => expect(maxDurationInput.value).toBe('5s'));
  });

  it('waits for a span-name refetch before validating the carried operation', async () => {
    let svcBResult = {
      data: [{ name: 'C', spanKind: 'server' }],
      isFetching: true,
      isSuccess: true,
      error: null,
    };
    useSpanNames.mockImplementation(service =>
      service === 'svcB'
        ? svcBResult
        : {
            data: [{ name: 'A', spanKind: 'server' }],
            isFetching: false,
            isSuccess: true,
            error: null,
          }
    );

    const form = () => <SearchForm {...defaultProps} initialValues={{ service: 'svcA', operation: 'A' }} />;
    const { rerender } = renderForm(form());

    await act(async () => {
      SearchableSelect.onChangeFns.service('svcB');
    });

    await waitFor(() => expect(SearchableSelect.values.service).toBe('svcB'));
    expect(SearchableSelect.values.operation).toBe('A');

    svcBResult = {
      data: [
        { name: 'A', spanKind: 'server' },
        { name: 'C', spanKind: 'client' },
      ],
      isFetching: false,
      isSuccess: true,
      error: null,
    };
    rerender(wrapForm(form()));

    await waitFor(() => expect(SearchableSelect.values.operation).toBe('A'));
  });

  it('resets the carried operation after the new service names finish loading without it', async () => {
    let svcBResult = {
      data: [{ name: 'A', spanKind: 'server' }],
      isFetching: true,
      isSuccess: true,
      error: null,
    };
    useSpanNames.mockImplementation(service =>
      service === 'svcB'
        ? svcBResult
        : {
            data: [{ name: 'A', spanKind: 'server' }],
            isFetching: false,
            isSuccess: true,
            error: null,
          }
    );

    const form = () => <SearchForm {...defaultProps} initialValues={{ service: 'svcA', operation: 'A' }} />;
    const { rerender } = renderForm(form());

    await act(async () => {
      SearchableSelect.onChangeFns.service('svcB');
    });
    await waitFor(() => expect(SearchableSelect.values.service).toBe('svcB'));
    expect(SearchableSelect.values.operation).toBe('A');

    svcBResult = {
      data: [{ name: 'C', spanKind: 'server' }],
      isFetching: false,
      isSuccess: true,
      error: null,
    };
    rerender(wrapForm(form()));

    await waitFor(() => expect(SearchableSelect.values.operation).toBe(ALL_OPERATIONS));
  });

  it.each([ALL_SERVICES, '-'])('resets the operation immediately when switching to %s', async service => {
    renderForm(<SearchForm {...defaultProps} initialValues={{ service: 'svcA', operation: 'A' }} />);

    await act(async () => {
      SearchableSelect.onChangeFns.service(service);
    });

    expect(SearchableSelect.values.service).toBe(service);
    expect(SearchableSelect.values.operation).toBe(ALL_OPERATIONS);
  });

  it('resets the carried operation after a span-name fetch fails', async () => {
    let svcBResult = { data: undefined, isFetching: true, isSuccess: false, error: null };
    useSpanNames.mockImplementation(service =>
      service === 'svcB'
        ? svcBResult
        : {
            data: [{ name: 'A', spanKind: 'server' }],
            isFetching: false,
            isSuccess: true,
            error: null,
          }
    );

    const form = () => <SearchForm {...defaultProps} initialValues={{ service: 'svcA', operation: 'A' }} />;
    const { rerender } = renderForm(form());

    await act(async () => {
      SearchableSelect.onChangeFns.service('svcB');
    });
    expect(SearchableSelect.values.operation).toBe('A');

    svcBResult = { ...svcBResult, isFetching: false, error: new Error('Span names unavailable') };
    rerender(wrapForm(form()));

    await waitFor(() => expect(SearchableSelect.values.operation).toBe(ALL_OPERATIONS));
  });

  it('blocks a carried operation from being submitted while span names are loading', async () => {
    let svcBResult = { data: undefined, isFetching: true, isSuccess: false, error: null };
    useSpanNames.mockImplementation(service =>
      service === 'svcB'
        ? svcBResult
        : { data: [{ name: 'A', spanKind: 'server' }], isFetching: false, isSuccess: true, error: null }
    );

    function CurrentSearch() {
      return <output data-testid="current-search">{useLocation().search}</output>;
    }
    const initialSearch = '?service=svcA&operation=A&limit=500&lookback=2h';
    const form = () => (
      <MemoryRouter initialEntries={['/search' + initialSearch]}>
        <SearchFormWithLocation />
        <CurrentSearch />
      </MemoryRouter>
    );
    const { container, rerender } = render(form());
    const previousSearch = localStorage.getItem('lastSearch');

    await act(async () => {
      SearchableSelect.onChangeFns.service('svcB');
    });
    expect(SearchableSelect.values.operation).toBe('A');
    const submit = screen.getByRole('button', { name: 'Find Traces' });
    expect(submit).toBeDisabled();
    fireEvent.click(submit);
    fireEvent.submit(container.querySelector('form'));
    expect(screen.getByTestId('current-search')).toHaveTextContent(initialSearch);
    expect(localStorage.getItem('lastSearch')).toBe(previousSearch);

    svcBResult = {
      data: [{ name: 'C', spanKind: 'server' }],
      isFetching: false,
      isSuccess: true,
      error: null,
    };
    rerender(form());
    await waitFor(() => expect(submit).toBeEnabled());
    expect(SearchableSelect.values.operation).toBe(ALL_OPERATIONS);
    fireEvent.click(submit);
    await waitFor(() => {
      const search = queryString.parse(screen.getByTestId('current-search').textContent);
      expect(search.service).toBe('svcB');
      expect(search.operation).toBeUndefined();
      expect(JSON.parse(localStorage.getItem('lastSearch'))).toEqual({
        service: 'svcB',
        operation: ALL_OPERATIONS,
      });
    });
  });

  it('keeps an operation explicitly selected while span names are refetching', async () => {
    let svcBResult = {
      data: [{ name: 'A', spanKind: 'server' }],
      isFetching: true,
      isSuccess: true,
      error: null,
    };
    useSpanNames.mockImplementation(service =>
      service === 'svcB'
        ? svcBResult
        : {
            data: [{ name: 'A', spanKind: 'server' }],
            isFetching: false,
            isSuccess: true,
            error: null,
          }
    );

    const form = () => <SearchForm {...defaultProps} initialValues={{ service: 'svcA', operation: 'A' }} />;
    const { rerender } = renderForm(form());

    await act(async () => {
      SearchableSelect.onChangeFns.service('svcB');
    });
    await waitFor(() => expect(SearchableSelect.values.service).toBe('svcB'));

    await act(async () => {
      SearchableSelect.onChangeFns.operation('C');
    });
    expect(SearchableSelect.values.operation).toBe('C');

    svcBResult = {
      data: [{ name: 'C', spanKind: 'server' }],
      isFetching: false,
      isSuccess: true,
      error: null,
    };
    rerender(wrapForm(form()));

    await waitFor(() => expect(SearchableSelect.values.operation).toBe('C'));
  });
});

describe('submitting state from useIsSearchFetching', () => {
  afterEach(() => {
    cleanup();
    mockUseIsSearchFetching.mockReturnValue(false);
  });

  it('disables submit button while traceSummaries query is in flight', async () => {
    mockUseIsSearchFetching.mockReturnValue(true);

    const { container } = renderForm(<SearchForm {...defaultProps} initialValues={{ service: 'svcA' }} />);

    const submitBtn = container.querySelector(`[data-test="${markers.SUBMIT_BTN}"]`);
    expect(submitBtn).toBeDisabled();
  });

  describe('Reset button', () => {
    it('clears tags and duration fields', () => {
      const { container } = renderForm(
        <SearchForm
          {...defaultProps}
          initialValues={{ service: 'svcA', tags: 'http.status=200', minDuration: '1ms', maxDuration: '1s' }}
        />
      );

      const tagsInput = container.querySelector('input[name="tags"]');
      const minInput = container.querySelector('input[name="minDuration"]');
      const maxInput = container.querySelector('input[name="maxDuration"]');
      expect(tagsInput.value).toBe('http.status=200');

      fireEvent.click(container.querySelector('.SearchForm--reset'));

      expect(tagsInput.value).toBe('');
      expect(minInput.value).toBe('');
      expect(maxInput.value).toBe('');
    });

    it('restores default limit after reset', () => {
      const { container } = renderForm(
        <SearchForm {...defaultProps} initialValues={{ service: 'svcA', resultsLimit: '500' }} />
      );

      const limitInput = container.querySelector('input[name="resultsLimit"]');
      expect(limitInput.value).toBe('500');

      fireEvent.click(container.querySelector('.SearchForm--reset'));

      expect(limitInput.value).toBe(String(20)); // DEFAULT_LIMIT
    });

    it('preserves service and restores operation and lookback to defaults', () => {
      const { container } = renderForm(
        <SearchForm {...defaultProps} initialValues={{ service: 'svcA', operation: 'op1', lookback: '2d' }} />
      );

      fireEvent.click(container.querySelector('.SearchForm--reset'));

      expect(container.querySelector('[data-testid="mock-select-service"]')).toHaveAttribute(
        'data-value',
        'svcA'
      );
      expect(container.querySelector('[data-testid="mock-select-operation"]')).toHaveAttribute(
        'data-value',
        ALL_OPERATIONS
      );
      expect(container.querySelector('[data-testid="mock-select-lookback"]')).toHaveAttribute(
        'data-value',
        '1h'
      );
    });
  });
});

describe('handleAdjustTimeToggle', () => {
  afterEach(cleanup);

  it('toggles adjustTimeEnabled state when the adjust-time switch is changed', async () => {
    const { container } = renderForm(<SearchForm {...defaultProps} />);
    // The switch is rendered because the mock config has adjustEndTime: '1m'
    const switchEl = container.querySelector('.ant-switch');
    expect(switchEl).toBeInTheDocument();

    const initialChecked = switchEl.classList.contains('ant-switch-checked');

    await act(async () => {
      fireEvent.click(switchEl);
    });

    // State should have toggled — switch checked state flips
    const newChecked = container.querySelector('.ant-switch').classList.contains('ant-switch-checked');
    expect(newChecked).not.toBe(initialChecked);
  });
});

describe('validation', () => {
  it('should return `undefined` if the value is falsy', () => {
    expect(validateDurationFields('')).toBeUndefined();
    expect(validateDurationFields(null)).toBeUndefined();
    expect(validateDurationFields(undefined)).toBeUndefined();
  });

  it('should return Popover-compliant error object if the value is a populated string that does not adhere to expected format', () => {
    const expectedError = {
      content: 'Please enter a number followed by a duration unit, e.g. 1.2s, 100ms, 500us',
      title: 'Please match the requested format.',
    };
    for (const invalid of ['100', '1,000ms', 'a1ms', 'abs1s', '1.2.3ms', '1..2s', '.ms', '-10ms', '100msx']) {
      expect(validateDurationFields(invalid)).toEqual(expectedError);
    }
  });

  it('should return `undefined` if the value is a populated string that adheres to expected format', () => {
    expect(validateDurationFields('100ms')).toBeUndefined();
    expect(validateDurationFields('100 ms')).toBeUndefined();
    expect(validateDurationFields('500us')).toBeUndefined();
    expect(validateDurationFields('500 us')).toBeUndefined();
    expect(validateDurationFields('1.2s')).toBeUndefined();
    expect(validateDurationFields('1.2 s')).toBeUndefined();
    expect(validateDurationFields('.5s')).toBeUndefined();
    expect(validateDurationFields('1h')).toBeUndefined();
    expect(validateDurationFields('1h30m')).toBeUndefined();
    expect(validateDurationFields('2m500ms')).toBeUndefined();
  });
});

describe('range validation helpers', () => {
  it('validateTimeRange flags only an end time that is before the start time', () => {
    const fields = {
      startDate: '2026-12-11',
      startDateTime: '18:00',
      endDate: '2026-12-10',
      endDateTime: '09:00',
    };
    expect(validateTimeRange(fields)).toBe('End time must not be before start time');
    expect(validateTimeRange({ ...fields, endDate: '2026-12-11', endDateTime: '17:59' })).toBeDefined();
    expect(validateTimeRange({ ...fields, endDate: '2026-12-11', endDateTime: '18:00' })).toBeUndefined();
    expect(validateTimeRange({ ...fields, endDate: '2026-12-12' })).toBeUndefined();
  });

  it('validateTimeRange does not flag a blank date', () => {
    const fields = {
      startDate: '2026-12-11',
      startDateTime: '18:00',
      endDate: '2026-12-10',
      endDateTime: '09:00',
    };
    expect(validateTimeRange({ ...fields, endDate: '' })).toBeUndefined();
    expect(validateTimeRange({ ...fields, startDateTime: '' })).toBeUndefined();
  });

  it.each([
    ['1001us', '1.001ms'],
    ['1.10m', '66s'],
    ['2.007s', '2007ms'],
  ])('validateDurationRange treats %s and %s as equal', (min, max) => {
    expect(validateDurationRange(min, max)).toBeUndefined();
  });

  it('validateDurationRange flags only a min duration greater than the max duration', () => {
    const message = 'Min Duration must not exceed Max Duration';
    expect(validateDurationRange('5s', '100ms')).toBe(message);
    expect(validateDurationRange('1m', '59s')).toBe(message);
    expect(validateDurationRange('1h30m', '90m')).toBeUndefined();
    expect(validateDurationRange('1.5s', '1500ms')).toBeUndefined();
    expect(validateDurationRange('100ms', '5s')).toBeUndefined();
    expect(validateDurationRange('1ms', '999us')).toBe(message);
  });

  it('validateDurationRange leaves empty and badly formatted values to the format check', () => {
    expect(validateDurationRange('', '100ms')).toBeUndefined();
    expect(validateDurationRange('5s', '')).toBeUndefined();
    expect(validateDurationRange(undefined, undefined)).toBeUndefined();
    expect(validateDurationRange('5s', 'abc')).toBeUndefined();
    expect(validateDurationRange('abc', '1ms')).toBeUndefined();
  });
});

describe('getSearchFormProps()', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('does not explode when the query string is empty', () => {
    expect(() => getSearchFormProps('')).not.toThrow();
  });

  // tests the green path
  it('service and operation fallback to values in `store` when the values are valid', () => {
    const op = 'some-op';
    const svc = 'some-svc';
    localStorage.setItem('lastSearch', JSON.stringify({ operation: op, service: svc }));
    const { service, operation } = getSearchFormProps().initialValues;
    expect(operation).toBe(op);
    expect(service).toBe(svc);
  });

  // The any-operation sentinel used to be the plain word "all". A bookmarked URL or a
  // last-search stored by an earlier build still carries it, and must keep meaning "any
  // operation" rather than becoming a filter for an operation of that name.
  it('reads the legacy any-operation value from the URL as the current sentinel', () => {
    const { operation } = getSearchFormProps('operation=all').initialValues;
    expect(operation).toBe(ALL_OPERATIONS);
  });

  it('reads the legacy any-operation value from lastSearch as the current sentinel', () => {
    const svc = 'some-svc';
    localStorage.setItem('lastSearch', JSON.stringify({ operation: 'all', service: svc }));
    const { operation } = getSearchFormProps().initialValues;
    expect(operation).toBe(ALL_OPERATIONS);
  });

  describe('lastSearch operation scoping by service', () => {
    it('defaults operation to ALL_OPERATIONS when URL specifies a different service without operation', () => {
      localStorage.setItem('lastSearch', JSON.stringify({ service: 'frontend', operation: 'GET /checkout' }));
      const { service, operation } = getSearchFormProps('?service=worker-svc').initialValues;
      expect(service).toBe('worker-svc');
      expect(operation).toBe(ALL_OPERATIONS);
    });

    it('uses explicit URL operation when URL specifies a different service with operation', () => {
      localStorage.setItem('lastSearch', JSON.stringify({ service: 'frontend', operation: 'GET /checkout' }));
      const { service, operation } = getSearchFormProps(
        '?service=worker-svc&operation=processJob'
      ).initialValues;
      expect(service).toBe('worker-svc');
      expect(operation).toBe('processJob');
    });

    it('preserves persisted operation when URL specifies the same service without operation', () => {
      localStorage.setItem('lastSearch', JSON.stringify({ service: 'frontend', operation: 'GET /checkout' }));
      const { service, operation } = getSearchFormProps('?service=frontend').initialValues;
      expect(service).toBe('frontend');
      expect(operation).toBe('GET /checkout');
    });

    it('prefers explicit URL operation over persisted operation for the same service', () => {
      localStorage.setItem('lastSearch', JSON.stringify({ service: 'frontend', operation: 'GET /checkout' }));
      expect(getSearchFormProps('?service=frontend&operation=POST%20%2Forders').initialValues.operation).toBe(
        'POST /orders'
      );
      expect(
        getSearchFormProps(`?service=frontend&operation=${ALL_OPERATIONS}`).initialValues.operation
      ).toBe(ALL_OPERATIONS);
      expect(getSearchFormProps('?service=frontend&operation=all').initialValues.operation).toBe(
        ALL_OPERATIONS
      );
    });

    it('defaults operation to ALL_OPERATIONS when persisted operation is missing', () => {
      localStorage.setItem('lastSearch', JSON.stringify({ service: 'frontend' }));
      expect(getSearchFormProps('').initialValues).toMatchObject({
        service: 'frontend',
        operation: ALL_OPERATIONS,
      });
      expect(getSearchFormProps('?service=frontend').initialValues).toMatchObject({
        service: 'frontend',
        operation: ALL_OPERATIONS,
      });
    });

    it('ignores persisted operation when persisted service is missing or invalid', () => {
      localStorage.setItem('lastSearch', JSON.stringify({ operation: 'GET /checkout' }));
      expect(getSearchFormProps('').initialValues).toMatchObject({
        service: '-',
        operation: ALL_OPERATIONS,
      });

      localStorage.setItem('lastSearch', JSON.stringify({ service: '-', operation: 'GET /checkout' }));
      expect(getSearchFormProps('').initialValues).toMatchObject({
        service: '-',
        operation: ALL_OPERATIONS,
      });
      expect(getSearchFormProps('?service=worker-svc').initialValues).toMatchObject({
        service: 'worker-svc',
        operation: ALL_OPERATIONS,
      });
    });
  });

  describe('deriving values from the URL search string (ownProps.search)', () => {
    let params;
    let expected;

    beforeEach(() => {
      const { date: startSrc, dateStr: startDate, dateTimeStr: startDateTime } = makeDateParams(-1);
      const { date: endSrc, dateStr: endDate, dateTimeStr: endDateTime } = makeDateParams(0);
      const tagsJSON = '{"error":"true","span.kind":"client"}';
      const tagsLogfmt = 'error=true span.kind=client';
      const common = {
        lookback: '2h',
        maxDuration: undefined,
        minDuration: undefined,
        operation: 'Driver::findNearest',
        service: 'driver',
      };
      params = {
        ...common,
        end: `${endSrc.valueOf()}000`,
        limit: '999',
        start: `${startSrc.valueOf()}000`,
        tags: tagsJSON,
      };
      expected = {
        ...common,
        endDate,
        endDateTime,
        startDate,
        startDateTime,
        resultsLimit: params.limit,
        tags: tagsLogfmt,
        traceIDs: null,
      };
    });

    it('derives values when available', () => {
      expect(getSearchFormProps(queryString.stringify(params)).initialValues).toEqual(expected);
    });

    it('parses `tag` values in the former format to logfmt', () => {
      delete params.tags;
      params.tag = ['error:true', 'span.kind:client'];
      expect(getSearchFormProps(queryString.stringify(params)).initialValues).toEqual(expected);
    });

    it('parses single string `tag` value in the former format to logfmt', () => {
      delete params.tags;
      params.tag = 'error:true';

      const singleTagExpected = {
        ...expected,
        tags: 'error=true',
      };

      expect(getSearchFormProps(queryString.stringify(params)).initialValues).toEqual(singleTagExpected);
    });

    it('handles tag parsing for keys without values', () => {
      delete params.tags;
      params.tag = 'invalid-no-colon';

      const tagWithEmptyValueExpected = {
        ...expected,
        tags: 'invalid-no-colon=""',
      };

      expect(getSearchFormProps(queryString.stringify(params)).initialValues).toEqual(
        tagWithEmptyValueExpected
      );
    });

    it('handles true parse errors', () => {
      delete params.tags;

      const parseErrorExpected = {
        ...expected,
        tags: undefined,
      };

      expect(getSearchFormProps(queryString.stringify(params)).initialValues).toEqual(parseErrorExpected);
    });

    it('handles empty key in tag parameter', () => {
      delete params.tags;
      params.tag = ':somevalue';

      const parseErrorExpected = {
        ...expected,
        tags: 'Parse Error',
      };

      expect(getSearchFormProps(queryString.stringify(params)).initialValues).toEqual(parseErrorExpected);
    });

    it('handles invalid JSON in logfmtTags', () => {
      delete params.tags;
      params.tags = '{invalid-json}';

      const errorExpected = {
        ...expected,
        tags: 'Parse Error',
      };

      expect(getSearchFormProps(queryString.stringify(params)).initialValues).toEqual(errorExpected);
    });

    it('handles traceIDParams as string', () => {
      params.traceID = '123abc';

      const traceIDExpected = {
        ...expected,
        traceIDs: '123abc',
      };

      expect(getSearchFormProps(queryString.stringify(params)).initialValues).toEqual(traceIDExpected);
    });

    it('handles traceIDParams as array', () => {
      params.traceID = ['123abc', '456def'];

      const traceIDExpected = {
        ...expected,
        traceIDs: '123abc,456def',
      };

      expect(getSearchFormProps(queryString.stringify(params)).initialValues).toEqual(traceIDExpected);
    });
  });

  it('fallsback to default values', () => {
    function msDiff(aDate, aTime, bDate, bTime) {
      const a = new Date(`${aDate}T${aTime}`);
      const b = new Date(`${bDate}T${bTime}`);
      return Math.abs(a - b);
    }
    const dateParams = makeDateParams(0);
    const { startDate, startDateTime, endDate, endDateTime, ...values } = getSearchFormProps().initialValues;

    expect(values).toEqual({
      service: '-',
      resultsLimit: '20',
      lookback: '1h',
      operation: ALL_OPERATIONS,
      tags: undefined,
      minDuration: undefined,
      maxDuration: undefined,
      traceIDs: null,
    });
    expect(startDate).toBe(dateParams.dateStr);
    expect(startDateTime).toBe('00:00');
    // expect the time differential between our `makeDateparams()` and the getSearchFormProps values to be
    // within 60 seconds (CI tests run slowly)
    expect(msDiff(dateParams.dateStr, '00:00', startDate, startDateTime)).toBeLessThan(60 * 1000);
    expect(msDiff(dateParams.dateStr, dateParams.dateTimeStr, endDate, endDateTime)).toBeLessThan(60 * 1000);
  });

  it('uses search.defaultLookback from config when no lookback is in the URL', () => {
    vi.mocked(getConfig).mockReturnValue({ search: { defaultLookback: '15m' } });
    const { lookback } = getSearchFormProps('').initialValues;
    expect(lookback).toBe('15m');
  });

  it('URL lookback takes precedence over search.defaultLookback', () => {
    vi.mocked(getConfig).mockReturnValue({ search: { defaultLookback: '15m' } });
    const { lookback } = getSearchFormProps('lookback=2h').initialValues;
    expect(lookback).toBe('2h');
  });
});

describe('submitForm() adjustEndTime toggle', () => {
  const fields = {
    lookback: '1h',
    operation: ALL_OPERATIONS,
    resultsLimit: 20,
    service: 'svcA',
  };

  function getEnd(url) {
    return Number(queryString.parse(url.slice(url.indexOf('?') + 1)).end);
  }

  it('should apply adjustEndTime when adjustTimeEnabled is true', () => {
    const urlWithout = submitForm(fields, '1m', false);
    const urlWith = submitForm(fields, '1m', true);
    // adjusting by 1m shifts end back, so end should be smaller
    expect(getEnd(urlWith)).toBeLessThan(getEnd(urlWithout));
  });

  it('should not apply adjustEndTime when adjustTimeEnabled is false', () => {
    const url = submitForm(fields, '1m', false);
    expect(queryString.parse(url.slice(url.indexOf('?') + 1)).service).toBe('svcA');
  });
});
