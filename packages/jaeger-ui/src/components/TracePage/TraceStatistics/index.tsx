// Copyright (c) 2020 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React, { useMemo, useState } from 'react';
import './index.css';
import { Table } from 'antd';
import { ColumnProps } from 'antd/es/table';
import { IOtelSpan, IOtelTrace } from '../../../types/otel';
import TraceStatisticsHeader from './TraceStatisticsHeader';
import { ITableSpan } from './types';
import { TNil } from '../../../types';
import PopupSQL from './PopupSql';
import { getAttributeValueFromSpan, getServiceName, isSpanFieldGrouping } from './tableValues';

type Props = {
  trace: IOtelTrace;
  findMatchesIDs: Set<string> | TNil;
  uiFind: string | null | undefined;
  useOtelTerms: boolean;
};

export interface IMatchedStatisticsGroups {
  matchedGroups: Set<string>;
  matchedWithoutGroup: boolean;
  matchedSubgroups: Map<string, Set<string>>;
  matchedWithoutSubgroups: Set<string>;
}

const columnsArray: {
  title: string;
  attribute: keyof ITableSpan;
  suffix: string;
  titleDescription?: string;
}[] = [
  {
    title: 'Group',
    attribute: 'name',
    suffix: '',
  },
  {
    title: 'Count',
    attribute: 'count',
    suffix: '',
    titleDescription: 'Number of spans',
  },
  {
    title: 'Total',
    attribute: 'total',
    suffix: 'ms',
    titleDescription: 'Total duration of all spans',
  },
  {
    title: 'Avg',
    attribute: 'avg',
    suffix: 'ms',
    titleDescription: 'Average duration of all spans',
  },
  {
    title: 'Min',
    attribute: 'min',
    suffix: 'ms',
    titleDescription: 'Minimum duration across all spans',
  },
  {
    title: 'Max',
    attribute: 'max',
    suffix: 'ms',
    titleDescription: 'Maximum duration across all spans',
  },
  {
    title: 'ST Total',
    attribute: 'selfTotal',
    suffix: 'ms',
    titleDescription: 'Sum of Self Time (time spent in a span when it was not waiting on children)',
  },
  {
    title: 'ST Avg',
    attribute: 'selfAvg',
    suffix: 'ms',
    titleDescription: 'Average Self Time (time spent in a span when it was not waiting on children)',
  },
  {
    title: 'ST Min',
    attribute: 'selfMin',
    suffix: 'ms',
    titleDescription: 'Minimum Self Time (time spent in a span when it was not waiting on children)',
  },
  {
    title: 'ST Max',
    attribute: 'selfMax',
    suffix: 'ms',
    titleDescription: 'Maximum Self Time (time spent in a span when it was not waiting on children)',
  },
  {
    title: 'ST in Duration',
    attribute: 'percent',
    suffix: '%',
    titleDescription: 'Percentage of ST Total vs. Total',
  },
];

const YELLOW_SEARCH_COLOR = 'rgb(255,243,215)';
const DEFAULT_GRAY_COLOR = 'rgb(248,248,248)';

const EMPTY_MATCHED_GROUPS: IMatchedStatisticsGroups = {
  matchedGroups: new Set(),
  matchedWithoutGroup: false,
  matchedSubgroups: new Map(),
  matchedWithoutSubgroups: new Set(),
};

function addMatchedSpan(
  span: IOtelSpan,
  groupBy: string,
  subGroupBy: string | null,
  useOtelTerms: boolean,
  matchedGroups: Set<string>,
  matchedSubgroups: Map<string, Set<string>>,
  matchedWithoutSubgroups: Set<string>
): boolean {
  const groupValue = getAttributeValueFromSpan(groupBy, span, useOtelTerms);
  if (!groupValue) {
    return !isSpanFieldGrouping(groupBy, useOtelTerms);
  }

  matchedGroups.add(groupValue);

  if (subGroupBy && subGroupBy !== 'Reset') {
    const subGroupValue = getAttributeValueFromSpan(subGroupBy, span, useOtelTerms);
    if (subGroupValue) {
      let children = matchedSubgroups.get(groupValue);
      if (!children) {
        children = new Set<string>();
        matchedSubgroups.set(groupValue, children);
      }
      children.add(subGroupValue);
    } else if (!isSpanFieldGrouping(subGroupBy, useOtelTerms) && !span.attributes.has(subGroupBy)) {
      matchedWithoutSubgroups.add(groupValue);
    }
  }

  return false;
}

