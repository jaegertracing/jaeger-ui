// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { Alert, Select, Spin, Tag } from 'antd';
import { skipToken, useQuery } from '@tanstack/react-query';

import { jaegerClient } from '../../../api/v3/client';
import { ALL_OPERATIONS, DEFAULT_LIMIT, DEFAULT_LOOKBACK } from '../../../constants/search-form';
import { useServices, useSpanNames } from '../../../hooks/useTraceDiscovery';
import type { SearchQuery } from '../../../types/search';
import type { TraceSummary } from '../../../types/trace-summary';
import getConfig from '../../../utils/config/get-config';
import { formatDurationCompact, formatRelativeTime } from '../../../utils/date';
import { localeStringComparator } from '../../../utils/sort';
import { lookbackToTimestamp } from '../../../utils/time-range-options';
import SearchableSelect from '../../common/SearchableSelect';

import './BrowseRecentTraces.css';

interface IBrowseRecentTracesProps {
  isOpen: boolean;
  selectTrace: (traceID: string) => void;
}

const getPopupContainer = (triggerNode: HTMLElement) => triggerNode.parentElement ?? document.body;

function getTraceLabel(trace: TraceSummary): string {
  return trace.traceName || trace.rootOperationName || trace.rootServiceName || trace.traceID;
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

const BrowseRecentTraces: React.FC<IBrowseRecentTracesProps> = ({ isOpen, selectTrace }) => {
  const serviceSelectId = React.useId();
  const operationSelectId = React.useId();

  const [selectedService, setSelectedService] = React.useState<string | undefined>(undefined);
  const [selectedOperation, setSelectedOperation] = React.useState<string>(ALL_OPERATIONS);

  const { data: services = [], isLoading: isLoadingServices, error: servicesError } = useServices();

  const {
    data: operationsData,
    isLoading: isLoadingOperations,
    error: operationsError,
  } = useSpanNames(selectedService ?? null);

  const operations = React.useMemo(
    () => Array.from(new Set((operationsData ?? []).map(op => op.name))).sort(localeStringComparator),
    [operationsData]
  );

  // Use a dedicated query key instead of useSearchTraces so browsing here does not
  // evict or overwrite the Search page's single-slot traceSummaries cache entry.
  const {
    data: traces = [],
    isLoading: isLoadingTraces,
    isFetching: isFetchingTraces,
    isStale: isTracesStale,
    error: tracesError,
    refetch: refetchTraces,
  } = useQuery({
    queryKey: ['traceDiffRecentTraces', selectedService, selectedOperation] as const,
    queryFn: selectedService
      ? () => {
          const now = new Date();
          const query: SearchQuery = {
            service: selectedService,
            operation: selectedOperation !== ALL_OPERATIONS ? selectedOperation : undefined,
            start: String(lookbackToTimestamp(DEFAULT_LOOKBACK, now)),
            end: String(now.valueOf() * 1000),
            lookback: DEFAULT_LOOKBACK,
            limit: DEFAULT_LIMIT,
          };
          return jaegerClient.fetchTraceSummaries(query);
        }
      : skipToken,
    staleTime: 60 * 1000,
    select: (data: TraceSummary[]) => [...data].sort((a, b) => b.startTime - a.startTime),
  });

  const prevIsOpenRef = React.useRef(isOpen);

  React.useEffect(() => {
    const wasOpen = prevIsOpenRef.current;
    prevIsOpenRef.current = isOpen;

    if (!wasOpen && isOpen && selectedService && isTracesStale && !isFetchingTraces) {
      void refetchTraces();
    }
  }, [isOpen, selectedService, isTracesStale, isFetchingTraces, refetchTraces]);

  const handleServiceChange = React.useCallback((value: string | undefined) => {
    setSelectedService(value);
    setSelectedOperation(ALL_OPERATIONS);
  }, []);

  const handleOperationChange = React.useCallback((value: string) => {
    setSelectedOperation(value);
  }, []);

  const traceIdDisplayLength = getConfig().traceIdDisplayLength || 7;

  return (
    <section className="BrowseRecentTraces" aria-label="Browse Recent Traces">
      <div className="BrowseRecentTraces--header">
        <h3 className="BrowseRecentTraces--title">Browse Recent Traces</h3>
        <span className="BrowseRecentTraces--hint">
          Last {DEFAULT_LOOKBACK} &middot; Up to {DEFAULT_LIMIT} traces
        </span>
      </div>

      <div className="BrowseRecentTraces--controls">
        <div className="BrowseRecentTraces--field">
          <label className="BrowseRecentTraces--label" htmlFor={serviceSelectId}>
            Service
          </label>
          <SearchableSelect
            id={serviceSelectId}
            data-testid="browse-recent-service"
            className="BrowseRecentTraces--select"
            placeholder="Select a service"
            value={selectedService}
            loading={isLoadingServices}
            allowClear
            getPopupContainer={getPopupContainer}
            onChange={handleServiceChange}
          >
            {services.map(service => (
              <Select.Option key={service} value={service}>
                {service}
              </Select.Option>
            ))}
          </SearchableSelect>
        </div>

        <div className="BrowseRecentTraces--field">
          <label className="BrowseRecentTraces--label" htmlFor={operationSelectId}>
            Operation
          </label>
          <SearchableSelect
            id={operationSelectId}
            data-testid="browse-recent-operation"
            className="BrowseRecentTraces--select"
            placeholder="All Operations"
            value={selectedOperation}
            disabled={!selectedService}
            loading={isLoadingOperations}
            getPopupContainer={getPopupContainer}
            onChange={handleOperationChange}
          >
            <Select.Option key={ALL_OPERATIONS} value={ALL_OPERATIONS}>
              All Operations
            </Select.Option>
            {operations.map(operation => (
              <Select.Option key={operation} value={operation}>
                {operation}
              </Select.Option>
            ))}
          </SearchableSelect>
        </div>
      </div>

      {servicesError && (
        <Alert
          type="error"
          showIcon
          className="BrowseRecentTraces--alert"
          title={getErrorMessage(servicesError, 'Failed to load services')}
        />
      )}

      {operationsError && (
        <Alert
          type="error"
          showIcon
          className="BrowseRecentTraces--alert"
          title={getErrorMessage(operationsError, 'Failed to load operations')}
        />
      )}

      <div className="BrowseRecentTraces--results">
        {!selectedService ? (
          <div className="BrowseRecentTraces--state">Select a service to browse recent traces.</div>
        ) : isLoadingTraces ? (
          <div className="BrowseRecentTraces--state">
            <Spin size="small" />
            <span>Loading recent traces...</span>
          </div>
        ) : tracesError ? (
          <div className="BrowseRecentTraces--resultsError">
            <Alert
              type="error"
              showIcon
              title={getErrorMessage(tracesError, 'Failed to load recent traces')}
            />
          </div>
        ) : traces.length === 0 ? (
          <div className="BrowseRecentTraces--state">No recent traces found</div>
        ) : (
          <ul className="BrowseRecentTraces--list">
            {traces.map(trace => {
              const label = getTraceLabel(trace);
              const errorCount = trace.errorSpanCount ?? 0;
              return (
                <li key={trace.traceID} className="BrowseRecentTraces--listItem">
                  <button
                    type="button"
                    className="BrowseRecentTraces--row"
                    onClick={() => selectTrace(trace.traceID)}
                  >
                    <span className="BrowseRecentTraces--traceId" title={trace.traceID}>
                      {trace.traceID.slice(0, traceIdDisplayLength)}
                    </span>
                    <span className="BrowseRecentTraces--traceName" title={label}>
                      {label}
                    </span>
                    <span className="BrowseRecentTraces--duration">
                      {formatDurationCompact(trace.duration)}
                    </span>
                    <span className="BrowseRecentTraces--timestamp">
                      {trace.startTime > 0 ? formatRelativeTime(trace.startTime) : 'Unknown'}
                    </span>
                    <span className="BrowseRecentTraces--errorSlot">
                      {errorCount > 0 && (
                        <Tag variant="outlined" className="BrowseRecentTraces--errorBadge">
                          {errorCount === 1 ? '1 error' : `${errorCount} errors`}
                        </Tag>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
};

export default React.memo(BrowseRecentTraces);
