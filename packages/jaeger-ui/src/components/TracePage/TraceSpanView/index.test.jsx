// Copyright (c) 2026 The Jaeger Authors.
// Copyright (c) 2018 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import TraceSpanView from './index';
import getConfig from '../../../utils/config/get-config';

import { loadTestTrace } from '../testTrace';

const trace = loadTestTrace();

vi.mock('../../../utils/config/get-config', () => mockDefault(vi.fn(() => ({}))));

vi.mock('../../common/SearchableSelect', () => {
  return mockDefault(({ 'data-testid': testId, onChange, value, children }) => {
    const options = React.Children.toArray(children).map(child => ({
      value: child.props.value,
      label: child.props.children[0],
    }));

    return (
      <select
        data-testid={testId}
        value={value || []}
        onChange={e => {
          onChange([e.target.value]);
        }}
      >
        <option value="">Select...</option>
        {options.map(opt => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    );
  });
});

describe('<TraceSpanView>', () => {
  let defaultProps;

  beforeEach(() => {
    getConfig.mockReturnValue({});
    defaultProps = {
      trace,
      uiFind: undefined,
      uiFindVertexKeys: undefined,
    };
  });

  it.each([
    [undefined, '15 Oct 2026 03:04:05 PM (1ms)'],
    ['12h', '15 Oct 2026 03:04:05 PM (1ms)'],
    ['24h', '15 Oct 2026 15:04:05 (1ms)'],
  ])('uses the configured %s timestamp in the start time tooltip', async (timeFormat, expected) => {
    getConfig.mockReturnValue({ timeFormat });
    const startTime = new Date(2026, 9, 15, 15, 4, 5, 123).getTime() * 1000;
    const span = Object.create(trace.spans[0]);
    Object.defineProperties(span, {
      startTime: { value: startTime },
      relativeStartTime: { value: 1000 },
    });
    const singleSpanTrace = Object.create(trace);
    Object.defineProperty(singleSpanTrace, 'spans', { value: [span] });
    const { container } = render(<TraceSpanView {...defaultProps} trace={singleSpanTrace} />);
    const startTimeCell = container.querySelector('.ant-table-row').querySelectorAll('td')[4];
    fireEvent.mouseEnter(startTimeCell.querySelector('span'));

    expect(await screen.findByRole('tooltip')).toHaveTextContent(expected);
  });

  it('does not explode', () => {
    const { container } = render(<TraceSpanView {...defaultProps} />);

    expect(screen.getByText('Trace Tabular View')).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();

    const spanViewTables = container.querySelectorAll('.span-view-table');
    expect(spanViewTables.length).toBe(1);

    expect(container.querySelector('colgroup')).toBeInTheDocument();

    const paginationElements = container.querySelectorAll('.ant-pagination');
    expect(paginationElements.length).toBe(1);

    expect(screen.getByText('Reset Filters')).toBeInTheDocument();

    const formControls = container.querySelectorAll('.ant-form-item-control-input');
    expect(formControls.length).toBe(4);
  });

  it('Should change value when onChange was called', () => {
    render(<TraceSpanView {...defaultProps} />);

    const serviceSelect = screen.getByTestId('select-service');

    fireEvent.change(serviceSelect, { target: { value: 'service2' } });

    expect(serviceSelect.value).toBe('service2');
  });

  it('Should change value when onChange and Rest the value when called reset', () => {
    render(<TraceSpanView {...defaultProps} />);

    const serviceSelect = screen.getByTestId('select-service');
    fireEvent.change(serviceSelect, { target: { value: 'service2' } });
    expect(serviceSelect.value).toBe('service2');

    const resetButton = screen.getByText('Reset Filters');
    fireEvent.click(resetButton);

    expect(serviceSelect.value).toBe('');
  });

  it('Should change value when onChange OperationName DD was called', () => {
    render(<TraceSpanView {...defaultProps} />);

    const operationSelect = screen.getByTestId('select-operation');

    fireEvent.change(operationSelect, { target: { value: 'op2' } });

    expect(operationSelect.value).toBe('op2');
  });

  it('filters the table rows by the selected service and operation', () => {
    const { container } = render(<TraceSpanView {...defaultProps} />);
    const renderedServiceNames = () =>
      Array.from(container.querySelectorAll('.ant-table-row')).map(
        row => row.querySelector('td').textContent
      );

    fireEvent.change(screen.getByTestId('select-service'), { target: { value: 'service2' } });
    expect(renderedServiceNames()).toEqual(['service2', 'service2', 'service2']);

    fireEvent.change(screen.getByTestId('select-operation'), { target: { value: 'op3' } });
    expect(renderedServiceNames()).toEqual(['service2']);
  });

  // Rows start in the trace's tree order, and sorting keeps that order for ties: spans 40 and 60
  // both last 20000 µs, and several spans share a service or operation name. These expected orders
  // change if the tree order changes.
  it.each([
    ['Service Name', '10 20 30 21 60 12 13 14 40 50'],
    ['Operation', '10 40 20 50 21 30 70 60 12 13'],
    ['Span ID', '10 12 13 14 20 21 30 40 50 60'],
    ['Duration', '14 13 12 50 40 60 20 21 30 70'],
    ['Start Time', '10 20 30 40 50 21 60 12 13 14'],
  ])('sorts the rows ascending by %s when its header is clicked', (title, expectedSpanIDs) => {
    const { container } = render(<TraceSpanView {...defaultProps} />);
    fireEvent.click(within(screen.getByRole('table')).getByText(title));
    const rows = container.querySelectorAll('.ant-table-row');
    expect(rows).toHaveLength(10);
    const renderedSpanIDs = Array.from(rows).map(row => row.querySelector('.span-id-cell').textContent);
    expect(renderedSpanIDs).toEqual(expectedSpanIDs.split(' ').map(id => id.padStart(16, '0')));
  });

  it('highlights the rows that match the search', () => {
    const matches = new Set(['0000000000000020', '0000000000000040']);
    const { container } = render(<TraceSpanView {...defaultProps} uiFind="op" uiFindVertexKeys={matches} />);
    const highlighted = Array.from(container.querySelectorAll('.ant-table-row.is-search-match')).map(
      row => row.querySelector('.span-id-cell').textContent
    );
    expect(highlighted).toEqual([...matches]);
  });

  it('does not highlight any row without a search', () => {
    const { container } = render(<TraceSpanView {...defaultProps} />);
    expect(container.querySelector('.is-search-match')).toBeNull();
  });

  it('check handler', () => {
    render(<TraceSpanView {...defaultProps} />);

    const serviceSelect = screen.getByTestId('select-service');
    const serviceOptions = Array.from(serviceSelect.querySelectorAll('option')).slice(1);

    expect(serviceOptions.length).toBe(2);
    expect(serviceOptions[0].textContent).toBe('service1');
    expect(serviceOptions[1].textContent).toBe('service2');

    const operationSelect = screen.getByTestId('select-operation');
    const operationOptions = Array.from(operationSelect.querySelectorAll('option')).slice(1);

    expect(operationOptions.length).toBe(6);
    expect(operationOptions.map(opt => opt.textContent.trim())).toEqual(
      expect.arrayContaining(['op1', 'op2', 'op3', 'op4', 'op6', 'op7'])
    );
  });

  describe('attribute columns', () => {
    const headers = container => Array.from(container.querySelectorAll('thead th')).map(th => th.textContent);

    it('offers the span attribute keys of the trace, sorted', () => {
      render(<TraceSpanView {...defaultProps} />);
      const options = Array.from(screen.getByTestId('select-columns').querySelectorAll('option')).slice(1);
      expect(options.map(opt => opt.textContent.trim())).toEqual(['db.type', 'error', 'span.kind']);
    });

    it('adds no column until one is chosen', () => {
      const { container } = render(<TraceSpanView {...defaultProps} />);
      expect(headers(container)).toEqual(['Service Name', 'Operation', 'Span ID', 'Duration', 'Start Time']);
    });

    it('shows a chosen attribute as a column, empty for spans without it', () => {
      const { container } = render(<TraceSpanView {...defaultProps} />);
      fireEvent.change(screen.getByTestId('select-columns'), { target: { value: 'span.kind' } });

      expect(headers(container)).toEqual([
        'Service Name',
        'Operation',
        'Span ID',
        'Duration',
        'Start Time',
        'span.kind',
      ]);
      const cells = Array.from(container.querySelectorAll('tbody tr.ant-table-row')).map(
        row => row.querySelectorAll('td')[5].textContent
      );
      expect(cells.filter(Boolean).length).toBe(7);
      expect(cells.length).toBeGreaterThan(7);
    });

    it.each([
      ['integers', ['10', '9', '100'], ['9', '10', '100']],
      ['negatives and decimals', ['1.5', '-5', '1.25', '-10'], ['-10', '-5', '1.25', '1.5']],
      ['numbers mixed with text and blanks', ['abc', '2', '', '-1'], ['', '-1', '2', 'abc']],
      [
        'integers beyond Number precision',
        ['9007199254740993', '-9007199254740992', '9007199254740992', '-9007199254740993'],
        ['-9007199254740993', '-9007199254740992', '9007199254740992', '9007199254740993'],
      ],
      [
        'large integers mixed with a decimal form',
        ['-9007199254740992.0', '-9007199254740993', '-9007199254740992'],
        ['-9007199254740993', '-9007199254740992', '-9007199254740992.0'],
      ],
    ])('sorts attribute values: %s', (_, values, sorted) => {
      const spans = values.map((value, i) => {
        const span = Object.create(trace.spans[i]);
        Object.defineProperty(span, 'attributes', {
          value: { keys: () => ['count'], getValue: () => value },
        });
        return span;
      });
      const numericTrace = Object.create(trace);
      Object.defineProperty(numericTrace, 'spans', { value: spans });
      const { container } = render(<TraceSpanView {...defaultProps} trace={numericTrace} />);
      fireEvent.change(screen.getByTestId('select-columns'), { target: { value: 'count' } });
      fireEvent.click(within(container.querySelector('thead')).getByText('count'));

      const cells = Array.from(container.querySelectorAll('tbody tr.ant-table-row')).map(
        row => row.querySelectorAll('td')[5].textContent
      );
      expect(cells).toEqual(sorted);
    });

    it('keeps the chosen column when the filters are reset', () => {
      const { container } = render(<TraceSpanView {...defaultProps} />);
      fireEvent.change(screen.getByTestId('select-columns'), { target: { value: 'error' } });
      fireEvent.click(screen.getByText('Reset Filters'));
      expect(headers(container)).toContain('error');
    });

    it('drops a chosen column that the next trace does not have', () => {
      const { container, rerender } = render(<TraceSpanView {...defaultProps} />);
      fireEvent.change(screen.getByTestId('select-columns'), { target: { value: 'db.type' } });
      expect(headers(container)).toContain('db.type');

      const spans = trace.spans.filter(span => !span.attributes.has('db.type'));
      const otherTrace = Object.create(trace);
      Object.defineProperty(otherTrace, 'spans', { value: spans });
      rerender(<TraceSpanView {...defaultProps} trace={otherTrace} />);
      expect(headers(container)).not.toContain('db.type');
    });
  });
});
