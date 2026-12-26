// Copyright (c) 2026 The Jaeger Authors.
// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { Input, Button, Tooltip, Select, Row, Col, Form, Switch } from 'antd';
import logfmtParser from 'logfmt/lib/logfmt_parser';
import { stringify as logfmtStringify } from 'logfmt/lib/stringify';
import dayjs from 'dayjs';
import memoizeOne from 'memoize-one';
import queryString from 'query-string';
import { IoHelp } from 'react-icons/io5';
import { useLocation, useNavigate } from 'react-router-dom';
import { getUrl as getSearchUrl, lookbackFromUrl } from './url';
import { useIsSearchFetching } from '../../hooks/useTraceDiscovery';
import { useClearUploadedTraces } from './useUploadedTraces';
import store from '../../utils/storage';
import getConfig from '../../utils/config/get-config';

import * as markers from './SearchForm.markers';
import { trackFormInput } from './SearchForm.track';
import { formatDate, formatTime } from '../../utils/date';
import {
  ALL_OPERATIONS,
  ALL_SERVICES,
  DEFAULT_LIMIT,
  DEFAULT_LOOKBACK,
  normalizeOperation,
} from '../../constants/search-form';
import SearchableSelect from '../common/SearchableSelect';
import { Details as ErrorDetails } from '../common/ErrorMessage';
import './SearchForm.css';
import ValidatedFormField from '../../utils/ValidatedFormField';
import LoadingIndicator from '../common/LoadingIndicator';
import { useConfig } from '../../hooks/useConfig';
import { useServices, useSpanNames } from '../../hooks/useTraceDiscovery';
import { toApiError } from '../../types/api-error';
import { SearchQuery } from '../../types/search';
import {
  TIME_RANGE_OPTIONS,
  asValidConfigLookback,
  lookbackToTimestamp,
} from '../../utils/time-range-options';

const FormItem = Form.Item;

const TIME_RANGE_ERROR_ID = 'SearchForm-timeRangeError';
const DURATION_RANGE_ERROR_ID = 'SearchForm-durationRangeError';

// Marks an input as invalid and points screen readers at the message that says why.
function errorAriaProps(error: string | undefined, id: string) {
  return error ? { 'aria-invalid': true, 'aria-describedby': id } : {};
}
const Option = Select.Option;

const ADJUST_TIME_ENABLED_KEY = 'jaeger-ui/search-adjust-time-enabled';

// Form help for a failed services or operations request, with the HTTP details and response body.
function LoadError({ label, error }: { label: string; error: unknown }) {
  const apiError = toApiError(error);
  if (typeof apiError === 'string') return <>{`${label}: ${apiError}`}</>;
  return (
    <>
      {`${label}: ${apiError.message}`}
      {apiError.httpStatus !== undefined && <ErrorDetails error={apiError} />}
    </>
  );
}

interface TimeStampParams {
  startDate: string;
  startDateTime: string;
  endDate: string;
  endDateTime: string;
}

interface TimeStampResult {
  start: string;
  end: string;
}

export function getUnixTimeStampInMSFromForm({
  startDate,
  startDateTime,
  endDate,
  endDateTime,
}: TimeStampParams): TimeStampResult {
  const start = `${startDate} ${startDateTime}`;
  const end = `${endDate} ${endDateTime}`;
  return {
    start: `${dayjs(start, 'YYYY-MM-DD HH:mm').valueOf()}000`,
    end: `${dayjs(end, 'YYYY-MM-DD HH:mm').valueOf()}000`,
  };
}

export function convTagsLogfmt(tags: string | null | undefined): string | null {
  if (!tags) {
    return null;
  }
  const data = logfmtParser.parse(tags);
  Object.keys(data).forEach(key => {
    const value = data[key];
    // make sure all values are strings
    // https://github.com/jaegertracing/jaeger/issues/550#issuecomment-352850811
    if (typeof value !== 'string') {
      data[key] = String(value);
    }
  });
  return JSON.stringify(data);
}

interface ILookbackOption {
  label: string;
  value: string;
}

