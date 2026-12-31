// Copyright (c) 2026 The Jaeger Authors.
// Copyright (c) 2018 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import { useMemo, useState } from 'react';
import { Table, Button, Select, Form, Tooltip } from 'antd';
import { ColumnProps } from 'antd/es/table';
import './index.css';
import { TNil } from '../../../types';
import { IOtelSpan, IOtelTrace } from '../../../types/otel';
import RelativeBar from '../../common/RelativeBar';
import { formatDisplayTime, formatDuration, formatDurationCompact } from '../../../utils/date';
import prefixUrl from '../../../utils/prefix-url';
import { getTargetEmptyOrBlank } from '../../../utils/config/get-target';
import SearchableSelect from '../../common/SearchableSelect';
import { stringifyAttributeValue } from '../../../utils/filter-spans';

type FilterType = 'serviceName' | 'operationName';

type Props = {
  trace: IOtelTrace;
  uiFindVertexKeys: Set<string> | TNil;
  uiFind: string | null | undefined;
  useOtelTerms: boolean;
};

// Orders missing values first, then numbers by value, then other text. localeCompare's
// numeric collation alone compares digit runs, which misorders negatives and decimals.
function compareAttributeText(a: string, b: string): number {
  const rank = (text: string) => (text.trim() === '' ? 0 : Number.isNaN(Number(text)) ? 2 : 1);
  const rankA = rank(a);
  const rankB = rank(b);
  if (rankA !== rankB) return rankA - rankB;
  if (rankA === 1) {
    if (Number(a) !== Number(b)) return Number(a) < Number(b) ? -1 : 1;
    // Values that are equal as Numbers: integers go first, in exact signed order, so that
    // large ones stay apart and the ordering stays consistent with other numeric formats.
    const toInteger = (text: string) => {
      const match = /^\s*([+-]?\d+)(\.0*)?\s*$/.exec(text);
      return match ? BigInt(match[1]) : null;
    };
    const intA = toInteger(a);
    const intB = toInteger(b);
    if ((intA === null) !== (intB === null)) return intA === null ? 1 : -1;
    if (intA !== null && intB !== null && intA !== intB) return intA < intB ? -1 : 1;
  }
  return a.localeCompare(b, undefined, { numeric: true });
}

