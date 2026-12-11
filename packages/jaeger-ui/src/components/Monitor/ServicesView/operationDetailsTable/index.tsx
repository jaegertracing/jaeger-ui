// Copyright (c) 2021 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React, { useState, useMemo, useCallback } from 'react';
import isEqual from 'lodash/isEqual';
import isArray from 'lodash/isArray';
import dayjs from 'dayjs';
import { Table, Progress, Button, Tooltip, Col, TablePaginationConfig } from 'antd';
import { IoInformationCircleOutline } from 'react-icons/io5';
import REDGraph from './opsGraph';
import LoadingIndicator from '../../../common/LoadingIndicator';
import { ServiceOpsMetrics } from '../../../../types/metrics';
import type { OperationMetricsResult } from '../useMetricsQuery';
import prefixUrl from '../../../../utils/prefix-url';

import './index.css';
import { convertTimeUnitToShortTerm, convertToTimeUnit, getSuitableTimeUnit } from '../../../../utils/date';
import { trackSortOperations, trackViewTraces } from './index.track';

type TProps = {
  data: ServiceOpsMetrics[] | undefined;
  error: OperationMetricsResult['opsError'];
  loading: boolean | undefined;
  endTime: number;
  lookback: number;
  serviceName: string;
};

type TSortingState = {
  columnKey?: React.Key;
  order?: string | null;
};

const tableTitles = new Map([
  ['name', 'Name'],
  ['latency', 'P95 Latency'],
  ['requests', 'Request rate'],
  ['errRates', 'Error rate'],
  ['impact', 'Impact'],
]);

function formatValue(value: number) {
  // A zero error rate is a real value: the backend reports 0 for a service with
  // calls but no errors, and "< 0.1" reads as a few errors. Only values above
  // zero are rounded down.
  if (value > 0 && value < 0.1) {
    return `< 0.1`;
  }

  // Round to two decimal places, so an average like 0.44999999999999996 reads 0.45
  return String(Number(value.toFixed(2)));
}

function formatTimeValue(value: number) {
  const timeUnit = getSuitableTimeUnit(value);
  const rounded = Number(convertToTimeUnit(value, timeUnit).toFixed(2));
  // Rounding can reach the next unit: 999.996μs rounds to 1000μs and 999.996ms to 1000ms.
  // Pick the unit again for the rounded value, so those read 1ms and 1s.
  const roundedMicroseconds =
    timeUnit === 'microseconds' ? rounded : dayjs.duration(rounded, timeUnit).asMilliseconds() * 1000;
  const roundedTimeUnit = getSuitableTimeUnit(roundedMicroseconds);

  const formattedTime = formatValue(convertToTimeUnit(roundedMicroseconds, roundedTimeUnit));
  return `${formattedTime}${convertTimeUnitToShortTerm(roundedTimeUnit)}`;
}