const lookbackOptions: ILookbackOption[] = TIME_RANGE_OPTIONS.map(({ label, lookback }) => ({
  label,
  value: lookback,
}));

export const optionsWithinMaxLookback = memoizeOne((maxLookback: ILookbackOption) => {
  const now = new Date();
  const minTimestamp = lookbackToTimestamp(maxLookback.value, now);
  const lookbackToTimestampMap = new Map<string, number>();
  const options = lookbackOptions.filter(({ value }) => {
    const lookbackTimestamp = lookbackToTimestamp(value, now);
    lookbackToTimestampMap.set(value, lookbackTimestamp);
    return lookbackTimestamp >= minTimestamp;
  });
  const lastInRangeIndex = options.length - 1;
  const lastInRangeOption = options[lastInRangeIndex];
  if (lastInRangeOption.label !== maxLookback.label) {
    if (lookbackToTimestampMap.get(lastInRangeOption.value) !== minTimestamp) {
      options.push(maxLookback);
    } else {
      options.splice(lastInRangeIndex, 1, maxLookback);
    }
  }
  return options.map(({ label, value }) => (
    <Option key={value} value={value}>
      {`Last ${label}`}
    </Option>
  ));
});

export function traceIDsToQuery(traceIDs: string | null | undefined): string[] | null {
  if (!traceIDs) {
    return null;
  }
  return traceIDs.split(',');
}

const placeholderDurationFields = 'e.g. 1.2s, 100ms, 500us';

interface ValidationError {
  content: string;
  title: string;
}

export function validateDurationFields(value: string | null | undefined): ValidationError | undefined {
  if (!value) return undefined;
  return /^(?:(?:\d+(?:\.\d*)?|\.\d+)\s*(?:us|ms|s|m|h))+$/.test(value)
    ? undefined
    : {
        content: `Please enter a number followed by a duration unit, ${placeholderDurationFields}`,
        title: 'Please match the requested format.',
      };
}

const MICROSECONDS_PER_UNIT: Record<string, number> = { us: 1, ms: 1e3, s: 1e6, m: 6e7, h: 3.6e9 };

// Sums the parts of a value that validateDurationFields accepted, e.g. "1h30m".
function durationToMicroseconds(value: string): number {
  let total = 0;
  for (const [, amount, unit] of value.matchAll(/(\d+(?:\.\d*)?|\.\d+)\s*(us|ms|s|m|h)/g)) {
    total += parseFloat(amount) * MICROSECONDS_PER_UNIT[unit];
  }
  // Whole microseconds, so that float error cannot make equal values differ, e.g. "1.001ms" and "1001us".
  return Math.round(total);
}

export function validateDurationRange(
  minDuration: string | null | undefined,
  maxDuration: string | null | undefined
): string | undefined {
  if (!minDuration || !maxDuration) return undefined;
  if (validateDurationFields(minDuration) || validateDurationFields(maxDuration)) return undefined;
  return durationToMicroseconds(minDuration) > durationToMicroseconds(maxDuration)
    ? 'Min Duration must not exceed Max Duration'
    : undefined;
}

interface QueryParams {
  start?: string;
  end?: string;
}

interface FormDates {
  queryStartDate?: string;
  queryStartDateTime?: string;
  queryEndDate?: string;
  queryEndDateTime?: string;
}

export function convertQueryParamsToFormDates({ start, end }: QueryParams): FormDates {
  let queryStartDate: string | undefined;
  let queryStartDateTime: string | undefined;
  let queryEndDate: string | undefined;
  let queryEndDateTime: string | undefined;
  if (end) {
    const endUnixNs = parseInt(end, 10);
    queryEndDate = formatDate(endUnixNs);
    queryEndDateTime = formatTime(endUnixNs);
  }
  if (start) {
    const startUnixNs = parseInt(start, 10);
    queryStartDate = formatDate(startUnixNs);
    queryStartDateTime = formatTime(startUnixNs);
  }

  return {
    queryStartDate,
    queryStartDateTime,
    queryEndDate,
    queryEndDateTime,
  };
}