export default function TraceSpanView(props: Props) {
  const [filters, setFilters] = useState<Record<FilterType, string[]>>({
    serviceName: [],
    operationName: [],
  });

  const [attributeColumns, setAttributeColumns] = useState<string[]>([]);

  const { serviceNamesList, operationNamesList, serviceToOperationsMap, maxDuration, attributeKeys } =
    useMemo(() => {
      const serviceNamesSet = new Set<string>();
      const operationNamesSet = new Set<string>();
      const serviceToOperationsMap = new Map<string, Set<string>>();
      const attributeKeysSet = new Set<string>();

      for (const span of props.trace.spans) {
        const serviceName = span.resource.serviceName;
        for (const key of span.attributes.keys()) {
          attributeKeysSet.add(key);
        }
        serviceNamesSet.add(serviceName);
        operationNamesSet.add(span.name);

        if (!serviceToOperationsMap.has(serviceName)) {
          serviceToOperationsMap.set(serviceName, new Set<string>());
        }
        serviceToOperationsMap.get(serviceName)!.add(span.name);
      }

      // Sort alphabetically for better UX
      const serviceNamesList = [...serviceNamesSet].sort();
      const operationNamesList = [...operationNamesSet].sort();

      // Convert operation sets to sorted arrays
      const sortedServiceToOperationsMap = new Map<string, string[]>();
      serviceToOperationsMap.forEach((operations, serviceName) => {
        sortedServiceToOperationsMap.set(serviceName, [...operations].sort());
      });

      // Compute max duration once for the entire trace
      let maxDuration = 1;
      for (const span of props.trace.spans) {
        if (span.duration > maxDuration) {
          maxDuration = span.duration;
        }
      }

      return {
        serviceNamesList,
        operationNamesList,
        serviceToOperationsMap: sortedServiceToOperationsMap,
        maxDuration,
        attributeKeys: [...attributeKeysSet].sort(),
      };
    }, [props.trace.spans]);

  const filteredData = useMemo(() => {
    if (filters.serviceName.length === 0 && filters.operationName.length === 0) {
      return props.trace.spans;
    }

    // Build set lookups once so each span costs O(1) per filter instead of scanning the arrays
    const serviceNameFilter = new Set(filters.serviceName);
    const operationNameFilter = new Set(filters.operationName);

    // Filter spans: a span passes if it matches all active filters
    return props.trace.spans.filter(span => {
      if (serviceNameFilter.size > 0 && !serviceNameFilter.has(span.resource.serviceName)) {
        return false;
      }

      // Check operationName filter (if active)
      if (operationNameFilter.size > 0 && !operationNameFilter.has(span.name)) {
        return false;
      }
      return true;
    });
  }, [props.trace.spans, filters]);

  function handleResetFilter() {
    setFilters({ serviceName: [], operationName: [] });
  }

  function uniqueOperationNameOptions() {
    let filteredOpNames: string[];
    if (filters.serviceName.length > 0) {
      filteredOpNames = filters.serviceName.flatMap(svc => serviceToOperationsMap.get(svc) || []);
    } else {
      filteredOpNames = operationNamesList;
    }
    return [...new Set(filteredOpNames)]; // take distinct values
  }

  function onFilteredChangeCustom(selectedValues: string[], filterType: FilterType) {
    // Update the filter state
    setFilters(prevFilters => ({
      ...prevFilters,
      [filterType]: selectedValues,
    }));
  }

  function attributeText(span: IOtelSpan, key: string): string {
    const value = span.attributes.getValue(key);
    return value === undefined ? '' : stringifyAttributeValue(value);
  }

  // Only keep columns whose key exists in this trace, so a stale selection
  // (e.g. after navigating to another trace) does not render empty columns.
  const attributeKeySet = new Set(attributeKeys);
  const visibleAttributeColumns = attributeColumns.filter(key => attributeKeySet.has(key));

  const columns: ColumnProps<IOtelSpan>[] = [
    {
      title: 'Service Name',
      width: '25%',
      sorter: (a, b) => a.resource.serviceName.localeCompare(b.resource.serviceName),
      render: (_, span) => span.resource.serviceName,
    },
    {
      title: props.useOtelTerms ? 'Span Name' : 'Operation',
      width: '25%',
      sorter: (a, b) => a.name.localeCompare(b.name),
      render: (_, span) => span.name,
    },
    {
      title: 'Span ID',
      sorter: (a, b) => a.spanID.localeCompare(b.spanID),
      render: (_, span) => {
        return (
          <a
            href={prefixUrl(`/trace/${span.traceID}?uiFind=${span.spanID}`)}
            target={getTargetEmptyOrBlank()}
            rel="noopener noreferrer"
            className="span-id-cell"
          >
            {span.spanID}
          </a>
        );
      },
    },
    {
      title: 'Duration',
      sorter: (a, b) => a.duration - b.duration,
      render: (_, span) => {
        const preciseValue = formatDuration(span.duration);
        const compactValue = formatDurationCompact(span.duration);

        return (
          <Tooltip title={preciseValue}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
              }}
            >
              <RelativeBar value={span.duration} maxValue={maxDuration} />
              <div
                style={{
                  whiteSpace: 'nowrap',
                  minWidth: '60px',
                  textAlign: 'right',
                  fontFamily: 'monospace',
                  fontSize: '12px',
                }}
              >
                {compactValue}
              </div>
            </div>
          </Tooltip>
        );
      },
    },
    {
      title: 'Start Time',
      sorter: (a, b) => a.startTime - b.startTime,
      render: (_, span) => {
        const preciseValue = formatDuration(span.relativeStartTime);
        const compactValue = formatDurationCompact(span.relativeStartTime);

        return (
          <Tooltip title={`${formatDisplayTime(span.startTime, 'DD MMM YYYY hh:mm:ss A')} (${preciseValue})`}>
            <span style={{ fontFamily: 'monospace', fontSize: '12px', display: 'block', textAlign: 'right' }}>
              {compactValue}
            </span>
          </Tooltip>
        );
      },
    },
    ...visibleAttributeColumns.map((key): ColumnProps<IOtelSpan> => ({
      key: `attribute:${key}`,
      title: key,
      className: 'span-attribute-column',
      sorter: (a, b) => compareAttributeText(attributeText(a, key), attributeText(b, key)),
      render: (_, span) => attributeText(span, key),
    })),
  ];

  return (
    <div>
      <h3 className="title--TraceSpanView"> Trace Tabular View</h3>
      <div
        className="TraceSpanView--filters"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '16px',
          marginTop: '8px',
          paddingLeft: '8px',
          paddingRight: '8px',
        }}
      >
        <Form.Item
          label="Service Name"
          labelCol={{ flex: '0 0 auto' }}
          wrapperCol={{ flex: '1 1 auto' }}
          style={{ flex: '1 1 300px', maxWidth: '400px', marginBottom: 0 }}
          className="serviceNameDD"
        >
          <SearchableSelect
            allowClear
            mode="multiple"
            style={{ width: '100%' }}
            maxTagCount={4}
            value={filters.serviceName}
            maxTagPlaceholder={`+ ${filters.serviceName.length - 4} Selected`}
            placeholder="Select Service"
            onChange={(entry: string[]) => {
              onFilteredChangeCustom(entry, 'serviceName');
            }}
            data-testid="select-service"
          >
            {serviceNamesList.map(name => {
              return (
                <Select.Option value={name} key={name}>
                  {name}{' '}
                </Select.Option>
              );
            })}
          </SearchableSelect>
        </Form.Item>

        <Form.Item
          label={props.useOtelTerms ? 'Span Name' : 'Operation Name'}
          labelCol={{ flex: '0 0 auto' }}
          wrapperCol={{ flex: '1 1 auto' }}
          style={{ flex: '1 1 300px', maxWidth: '400px', marginBottom: 0 }}
          className="operationNameDD"
        >
          <SearchableSelect
            allowClear
            mode="multiple"
            style={{ width: '100%' }}
            maxTagCount={4}
            value={filters.operationName}
            maxTagPlaceholder={`+ ${filters.operationName.length - 4} Selected`}
            placeholder={props.useOtelTerms ? 'Select Span Name' : 'Select Operation'}
            onChange={(entry: string[]) => {
              onFilteredChangeCustom(entry, 'operationName');
            }}
            data-testid="select-operation"
          >
            {uniqueOperationNameOptions().map((name: string) => {
              return (
                <Select.Option value={name} key={name}>
                  {name}{' '}
                </Select.Option>
              );
            })}
          </SearchableSelect>
        </Form.Item>
        <Form.Item
          label="Columns"
          labelCol={{ flex: '0 0 auto' }}
          wrapperCol={{ flex: '1 1 auto' }}
          style={{ flex: '1 1 300px', maxWidth: '400px', marginBottom: 0 }}
          className="attributeColumnsDD"
        >
          <SearchableSelect
            allowClear
            mode="multiple"
            style={{ width: '100%' }}
            maxTagCount={2}
            value={visibleAttributeColumns}
            maxTagPlaceholder={`+ ${visibleAttributeColumns.length - 2} Selected`}
            placeholder="Add attribute columns"
            onChange={(entry: string[]) => setAttributeColumns(entry)}
            data-testid="select-columns"
          >
            {attributeKeys.map(key => (
              <Select.Option value={key} key={key}>
                {key}{' '}
              </Select.Option>
            ))}
          </SearchableSelect>
        </Form.Item>
        <Form.Item className="reset-filter" style={{ flex: '0 0 auto', marginBottom: 0 }}>
          <Button htmlType="button" onClick={handleResetFilter}>
            Reset Filters
          </Button>
        </Form.Item>
      </div>
      <Table
        className="span-table span-view-table"
        columns={columns}
        dataSource={filteredData}
        pagination={{
          total: filteredData.length,
          pageSizeOptions: ['10', '20', '50', '100'],
          showSizeChanger: true,
          showQuickJumper: true,
        }}
        rowKey="spanID"
        rowClassName={span => (props.uiFindVertexKeys?.has(span.spanID) ? 'is-search-match' : '')}
      />
    </div>
  );
}