/**
 * Derives the exact top-level and sub-group identities touched by `matchedSpanIDs`
 * using the same grouping extraction as `tableValues.ts`.
 */
export function deriveMatchedGroups(
  trace: IOtelTrace,
  matchedSpanIDs: ReadonlySet<string> | TNil,
  groupBy: string,
  subGroupBy: string | null,
  useOtelTerms: boolean
): IMatchedStatisticsGroups {
  if (!matchedSpanIDs || matchedSpanIDs.size === 0 || trace.spans.length === 0) {
    return EMPTY_MATCHED_GROUPS;
  }

  const matchedGroups = new Set<string>();
  let matchedWithoutGroup = false;
  const matchedSubgroups = new Map<string, Set<string>>();
  const matchedWithoutSubgroups = new Set<string>();

  if (trace.spanMap && matchedSpanIDs.size < trace.spans.length) {
    for (const spanID of matchedSpanIDs) {
      const span = trace.spanMap.get(spanID);
      if (
        span &&
        addMatchedSpan(
          span,
          groupBy,
          subGroupBy,
          useOtelTerms,
          matchedGroups,
          matchedSubgroups,
          matchedWithoutSubgroups
        )
      ) {
        matchedWithoutGroup = true;
      }
    }
  } else {
    for (let i = 0; i < trace.spans.length; i++) {
      const span = trace.spans[i];
      if (
        matchedSpanIDs.has(span.spanID) &&
        addMatchedSpan(
          span,
          groupBy,
          subGroupBy,
          useOtelTerms,
          matchedGroups,
          matchedSubgroups,
          matchedWithoutSubgroups
        )
      ) {
        matchedWithoutGroup = true;
      }
    }
  }

  return {
    matchedGroups,
    matchedWithoutGroup,
    matchedSubgroups,
    matchedWithoutSubgroups,
  };
}

function isRowMatched(row: ITableSpan, matched: IMatchedStatisticsGroups): boolean {
  if (!row.isDetail) {
    return row.hasSubgroupValue ? matched.matchedGroups.has(row.name) : matched.matchedWithoutGroup;
  }
  return row.hasSubgroupValue
    ? (matched.matchedSubgroups.get(row.parentElement)?.has(row.name) ?? false)
    : matched.matchedWithoutSubgroups.has(row.parentElement);
}

/**
 * Colors found entries in the table.
 */
export const searchInTable = (
  allTableSpans: ITableSpan[],
  matched: IMatchedStatisticsGroups
): ITableSpan[] => {
  return allTableSpans.map(row => {
    let searchColor: string;
    if (isRowMatched(row, matched)) {
      searchColor = YELLOW_SEARCH_COLOR;
    } else if (!row.isDetail && row.hasSubgroupValue) {
      searchColor = 'transparent';
    } else {
      searchColor = DEFAULT_GRAY_COLOR;
    }
    return row.searchColor === searchColor ? row : { ...row, searchColor };
  });
};

/**
 * Pre-process the table data into groups and sub-groups
 */
const groupAndSubgroupSpanData = (tableValue: ITableSpan[]): ITableSpan[] => {
  const withDetail: ITableSpan[] = [];
  const withoutDetail: ITableSpan[] = [];
  for (let i = 0; i < tableValue.length; i++) {
    const val = tableValue[i];
    if (val.isDetail) {
      withDetail.push(val);
    } else {
      withoutDetail.push(val);
    }
  }

  const withDetailByParent = new Map<string, ITableSpan[]>();
  for (let i = 0; i < withDetail.length; i++) {
    const val = withDetail[i];
    const { parentElement } = val;
    let list = withDetailByParent.get(parentElement);
    if (!list) {
      list = [];
      withDetailByParent.set(parentElement, list);
    }
    list.push(val);
  }

  for (let i = 0; i < withoutDetail.length; i++) {
    const parentName = withoutDetail[i].name;
    const matchingDetails = withDetailByParent.get(parentName) || [];
    const children = matchingDetails.map((value, index) => {
      const _key = {
        key: `${i}-${index}`,
      };
      return { ...value, ..._key };
    });

    const child = {
      key: i.toString(),
      children,
    };
    withoutDetail[i] = { ...withoutDetail[i], ...child };
  }
  return withoutDetail;
};

const sorterFunction =
  <T extends keyof ITableSpan>(field: T) =>
  (a: ITableSpan, b: ITableSpan) => {
    if (!a.hasSubgroupValue) {
      return 0;
    }
    if (!b.hasSubgroupValue) {
      return -1;
    }
    if (field === 'name') {
      return (a[field] as string).localeCompare(b[field] as string);
    }
    return (a[field] as number) - (b[field] as number);
  };