// Applies time adjustment to shift end time back by the specified duration
// This helps avoid incomplete traces that may still be receiving spans
export function applyAdjustTime(endTimestamp: number, adjustTime: string | null | undefined): number {
  if (!adjustTime) {
    return endTimestamp;
  }
  const adjustedEnd = lookbackToTimestamp(adjustTime, endTimestamp / 1000);
  return adjustedEnd;
}

// A blank date or time makes dayjs return NaN, which compares false and so is not flagged here.
export function validateTimeRange({
  startDate,
  startDateTime,
  endDate,
  endDateTime,
}: Partial<TimeStampParams>): string | undefined {
  const start = dayjs(`${startDate} ${startDateTime}`, 'YYYY-MM-DD HH:mm').valueOf();
  const end = dayjs(`${endDate} ${endDateTime}`, 'YYYY-MM-DD HH:mm').valueOf();
  return end < start ? 'End time must not be before start time' : undefined;
}

interface ISearchFormFields {
  resultsLimit: string;
  service: string;
  startDate: string;
  startDateTime: string;
  endDate: string;
  endDateTime: string;
  operation: string;
  tags: string;
  minDuration: string;
  maxDuration: string;
  lookback: string;
}

function buildSearchQuery(
  fields: ISearchFormFields,
  adjustTime: string | null | undefined,
  adjustTimeEnabled: boolean
): SearchQuery {
  const {
    resultsLimit,
    service,
    startDate,
    startDateTime,
    endDate,
    endDateTime,
    operation,
    tags,
    minDuration,
    maxDuration,
    lookback = DEFAULT_LOOKBACK,
  } = fields;

  let start: string | number;
  let end: number;
  if (lookback !== 'custom') {
    const now = new Date();
    start = String(lookbackToTimestamp(lookback, now));
    end = now.valueOf() * 1000;
  } else {
    const times = getUnixTimeStampInMSFromForm({
      startDate,
      startDateTime,
      endDate,
      endDateTime,
    });
    start = times.start;
    end = parseInt(times.end, 10);
  }

  if (adjustTimeEnabled) {
    end = applyAdjustTime(end, adjustTime);
  }

  return {
    service,
    operation: operation !== ALL_OPERATIONS ? operation : undefined,
    limit: resultsLimit,
    lookback,
    start: String(start),
    end: String(end),
    tags: convTagsLogfmt(tags) || undefined,
    minDuration: minDuration || undefined,
    maxDuration: maxDuration || undefined,
  };
}

export function submitForm(
  fields: ISearchFormFields,
  adjustTime: string | null | undefined,
  adjustTimeEnabled: boolean
): string {
  // Note: traceID is ignored when the form is submitted
  store.set('lastSearch', { service: fields.service, operation: fields.operation });
  const query = buildSearchQuery(fields, adjustTime, adjustTimeEnabled);
  trackFormInput(
    fields.resultsLimit,
    fields.operation,
    fields.tags || '',
    fields.minDuration,
    fields.maxDuration,
    fields.lookback,
    fields.service
  );
  return getSearchUrl(query as Parameters<typeof getSearchUrl>[0]);
}

interface ISearchFormImplProps {
  invalid?: boolean;
  initialValues?: Partial<ISearchFormFields> & { traceIDs?: string | null };
  submitFormHandler: (
    fields: ISearchFormFields,
    adjustEndTime: string | null | undefined,
    adjustTimeEnabled: boolean
  ) => string;
}