const OperationTableDetails: React.FC<TProps> = ({
  data,
  error,
  loading,
  endTime,
  lookback,
  serviceName,
}) => {
  const [hoveredRowKey, setHoveredRowKey] = useState<number>(-1);
  const [tableSorting, setTableSorting] = useState<TSortingState[]>([
    {
      order: 'descend',
      columnKey: 'impact',
    },
  ]);

  const handleRowMouseEnter = useCallback((event: React.MouseEvent<HTMLElement>) => {
    setHoveredRowKey(parseInt(event.currentTarget.getAttribute('data-row-key')!, 10));
  }, []);

  const handleRowMouseLeave = useCallback(() => {
    setHoveredRowKey(-1);
  }, []);

  const handleTableChange = useCallback(
    (_pagination: TablePaginationConfig, _filters: Record<string, unknown>, sorter: unknown) => {
      const activeSorters = isArray(sorter) ? sorter : [sorter];
      if (!isEqual(activeSorters, tableSorting)) {
        const lastColumn = activeSorters[activeSorters.length - 1] ?? tableSorting[tableSorting.length - 1];
        const lastColumnKey = lastColumn.columnKey as string;
        const clickedColumn = tableTitles.get(lastColumnKey);

        if (clickedColumn) {
          trackSortOperations(clickedColumn);
        }
        setTableSorting(activeSorters);
      }
    },
    [tableSorting]
  );

  const columnConfig = useMemo(
    () => [
      {
        title: tableTitles.get('name'),
        className: 'header-item',
        dataIndex: 'name',
        key: 'name',
        sorter: (a: ServiceOpsMetrics, b: ServiceOpsMetrics) => a.name.localeCompare(b.name),
      },
      {
        title: tableTitles.get('latency'),
        className: 'header-item',
        dataIndex: 'latency',
        key: 'latency',
        sorter: (a: ServiceOpsMetrics, b: ServiceOpsMetrics) => a.latency - b.latency,
        render: (value: ServiceOpsMetrics['latency'], row: ServiceOpsMetrics) => (
          <div className="column-container">
            <REDGraph
              dataPoints={row.dataPoints.service_operation_latencies}
              color="#869ADD"
              error={error.opsLatencies}
            />
            <div className="table-graph-avg">
              {row.dataPoints.service_operation_latencies.length > 0 ? formatTimeValue(value * 1000) : ''}
            </div>
          </div>
        ),
      },
      {
        title: tableTitles.get('requests'),
        className: 'header-item',
        dataIndex: 'requests',
        key: 'requests',
        sorter: (a: ServiceOpsMetrics, b: ServiceOpsMetrics) => a.requests - b.requests,
        render: (value: ServiceOpsMetrics['requests'], row: ServiceOpsMetrics) => (
          <div className="column-container">
            <REDGraph
              dataPoints={row.dataPoints.service_operation_call_rate}
              color="#4795BA"
              error={error.opsCalls}
            />
            <div className="table-graph-avg">
              {row.dataPoints.service_operation_call_rate.length > 0 ? `${formatValue(value)} req/s` : ''}
            </div>
          </div>
        ),
      },
      {
        title: tableTitles.get('errRates'),
        className: 'header-item',
        dataIndex: 'errRates',
        key: 'errRates',
        sorter: (a: ServiceOpsMetrics, b: ServiceOpsMetrics) => a.errRates - b.errRates,
        render: (value: ServiceOpsMetrics['errRates'], row: ServiceOpsMetrics) => (
          <div className="column-container">
            <REDGraph
              dataPoints={row.dataPoints.service_operation_error_rate}
              color="#CD513A"
              yDomain={[0, 1]}
              error={error.opsErrors}
            />
            <div className="table-graph-avg">
              {row.dataPoints.service_operation_error_rate.length > 0 ? `${formatValue(value * 100)}%` : ''}
            </div>
          </div>
        ),
      },
      {
        title: (
          <div style={{ paddingTop: 1 }}>
            <span style={{ float: 'left', color: '#459798' }}>
              {tableTitles.get('impact')} &nbsp;
              <Tooltip
                classNames={{ root: 'impact-tooltip' }}
                placement="top"
                title="The result of multiplying avg. duration and requests per minute, showing the most used and slowest endpoints"
              >
                <IoInformationCircleOutline />
              </Tooltip>
            </span>
          </div>
        ),
        className: 'header-item',
        dataIndex: 'impact',
        key: 'impact',
        defaultSortOrder: 'descend' as 'ascend' | 'descend' | undefined,
        sorter: (a: ServiceOpsMetrics, b: ServiceOpsMetrics) => a.impact - b.impact,
        render: (value: ServiceOpsMetrics['impact'], row: ServiceOpsMetrics) => {
          let viewTraceButton = null;
          if (hoveredRowKey === row.key) {
            viewTraceButton = (
              <Button
                href={prefixUrl(
                  `/search?end=${endTime}000&limit=20&lookback=${
                    lookback / (3600 * 1000)
                  }h&maxDuration&minDuration&operation=${encodeURIComponent(
                    row.name
                  )}&service=${serviceName}&start=${endTime - lookback}000`
                )}
                target="blank"
                onClick={() => trackViewTraces(row.name)}
              >
                View traces
              </Button>
            );
          }

          return (
            <div className="column-container">
              <Progress
                className="impact"
                percent={value * 100}
                strokeLinecap="square"
                strokeColor="#459798"
                showInfo={false}
              />
              <div className="view-trace-button">{viewTraceButton}</div>
            </div>
          );
        },
      },
    ],
    [error, hoveredRowKey, endTime, lookback, serviceName]
  );

  if (loading) {
    return <LoadingIndicator centered />;
  }

  if (error.opsCalls && error.opsErrors && error.opsLatencies) {
    return <div className="ops-table-error-placeholder">Couldn’t fetch data</div>;
  }

  return (
    <Col span={24}>
      <Table
        rowClassName={row => (hoveredRowKey === row.key ? 'table-row table-row--hovered' : 'table-row')}
        columns={columnConfig}
        dataSource={data}
        pagination={{ defaultPageSize: 20, showSizeChanger: true, pageSizeOptions: ['20', '50', '100'] }}
        onRow={() => ({
          onMouseEnter: handleRowMouseEnter,
          onMouseLeave: handleRowMouseLeave,
        })}
        onChange={handleTableChange}
      />
    </Col>
  );
};

export default OperationTableDetails;