/**
 * Trace Statistics Component
 */
export default function TraceStatistics(props: Props) {
  const { trace, findMatchesIDs, uiFind, useOtelTerms } = props;

  const [tableValue, setTableValue] = useState<ITableSpan[]>([]);
  const [wholeTable, setWholeTable] = useState<ITableSpan[]>([]);
  const [valueNameSelector1, setValueNameSelector1] = useState<string>(getServiceName);
  const [valueNameSelector2, setValueNameSelector2] = useState<string | null>(null);
  const [showPopup, setShowPopup] = useState(false);
  const [popupContent, setPopupContent] = useState('');

  const matchedGroups = useMemo(
    () =>
      uiFind
        ? deriveMatchedGroups(trace, findMatchesIDs, valueNameSelector1, valueNameSelector2, useOtelTerms)
        : EMPTY_MATCHED_GROUPS,
    [trace, findMatchesIDs, uiFind, valueNameSelector1, valueNameSelector2, useOtelTerms]
  );

  const highlightedTableValue = useMemo(
    () => searchInTable(tableValue, matchedGroups),
    [tableValue, matchedGroups]
  );

  /**
   * Is called from the child to change the state of the parent.
   */
  const handler = (
    newTableValue: ITableSpan[],
    newWholeTable: ITableSpan[],
    newValueNameSelector1: string,
    newValueNameSelector2: string | null
  ) => {
    setTableValue(newTableValue);
    setWholeTable(newWholeTable);
    setValueNameSelector1(newValueNameSelector1);
    setValueNameSelector2(newValueNameSelector2);
  };

  /**
   * Open the popup button.
   */
  const togglePopup = (content: string) => {
    setShowPopup(current => !current);
    setPopupContent(content);
  };

  const onClickOption = (hasSubgroupValue: boolean, name: string) => {
    if (valueNameSelector1 === 'sql.query' && hasSubgroupValue) togglePopup(name);
  };

  const onCellFunction = (record: ITableSpan) => {
    const backgroundColor =
      uiFind && record.searchColor !== 'transparent' ? record.searchColor : record.colorToPercent;
    return {
      style: { background: backgroundColor, borderColor: backgroundColor },
    };
  };

  const columns: ColumnProps<ITableSpan>[] = columnsArray.map(val => {
    const renderFunction = (cell: string, row: ITableSpan) => {
      if (val.attribute === 'name')
        return (
          <span
            role="button"
            onClick={() => onClickOption(row.hasSubgroupValue, row.name)}
            style={{
              borderLeft: `4px solid ${row.color || `transparent`}`,
              padding: '7px 0px 7px 10px',
              cursor: 'default',
            }}
          >
            {cell}
          </span>
        );
      return `${cell}${val.suffix}`;
    };
    const ele = {
      title: val.title,
      dataIndex: val.attribute,
      sorter: sorterFunction(val.attribute),
      render: renderFunction,
      onCell: onCellFunction,
      showSorterTooltip: val.attribute !== 'name' ? { title: val.titleDescription } : false,
    };
    return val.attribute === 'count' ? { ...ele, defaultSortOrder: 'ascend' } : ele;
  });

  const groupedAndSubgroupedSpanData = useMemo(
    () => groupAndSubgroupSpanData(highlightedTableValue),
    [highlightedTableValue]
  );

  return (
    <div>
      <h3 className="title--TraceStatistics"> Trace Statistics</h3>

      <TraceStatisticsHeader
        trace={trace}
        tableValue={tableValue}
        wholeTable={wholeTable}
        handler={handler}
        useOtelTerms={useOtelTerms}
      />

      {showPopup ? <PopupSQL closePopup={togglePopup} popupContent={popupContent} /> : null}
      <Table
        className="span-table span-view-table"
        columns={columns}
        dataSource={groupedAndSubgroupedSpanData}
        pagination={{
          total: groupedAndSubgroupedSpanData.length,
          pageSizeOptions: ['10', '20', '50', '100'],
          showSizeChanger: true,
          showQuickJumper: true,
        }}
        rowClassName={row =>
          !row.hasSubgroupValue ? 'undefClass--TraceStatistics' : 'MainTableData--TraceStatistics'
        }
        key={groupedAndSubgroupedSpanData.length}
        defaultExpandAllRows
        sortDirections={['ascend', 'descend', 'ascend']}
      />
    </div>
  );
}