function defaultFormData(
  initialValues: Partial<ISearchFormFields> | undefined,
  configLookback: string | undefined,
  allowAllServices: boolean = false
): Partial<ISearchFormFields> {
  const nowInMicroseconds = dayjs().valueOf() * 1000;
  const today = formatDate(nowInMicroseconds);
  const currentTime = formatTime(nowInMicroseconds);
  // A URL or stored last-search carrying ALL_SERVICES against a backend that cannot
  // answer it falls back to no selection, rather than seeding a query that would fail.
  const initialService =
    initialValues?.service === ALL_SERVICES && !allowAllServices ? undefined : initialValues?.service;
  return {
    service: initialService,
    operation: initialValues?.operation ?? ALL_OPERATIONS,
    resultsLimit: initialValues?.resultsLimit ?? String(DEFAULT_LIMIT),
    lookback: initialValues?.lookback ?? asValidConfigLookback(configLookback) ?? DEFAULT_LOOKBACK,
    tags: initialValues?.tags ?? '',
    startDate: initialValues?.startDate ?? today,
    startDateTime: initialValues?.startDateTime ?? '00:00',
    endDate: initialValues?.endDate ?? today,
    endDateTime: initialValues?.endDateTime ?? currentTime,
    minDuration: initialValues?.minDuration ?? '',
    maxDuration: initialValues?.maxDuration ?? '',
  };
}

