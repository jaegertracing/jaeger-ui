// Copyright (c) 2020 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';

vi.mock('./tableValues', async () => {
  const actual = await vi.importActual('./tableValues');
  return {
    getServiceName: vi.fn(actual.getServiceName),
    getOperationName: vi.fn(actual.getOperationName),
    getSpanKindName: vi.fn(actual.getSpanKindName),
    isSpanFieldGrouping: vi.fn(actual.isSpanFieldGrouping),
    getAttributeValueFromSpan: vi.fn(actual.getAttributeValueFromSpan),
    getColumnValues: vi.fn(() => []),
    getColumnValuesSecondDropdown: vi.fn(() => []),
  };
});

vi.mock('./generateDropdownValue', () => ({
  generateDropdownValue: vi.fn(() => ['Service Name', 'Operation Name', 'sql.query']),
  generateSecondDropdownValue: vi.fn(() => []),
}));

import TraceStatistics, { deriveMatchedGroups, searchInTable } from './index';
import * as tableValues from './tableValues';
import * as dropdownValues from './generateDropdownValue';
import { specToTrace } from '../../../model/test/materializer-otlp';

const { getColumnValues } = tableValues;

const makeRow = (name, isDetail, parentElement, overrides = {}) => ({
  name,
  hasSubgroupValue: !isDetail,
  searchColor: 'transparent',
  color: '#000',
  key: name,
  isDetail,
  parentElement,
  count: 1,
  total: 100,
  avg: 50,
  min: 10,
  max: 90,
  selfTotal: 80,
  selfAvg: 40,
  selfMin: 5,
  selfMax: 75,
  percent: 80,
  colorToPercent: '#fff',
  traceID: name,
  ...overrides,
});