export const SearchFormImpl: React.FC<ISearchFormImplProps> = ({
  invalid = false,
  initialValues,
  submitFormHandler,
}) => {
  const submitting = useIsSearchFetching();
  const navigate = useNavigate();
  const clearUploadedTraces = useClearUploadedTraces();
  const { useOpenTelemetryTerms: useOtelTerms, search: searchConfig, backendCapabilities } = useConfig();
  // The storage backend decides whether a search may omit the service name; Cassandra,
  // for one, cannot answer such a query, so the option is not offered there.
  const allowAllServices = Boolean(backendCapabilities?.searchWithoutServiceName);
  const searchMaxLookback: ILookbackOption | undefined = searchConfig?.maxLookback;
  const searchAdjustEndTime: string | undefined = searchConfig?.adjustEndTime;
  const [formData, setFormData] = useState<Partial<ISearchFormFields>>(() =>
    defaultFormData(initialValues, searchConfig?.defaultLookback, allowAllServices)
  );

  // Fetch services using React Query
  const { data: services = [], isLoading: isLoadingServices, error: servicesError } = useServices();

  // Fetch span names for the currently selected service
  const currentService = formData.service;
  const {
    data: spanNamesData,
    isFetching: isFetchingSpanNames,
    isSuccess: isSpanNamesSuccess,
    error: spanNamesError,
  } = useSpanNames(
    currentService && currentService !== '-' && currentService !== ALL_SERVICES ? currentService : null
  );

  // Extract unique operation names from span data
  // API returns { name, spanKind }[] where the same name can appear with different spanKinds
  // We deduplicate to show only unique names in the operations dropdown
  const spanNames = useMemo(
    () => Array.from(new Set((spanNamesData || []).map(op => op.name))).sort(),
    [spanNamesData]
  );

  const [adjustTimeEnabled, setAdjustTimeEnabled] = useState<boolean>(() => {
    return store.getBool(ADJUST_TIME_ENABLED_KEY, Boolean(searchAdjustEndTime));
  });

  const [pendingServiceChange, setPendingServiceChange] = useState<{
    service: string;
    operation: string;
  } | null>(null);
  const isOperationValidationPending = pendingServiceChange !== null;

  const handleChange = useCallback((fieldData: Partial<ISearchFormFields>) => {
    setFormData(prev => ({ ...prev, ...fieldData }));
  }, []);

  const { operation } = formData;
  const handleServiceChange = useCallback(
    (service: string) => {
      if (service === '-' || service === ALL_SERVICES) {
        setPendingServiceChange(null);
        handleChange({ service, operation: ALL_OPERATIONS });
        return;
      }
      setPendingServiceChange(operation && operation !== ALL_OPERATIONS ? { service, operation } : null);
      handleChange({ service });
    },
    [operation, handleChange]
  );

  const handleOperationChange = useCallback(
    (operation: string) => {
      setPendingServiceChange(null);
      handleChange({ operation });
    },
    [handleChange]
  );

  useEffect(() => {
    if (
      !pendingServiceChange ||
      pendingServiceChange.service !== currentService ||
      isFetchingSpanNames ||
      (!spanNamesError && !isSpanNamesSuccess)
    ) {
      return;
    }
    const operation = pendingServiceChange.operation;
    handleOperationChange(spanNamesError || !spanNames.includes(operation) ? ALL_OPERATIONS : operation);
  }, [
    currentService,
    handleOperationChange,
    isFetchingSpanNames,
    isSpanNamesSuccess,
    pendingServiceChange,
    spanNames,
    spanNamesError,
  ]);

  const handleAdjustTimeToggle = useCallback((checked: boolean) => {
    setAdjustTimeEnabled(checked);
    store.set(ADJUST_TIME_ENABLED_KEY, checked);
  }, []);

  const handleSubmit = useCallback(
    (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (isOperationValidationPending) {
        return;
      }
      const fields = formData as ISearchFormFields;
      const url = submitFormHandler(fields, searchAdjustEndTime, adjustTimeEnabled);
      clearUploadedTraces();
      navigate(url);
    },
    [
      formData,
      searchAdjustEndTime,
      adjustTimeEnabled,
      submitFormHandler,
      navigate,
      clearUploadedTraces,
      isOperationValidationPending,
    ]
  );

  const handleReset = useCallback(() => {
    setPendingServiceChange(null);
    setFormData(prev =>
      defaultFormData({ service: prev.service }, searchConfig?.defaultLookback, allowAllServices)
    );
  }, [searchConfig?.defaultLookback, allowAllServices]);

  const { service: selectedService, lookback: selectedLookback } = formData;
  const noSelectedService = selectedService === '-' || !selectedService;
  const tz = selectedLookback === 'custom' ? new Date().toTimeString().replace(/^.*?GMT/, 'UTC') : null;
  const invalidDuration =
    validateDurationFields(formData.minDuration) || validateDurationFields(formData.maxDuration);
  const durationRangeError = validateDurationRange(formData.minDuration, formData.maxDuration);
  const timeRangeError = selectedLookback === 'custom' ? validateTimeRange(formData) : undefined;

  if (isLoadingServices && services.length === 0 && !servicesError) {
    return <LoadingIndicator />;
  }

  return (
    <Form layout="vertical" onSubmitCapture={handleSubmit}>
      <FormItem
        label={
          <span>
            Service <span className="SearchForm--labelCount">({services.length})</span>
          </span>
        }
        validateStatus={servicesError ? 'error' : undefined}
        help={servicesError ? <LoadError label="Error loading services" error={servicesError} /> : undefined}
      >
        <SearchableSelect
          data-testid="service"
          value={formData.service}
          placeholder="Select A Service"
          disabled={submitting}
          loading={isLoadingServices}
          onChange={handleServiceChange}
        >
          {allowAllServices && (
            <Option key={ALL_SERVICES} value={ALL_SERVICES}>
              All Services
            </Option>
          )}
          {services.map(serviceName => (
            <Option key={serviceName} value={serviceName}>
              {serviceName}
            </Option>
          ))}
        </SearchableSelect>
      </FormItem>
      <FormItem
        label={
          <span>
            {useOtelTerms ? 'Span Name' : 'Operation'}{' '}
            <span className="SearchForm--labelCount">({spanNames.length})</span>{' '}
            <Tooltip
              placement="topLeft"
              title={
                `The list shows the ${useOtelTerms ? 'span names' : 'operations'} of the selected ` +
                'service. You can also type a name that is not in the list. This lets you filter ' +
                'by name when you search all services.'
              }
            >
              <IoHelp className="SearchForm--hintTrigger" />
            </Tooltip>
          </span>
        }
        validateStatus={spanNamesError ? 'error' : undefined}
        help={
          spanNamesError ? <LoadError label="Error loading operations" error={spanNamesError} /> : undefined
        }
      >
        <SearchableSelect
          data-testid="operation"
          value={formData.operation}
          disabled={submitting || noSelectedService}
          loading={isFetchingSpanNames}
          placeholder={useOtelTerms ? 'Select A Span Name' : 'Select An Operation'}
          allowCustomValue
          onChange={handleOperationChange}
        >
          <Option key={ALL_OPERATIONS} value={ALL_OPERATIONS}>
            {useOtelTerms ? 'All Span Names' : 'All Operations'}
          </Option>
          {spanNames.map(op => (
            <Option key={op} value={op}>
              {op}
            </Option>
          ))}
        </SearchableSelect>
      </FormItem>

      <FormItem
        label={
          <div>
            {useOtelTerms ? 'Attributes' : 'Tags'}{' '}
            <Tooltip
              placement="topLeft"
              styles={{ root: { maxWidth: 450 } }}
              title={
                <div>
                  <h3 key="title" className="SearchForm--tagsHintTitle">
                    Values should be in the{' '}
                    <a href="https://brandur.org/logfmt" rel="noopener noreferrer" target="_blank">
                      logfmt
                    </a>{' '}
                    format.
                  </h3>
                  <ul key="info" className="SearchForm--tagsHintInfo">
                    <li>Use space for AND conjunctions.</li>
                    <li>
                      Values containing whitespace or equal-sign &apos;=&apos; should be enclosed in quotes.
                    </li>
                    <li>
                      Elasticsearch/OpenSearch storage supports regex query, therefore{' '}
                      <a
                        href="https://lucene.apache.org/core/9_0_0/core/org/apache/lucene/util/automaton/RegExp.html"
                        rel="noopener noreferrer"
                        target="_blank"
                      >
                        reserved characters
                      </a>{' '}
                      need to be escaped for exact match queries.
                    </li>
                  </ul>
                  <p>Examples:</p>
                  <ul className="SearchForm--tagsHintInfo">
                    <li>
                      <code className="SearchForm--tagsHintEg">error=true</code>
                    </li>
                    <li>
                      <code className="SearchForm--tagsHintEg">
                        db.statement=&quot;select * from User&quot;
                      </code>
                    </li>
                    <li>
                      <code className="SearchForm--tagsHintEg">
                        http.url=&quot;http://0.0.0.0:8081/customer\\?customer=123&quot;
                      </code>
                      <div>
                        Note ^: when using Elasticsearch or OpenSearch storage the{' '}
                        <a
                          href="https://lucene.apache.org/core/9_0_0/core/org/apache/lucene/util/automaton/RegExp.html"
                          rel="noopener noreferrer"
                          target="_blank"
                        >
                          regex-reserved
                        </a>{' '}
                        character <code className="SearchForm--tagsHintEg">&quot;?&quot;</code> must be
                        escaped with <code className="SearchForm--tagsHintEg">&quot;\\?&quot;</code>.
                      </div>
                    </li>
                  </ul>
                </div>
              }
            >
              <IoHelp className="SearchForm--hintTrigger" />
            </Tooltip>
          </div>
        }
      >
        <Input
          name="tags"
          value={formData.tags}
          disabled={submitting}
          placeholder="http.status_code=200 error=true"
          onChange={e => handleChange({ tags: e.target.value })}
          allowClear
        />
      </FormItem>

      <div className="SearchForm--lookbackRow">
        <span className="SearchForm--lookbackLabel">Lookback</span>
        {searchAdjustEndTime && (
          <div className="SearchForm--adjustTime">
            <span className="SearchForm--adjustTimeLabel">Adjusted -{searchAdjustEndTime}</span>
            <Switch
              size="small"
              checked={adjustTimeEnabled}
              onChange={handleAdjustTimeToggle}
              disabled={submitting}
            />
            <Tooltip
              placement="topLeft"
              title={
                <div className="SearchForm--lookbackHint">
                  When enabled, search end time is adjusted back by {searchAdjustEndTime} to exclude very
                  recent traces that may still be receiving spans.
                </div>
              }
            >
              <IoHelp className="SearchForm--hintTrigger" />
            </Tooltip>
          </div>
        )}
      </div>
      <FormItem>
        <SearchableSelect
          data-testid="lookback"
          value={formData.lookback}
          disabled={submitting}
          onChange={(value: string) => handleChange({ lookback: value })}
        >
          {searchMaxLookback && optionsWithinMaxLookback(searchMaxLookback)}
          <Option value="custom">Custom Time Range</Option>
        </SearchableSelect>
      </FormItem>

      {selectedLookback === 'custom' && [
        <FormItem
          key="start"
          label={
            <div>
              Start Time{' '}
              <Tooltip placement="topLeft" title={`Times are expressed in ${tz}`}>
                <IoHelp className="SearchForm--hintTrigger" />
              </Tooltip>
            </div>
          }
        >
          <Row gutter={16}>
            <Col className="gutter-row" span={14}>
              <Input
                name="startDate"
                value={formData.startDate}
                disabled={submitting}
                type="date"
                placeholder="Start Date"
                onChange={e => handleChange({ startDate: e.target.value })}
              />
            </Col>

            <Col className="gutter-row" span={10}>
              <Input
                name="startDateTime"
                value={formData.startDateTime}
                disabled={submitting}
                type="time"
                onChange={e => handleChange({ startDateTime: e.target.value })}
              />
            </Col>
          </Row>
        </FormItem>,

        <FormItem
          key="end"
          validateStatus={timeRangeError ? 'error' : undefined}
          help={timeRangeError && <span id={TIME_RANGE_ERROR_ID}>{timeRangeError}</span>}
          label={
            <div>
              End Time{' '}
              <Tooltip placement="topLeft" title={`Times are expressed in ${tz}`}>
                <IoHelp className="SearchForm--hintTrigger" />
              </Tooltip>
            </div>
          }
        >
          <Row gutter={16}>
            <Col className="gutter-row" span={14}>
              <Input
                name="endDate"
                {...errorAriaProps(timeRangeError, TIME_RANGE_ERROR_ID)}
                value={formData.endDate}
                disabled={submitting}
                type="date"
                placeholder="End Date"
                onChange={e => handleChange({ endDate: e.target.value })}
              />
            </Col>

            <Col className="gutter-row" span={10}>
              <Input
                name="endDateTime"
                {...errorAriaProps(timeRangeError, TIME_RANGE_ERROR_ID)}
                value={formData.endDateTime}
                disabled={submitting}
                type="time"
                onChange={e => handleChange({ endDateTime: e.target.value })}
              />
            </Col>
          </Row>
        </FormItem>,
      ]}

      <Row gutter={16}>
        <Col className="gutter-row" span={12}>
          <FormItem label="Min Duration">
            <ValidatedFormField
              name="minDuration"
              value={formData.minDuration}
              disabled={submitting}
              validate={validateDurationFields}
              placeholder={placeholderDurationFields}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                handleChange({ minDuration: e.target.value })
              }
            />
          </FormItem>
        </Col>

        <Col className="gutter-row" span={12}>
          <FormItem
            label="Max Duration"
            validateStatus={durationRangeError ? 'error' : undefined}
            help={durationRangeError && <span id={DURATION_RANGE_ERROR_ID}>{durationRangeError}</span>}
          >
            <ValidatedFormField
              name="maxDuration"
              {...errorAriaProps(durationRangeError, DURATION_RANGE_ERROR_ID)}
              value={formData.maxDuration}
              disabled={submitting}
              validate={validateDurationFields}
              placeholder={placeholderDurationFields}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                handleChange({ maxDuration: e.target.value })
              }
            />
          </FormItem>
        </Col>
      </Row>

      <FormItem label="Limit Results">
        <Input
          name="resultsLimit"
          value={formData.resultsLimit}
          disabled={submitting}
          placeholder="Limit Results"
          type="number"
          min={1}
          max={searchConfig?.maxLimit}
          onChange={e => handleChange({ resultsLimit: e.target.value })}
        />
      </FormItem>

      <Button htmlType="button" className="SearchForm--reset" disabled={submitting} onClick={handleReset}>
        Reset
      </Button>
      <Button
        htmlType="submit"
        className="SearchForm--submit"
        disabled={
          submitting ||
          isOperationValidationPending ||
          noSelectedService ||
          invalid ||
          invalidDuration !== undefined ||
          durationRangeError !== undefined ||
          timeRangeError !== undefined
        }
        data-test={markers.SUBMIT_BTN}
      >
        Find Traces
      </Button>
    </Form>
  );
};

export function getSearchFormProps(search = '') {
  const {
    service,
    limit,
    start,
    end,
    operation,
    tag: tagParams,
    tags: logfmtTags,
    maxDuration,
    minDuration,
    traceID: traceIDParams,
  } = queryString.parse(search);

  const nowInMicroseconds = dayjs().valueOf() * 1000;
  const today = formatDate(nowInMicroseconds);
  const currentTime = formatTime(nowInMicroseconds);
  const lastSearch = store.getJSON<{ service?: string; operation?: string }>('lastSearch');
  let lastSearchService: string | undefined;
  let lastSearchOperation: string | undefined;

  if (lastSearch) {
    const { operation: lastOp, service: lastSvc } = lastSearch;
    if (lastSvc && lastSvc !== '-') {
      lastSearchService = lastSvc;
      // Only restore the persisted operation when the URL does not switch to a different service.
      const urlService = Array.isArray(service) ? service[0] : service;
      if (lastOp && lastOp !== '-' && (!urlService || urlService === lastSvc)) {
        lastSearchOperation = normalizeOperation(lastOp);
      }
    }
  }

  const { queryStartDate, queryStartDateTime, queryEndDate, queryEndDateTime } =
    convertQueryParamsToFormDates({
      start: start as string | undefined,
      end: end as string | undefined,
    });

  let tags: string | undefined;
  // continue to parse tagParams to remain backward compatible with older URLs
  // but, parse to logfmt format instead of the former "key:value|k2:v2"
  if (tagParams) {
    function convFormerTag(accum: Record<string, string>, value: string): boolean {
      const parts = value.split(':', 2);
      const key = parts[0];
      if (key) {
        accum[key] = parts[1] == null ? '' : parts[1];
        return true;
      }
      return false;
    }

    let data: Record<string, string> | null = null;
    if (Array.isArray(tagParams)) {
      data = tagParams
        .filter((str): str is string => !!str) // skip null, undefined, empty strings
        .reduce(
          (accum, str) => {
            convFormerTag(accum, str);
            return accum;
          },
          {} as Record<string, string>
        );
    } else if (typeof tagParams === 'string') {
      const target: Record<string, string> = {};
      data = convFormerTag(target, tagParams) ? target : null;
    }
    if (data) {
      try {
        tags = logfmtStringify(data);
      } catch {
        tags = 'Parse Error';
      }
    } else {
      tags = 'Parse Error';
    }
  }
  if (logfmtTags) {
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(logfmtTags as string);
      tags = logfmtStringify(data);
    } catch {
      tags = 'Parse Error';
    }
  }
  let traceIDs: string | undefined;
  if (traceIDParams) {
    traceIDs = traceIDParams instanceof Array ? traceIDParams.join(',') : (traceIDParams as string);
  }

  return {
    initialValues: {
      service: (service as string | undefined) || lastSearchService || '-',
      resultsLimit: (limit as string | undefined) || String(DEFAULT_LIMIT),
      lookback:
        lookbackFromUrl(search) ||
        asValidConfigLookback(getConfig().search?.defaultLookback) ||
        DEFAULT_LOOKBACK,
      startDate: queryStartDate || today,
      startDateTime: queryStartDateTime || '00:00',
      endDate: queryEndDate || today,
      endDateTime: queryEndDateTime || currentTime,
      // normalizeOperation maps the sentinel's former plain-word value, which bookmarked
      // URLs and stored last-searches still carry, onto the current one.
      operation: normalizeOperation(operation as string | undefined) || lastSearchOperation || ALL_OPERATIONS,
      tags,
      minDuration: (minDuration as string | undefined) || undefined,
      maxDuration: (maxDuration as string | undefined) || undefined,
      traceIDs: traceIDs || null,
    },
  };
}

function SearchFormWithLocation(props: Omit<ISearchFormImplProps, 'initialValues' | 'submitFormHandler'>) {
  const { search } = useLocation();
  return <SearchFormImpl {...props} {...getSearchFormProps(search)} submitFormHandler={submitForm} />;
}

export default SearchFormWithLocation;