describe('<TraceStatistics>', () => {
  const defaultProps = {
    trace: { traceID: 't', spans: [] },
    uiFind: undefined,
    findMatchesIDs: undefined,
    useOtelTerms: false,
  };

  beforeEach(() => {
    // fresh objects per call so tableValue/wholeTable never alias each other
    getColumnValues.mockImplementation(() => []);
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('does not explode', () => {
    const { container } = render(<TraceStatistics {...defaultProps} />);
    expect(container).toBeDefined();
  });

  it('renders Trace Statistics', () => {
    render(<TraceStatistics {...defaultProps} />);

    expect(screen.getByText('Trace Statistics')).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.queryByText(/Tag: "SQL"/)).not.toBeInTheDocument();
  });

  it('highlights rows matching uiFind / findMatchesIDs', async () => {
    const trace = specToTrace({
      traceID: '00000000000000000000000000000001',
      serviceName: 'service1',
      spans: [{ spanID: '0000000000000001', name: 'op1', startTime: 1000, duration: 100 }],
    });
    getColumnValues.mockImplementation(() => [makeRow('service1', false, 'none')]);
    const searchSet = new Set(['0000000000000001']);

    const { rerender } = render(<TraceStatistics {...defaultProps} trace={trace} />);
    await screen.findByText('service1');

    rerender(
      <TraceStatistics {...defaultProps} trace={trace} uiFind="service1" findMatchesIDs={searchSet} />
    );

    await waitFor(() => {
      const cell = screen.getByText('service1').closest('td');
      expect(cell).toHaveStyle({ background: 'rgb(255,243,215)' });
    });

    rerender(
      <TraceStatistics {...defaultProps} trace={trace} uiFind={undefined} findMatchesIDs={undefined} />
    );

    await waitFor(() => {
      const cell = screen.getByText('service1').closest('td');
      expect(cell).not.toHaveStyle({ background: 'rgb(255,243,215)' });
    });
  });

  it('groups detail rows under their matching parent rows', async () => {
    getColumnValues.mockImplementation(() => [
      makeRow('parent-a', false, 'none'),
      makeRow('detail-a1', true, 'parent-a', { hasSubgroupValue: false }),
      makeRow('detail-a2', true, 'parent-a', { hasSubgroupValue: false }),
      makeRow('parent-b', false, 'none'),
      makeRow('detail-b1', true, 'parent-b', { hasSubgroupValue: false }),
    ]);

    const { container } = render(<TraceStatistics {...defaultProps} />);

    await waitFor(() => {
      expect(screen.getByText('parent-a')).toBeInTheDocument();
      expect(screen.getByText('parent-b')).toBeInTheDocument();
      expect(screen.getByText('detail-a1')).toBeInTheDocument();
      expect(screen.getByText('detail-a2')).toBeInTheDocument();
      expect(screen.getByText('detail-b1')).toBeInTheDocument();
    });

    await waitFor(() => {
      const parentRows = container.querySelectorAll('tbody tr.ant-table-row-level-0');
      const childRows = container.querySelectorAll('tbody tr.ant-table-row-level-1');
      expect(parentRows).toHaveLength(2);
      expect(childRows).toHaveLength(3);
    });
  });

  it('toggles the SQL popup when a subgroup name cell is clicked while grouped by sql.query', async () => {
    getColumnValues.mockImplementation(() => [
      makeRow('select *', false, 'none', { hasSubgroupValue: true }),
    ]);

    render(<TraceStatistics {...defaultProps} />);

    const groupBy = screen.getAllByRole('combobox')[0];
    await userEvent.click(groupBy);
    fireEvent.click(await screen.findByText('sql.query'));

    const nameCell = await screen.findByText('select *');
    fireEvent.click(nameCell);

    const textarea = await screen.findByRole('textbox');
    expect(textarea.value).toBe('"select *"');

    fireEvent.click(screen.getByText('select *'));
    await waitFor(() => expect(screen.queryByRole('textbox')).not.toBeInTheDocument());
  });

  it('does not open the popup for a row without a subgroup value', async () => {
    getColumnValues.mockImplementation(() => [makeRow('leaf', false, 'none', { hasSubgroupValue: false })]);

    render(<TraceStatistics {...defaultProps} />);

    const groupBy = screen.getAllByRole('combobox')[0];
    await userEvent.click(groupBy);
    fireEvent.click(await screen.findByText('sql.query'));

    const nameCell = await screen.findByText('leaf');
    fireEvent.click(nameCell);

    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('sorts by group name without exploding', async () => {
    getColumnValues.mockImplementation(() => [
      makeRow('bravo', false, 'none'),
      makeRow('alpha', false, 'none'),
    ]);

    render(<TraceStatistics {...defaultProps} />);
    await screen.findByText('bravo');

    const columnHeaders = screen.getAllByRole('columnheader');
    const groupColumn = columnHeaders.find(header => header.textContent.includes('Group'));
    fireEvent.click(groupColumn);

    await waitFor(() => {
      expect(screen.getByRole('table')).toBeInTheDocument();
    });
  });

  it('sorts by count for rows without a subgroup value without exploding', async () => {
    getColumnValues.mockImplementation(() => [
      makeRow('item1', false, 'none', { hasSubgroupValue: false, count: 1 }),
      makeRow('item2', false, 'none', { hasSubgroupValue: true, count: 2 }),
      makeRow('item3', false, 'none', { hasSubgroupValue: false, count: 3 }),
    ]);

    render(<TraceStatistics {...defaultProps} />);
    await screen.findByText('item1');

    const columnHeaders = screen.getAllByRole('columnheader');
    const countColumn = columnHeaders.find(header => header.textContent.includes('Count'));
    fireEvent.click(countColumn);

    await waitFor(() => {
      expect(screen.getByRole('table')).toBeInTheDocument();
    });
  });
});

describe('<TraceStatistics> with real grouping', () => {
  function makeTrace(refreshed) {
    const root = {
      spanID: '0000000000000001',
      name: 'OrderVehicle',
      startTime: 1700000000000000,
      duration: refreshed ? 20000 : 10000,
    };
    const spans = [root];
    if (refreshed) {
      spans.push({
        ...root,
        spanID: '0000000000004574',
        parentSpanID: root.spanID,
        startTime: root.startTime + 1000,
        duration: 2000,
      });
    }
    return specToTrace({
      traceID: '00000000000000000000000000004574',
      serviceName: 'load-generator',
      spans,
    });
  }

  // The module mocks above return empty tables; this test needs the real
  // computations to observe the refreshed numbers.
  beforeEach(async () => {
    const actualTable = await vi.importActual('./tableValues');
    const actualDropdown = await vi.importActual('./generateDropdownValue');
    Object.keys(actualTable).forEach(k => tableValues[k].mockImplementation(actualTable[k]));
    Object.keys(actualDropdown).forEach(k => dropdownValues[k].mockImplementation(actualDropdown[k]));
  });

  afterEach(() => {
    vi.clearAllMocks();
    cleanup();
  });

  it.each([
    ['sql.query', 'Service Name'],
    ['Service Name', 'sql.query'],
  ])('opens only SQL values when grouping by %s then %s', async (group, subgroup) => {
    const trace = specToTrace({
      traceID: '00000000000000000000000000004575',
      serviceName: 'shop',
      spans: [
        {
          spanID: '0000000000000001',
          name: 'checkout',
          startTime: 1700000000000000,
          duration: 10000,
          attributes: [{ key: 'sql.query', value: 'SELECT 1' }],
        },
      ],
    });
    const user = userEvent.setup();
    render(<TraceStatistics trace={trace} useOtelTerms />);
    const [groupBy, subGroup] = screen.getAllByRole('combobox');
    if (group !== 'Service Name') {
      await user.click(groupBy);
      await user.click(await screen.findByText(group));
    }
    await user.click(subGroup);
    await user.click((await screen.findAllByText(subgroup)).at(-1));
    await user.click(await screen.findByText('shop'));
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    await user.click(screen.getByText('SELECT 1'));
    expect(screen.getByRole('textbox')).toHaveValue('"SELECT 1"');
  });

  it('refreshes statistics while preserving grouping and coloring', async () => {
    const user = userEvent.setup();
    const props = { uiFind: undefined, findMatchesIDs: undefined, useOtelTerms: false };
    const { rerender } = render(<TraceStatistics {...props} trace={makeTrace(false)} />);
    const selectOption = async (index, name) => {
      await user.click(screen.getAllByRole('combobox')[index]);
      const option = Array.from(
        document.querySelectorAll(
          `.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option[title="${name}"]`
        )
      ).at(-1);
      expect(option).toBeDefined();
      fireEvent.click(option);
    };

    await selectOption(0, 'Operation Name');
    expect(screen.getAllByRole('combobox')[0].closest('.ant-select')).toHaveTextContent('Operation Name');
    await selectOption(1, 'Service Name');
    await selectOption(2, 'Total');
    await user.click(screen.getByRole('checkbox'));

    const cells = () => within(screen.getByText('OrderVehicle').closest('tr')).getAllByRole('cell');
    expect(cells()[1]).toHaveTextContent(/^1$/);
    expect(cells()[2]).toHaveTextContent(/^10ms$/);

    rerender(<TraceStatistics {...props} trace={makeTrace(true)} />);

    expect(cells()[1]).toHaveTextContent(/^2$/);
    expect(cells()[2]).toHaveTextContent(/^22ms$/);
    expect(screen.getAllByRole('combobox')[0].closest('.ant-select')).toHaveTextContent('Operation Name');
    expect(screen.getAllByRole('combobox')[1].closest('.ant-select')).toHaveTextContent('Service Name');
    expect(screen.getAllByRole('combobox')[2].closest('.ant-select')).toHaveTextContent('Total');
    expect(screen.getByRole('checkbox')).toBeChecked();
    expect(cells()[0].getAttribute('style')).toContain('color-mix');
  });
});

describe('searchInTable', () => {
  it('returns the input rows unchanged in length and highlights matched parent and child rows', () => {
    const trace = specToTrace({
      traceID: '00000000000000000000000000000001',
      serviceName: 'parent1',
      spans: [
        { spanID: '0000000000000001', name: 'detail1', startTime: 1000, duration: 100 },
        {
          spanID: '0000000000000002',
          serviceName: 'parent2',
          name: 'detail2',
          startTime: 1010,
          duration: 50,
        },
      ],
    });
    const rows = [
      makeRow('parent1', false, 'none', { searchColor: 'rgb(248,248,248)', key: '0' }),
      makeRow('detail1', true, 'parent1', {
        hasSubgroupValue: false,
        searchColor: 'rgb(248,248,248)',
        key: '1',
      }),
      makeRow('detail2', true, 'parent2', {
        hasSubgroupValue: false,
        searchColor: 'rgb(248,248,248)',
        key: '2',
      }),
    ];
    const matched = deriveMatchedGroups(
      trace,
      new Set(['0000000000000001']),
      'Service Name',
      'Operation Name',
      false
    );
    // detail1 in rows has hasSubgroupValue: false for testing; match a standard subgroup row too
    const rowsWithSubgroup = [
      rows[0],
      makeRow('detail1', true, 'parent1', {
        hasSubgroupValue: true,
        searchColor: 'rgb(248,248,248)',
        key: '1',
      }),
      makeRow('detail2', true, 'parent2', {
        hasSubgroupValue: true,
        searchColor: 'rgb(248,248,248)',
        key: '2',
      }),
    ];

    const result = searchInTable(rowsWithSubgroup, matched);
    expect(result).toHaveLength(3);
    expect(result[0].searchColor).toBe('rgb(255,243,215)');
    expect(result[1].searchColor).toBe('rgb(255,243,215)');
    expect(result[2].searchColor).toBe('rgb(248,248,248)');
  });

  it('does not cascade highlight to unrelated top-level rows when a service is named "none"', () => {
    const trace = specToTrace({
      traceID: '00000000000000000000000000000001',
      serviceName: 'none',
      spans: [
        { spanID: '0000000000000001', name: 'op1', startTime: 1000, duration: 100 },
        { spanID: '0000000000000002', serviceName: 'unrelated', name: 'op2', startTime: 1010, duration: 50 },
      ],
    });
    const rows = [
      makeRow('none', false, 'none', { searchColor: 'transparent', key: '0' }),
      makeRow('unrelated', false, 'none', { searchColor: 'transparent', key: '1' }),
    ];
    const matched = deriveMatchedGroups(trace, new Set(['0000000000000001']), 'Service Name', null, false);

    const result = searchInTable(rows, matched);
    expect(result[0].searchColor).toBe('rgb(255,243,215)');
    expect(result[1].searchColor).toBe('transparent');
  });

  it('defaults searchColor to gray when there are no matched spans', () => {
    const emptyTrace = { traceID: 't', spans: [] };
    const rows = [
      makeRow('item1', true, 'none', { hasSubgroupValue: true, searchColor: undefined, key: '0' }),
      makeRow('item2', false, 'none', { hasSubgroupValue: false, searchColor: undefined, key: '1' }),
    ];

    const result = searchInTable(
      rows,
      deriveMatchedGroups(emptyTrace, undefined, 'Service Name', null, false)
    );
    expect(result[0].searchColor).toBe('rgb(248,248,248)');
    expect(result[1].searchColor).toBe('rgb(248,248,248)');
  });

  it('treats a null findMatchesIDs the same as undefined, not as a Set to iterate', () => {
    const emptyTrace = { traceID: 't', spans: [] };
    const rows = [
      makeRow('item1', false, 'none', { hasSubgroupValue: true, searchColor: undefined, key: '0' }),
    ];

    expect(() =>
      searchInTable(rows, deriveMatchedGroups(emptyTrace, null, 'Service Name', null, false))
    ).not.toThrow();
    const result = searchInTable(rows, deriveMatchedGroups(emptyTrace, null, 'Service Name', null, false));
    expect(result[0].searchColor).toBe('transparent');
  });
});
