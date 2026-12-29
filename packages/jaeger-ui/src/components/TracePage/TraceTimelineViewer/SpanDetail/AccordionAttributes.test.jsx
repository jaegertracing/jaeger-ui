// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import AccordionAttributes, { AttributesSummary } from './AccordionAttributes';
import * as markers from './AccordionAttributes.markers';
import { makeAttributes } from '../../../../model/attributes';

// Test-only: serialize an IAttributes collection so the mock can record what
// it received. There is no production need to stringify a whole collection.
const stringifyAttrs = attrs => JSON.stringify(attrs.entries());

vi.mock('./AttributesTable', () => {
  const MockAttributesTable = ({ data, linksGetter, valueRenderers }) => (
    <table
      data-testid="key-values-table"
      data-data={stringifyAttrs(data)}
      data-has-links-getter={!!linksGetter}
      data-value-renderer-keys={valueRenderers ? [...valueRenderers.keys()].join() : undefined}
    />
  );
  return mockDefault(MockAttributesTable);
});

const tagsArray = [
  { key: 'span.kind', value: 'client' },
  { key: 'omg', value: 'mos-def' },
];
const tags = makeAttributes(tagsArray);

describe('<AttributesSummary />', () => {
  it('renders summary list when valid data is provided', () => {
    const { container } = render(<AttributesSummary data={tags} />);
    expect(container.firstChild).toBeInTheDocument();
  });

  it('returns null when data is empty', () => {
    const { container } = render(<AttributesSummary data={makeAttributes([])} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders the correct number of list items', () => {
    const { container } = render(<AttributesSummary data={tags} />);
    const listItems = container.querySelectorAll('li');
    expect(listItems.length).toBe(tagsArray.length);
  });

  it('displays each key-value pair correctly', () => {
    const { container } = render(<AttributesSummary data={tags} />);
    const listItems = container.querySelectorAll('li');
    const texts = Array.from(listItems).map(node => node.textContent);
    const expectedTexts = tagsArray.map(tag => `${tag.key}=${tag.value}`);
    expect(texts).toEqual(expectedTexts);
  });

  it('calls the value renderer of a key with the value of that key, and with no other value', () => {
    const renderValue = vi.fn(value => ({ node: <em>rendered {value}</em> }));
    const { container } = render(
      <AttributesSummary data={tags} valueRenderers={new Map([['omg', renderValue]])} />
    );
    expect(renderValue.mock.calls).toEqual([['mos-def', { mode: 'summary', attributeKey: 'omg' }]]);
    expect(screen.getByText('rendered mos-def').tagName).toBe('EM');
    expect(container.querySelectorAll('em')).toHaveLength(1);
  });

  it('passes a long value to its value renderer without shortening it', () => {
    const longValue = 'x'.repeat(201);
    const renderValue = vi.fn(() => ({ node: null }));
    render(
      <AttributesSummary
        data={makeAttributes([{ key: 'large', value: longValue }])}
        valueRenderers={new Map([['large', renderValue]])}
      />
    );
    expect(renderValue.mock.calls).toEqual([[longValue, { mode: 'summary', attributeKey: 'large' }]]);
  });

  it('keeps large values out of the collapsed summary', () => {
    const value = 'x'.repeat(10_001);
    render(<AttributesSummary data={makeAttributes([{ key: 'large', value }])} />);

    expect(screen.getByText('10,001 chars')).toBeInTheDocument();
    expect(screen.queryByText(value)).not.toBeInTheDocument();
  });

  it('uses bounded summaries for byte arrays and large attribute arrays', () => {
    const data = makeAttributes([
      { key: 'bytes', value: new Uint8Array(2_048) },
      { key: 'shortArray', value: ['one', 'two'] },
      { key: 'longArray', value: Array.from({ length: 300 }, (_, i) => `item-${i}`) },
      { key: 'number', value: 42 },
    ]);
    render(<AttributesSummary data={data} />);

    expect(screen.getByText('2,048 bytes')).toBeInTheDocument();
    expect(screen.getByText('one,two')).toBeInTheDocument();
    expect(screen.getByText('300 items')).toBeInTheDocument();
    expect(screen.getByText('42')).toBeInTheDocument();
  });

  it('shows key counts for OTLP key-value lists and item counts for arrays containing them', () => {
    const keyValues = Object.assign(Object.create(null), { name: 'example' });
    const data = makeAttributes([
      { key: 'structured.object', value: keyValues },
      { key: 'structured.multiple', value: { name: 'example', active: true } },
      { key: 'structured.array', value: [keyValues, 42] },
    ]);
    render(<AttributesSummary data={data} />);

    expect(screen.getByText('1 key')).toBeInTheDocument();
    expect(screen.getByText('2 keys')).toBeInTheDocument();
    expect(screen.getByText('2 items')).toBeInTheDocument();
  });
});

describe('<AccordionAttributes />', () => {
  const defaultProps = {
    data: tags,
    isOpen: false,
    label: 'le-label',
    onToggle: jest.fn(),
    linksGetter: null,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders the component without crashing', () => {
    const { container } = render(<AccordionAttributes {...defaultProps} />);
    expect(container.firstChild).toBeInTheDocument();
  });

  it('calls onToggle when header is clicked', () => {
    render(<AccordionAttributes {...defaultProps} />);
    const header = screen.getByText('le-label:').closest('div');
    fireEvent.click(header);
    expect(defaultProps.onToggle).toHaveBeenCalledTimes(1);
  });

  it('does not call onToggle when interactive is false', () => {
    render(<AccordionAttributes {...defaultProps} interactive={false} />);
    const header = screen.getByText('le-label:').closest('div');
    fireEvent.click(header);
    expect(defaultProps.onToggle).not.toHaveBeenCalled();
  });

  it('does not apply high contrast styles by default', () => {
    render(<AccordionAttributes {...defaultProps} />);
    const header = screen.getByText('le-label:').closest('div');
    expect(header).not.toHaveClass('is-high-contrast');
  });

  it('applies high contrast styles when enabled', () => {
    render(<AccordionAttributes {...defaultProps} highContrast />);
    const header = screen.getByText('le-label:').closest('div');
    expect(header).toHaveClass('is-high-contrast');
  });

  it('displays the label with the correct data attribute', () => {
    render(<AccordionAttributes {...defaultProps} />);
    const label = screen.getByText('le-label:');
    expect(label).toHaveAttribute('data-test', markers.LABEL);
  });

  it('shows summary when not expanded', () => {
    const { container } = render(<AccordionAttributes {...defaultProps} />);
    expect(container.querySelector('.AccordionAttributes--summary')).toBeInTheDocument();
    expect(container.querySelector('[data-testid="key-values-table"]')).not.toBeInTheDocument();
  });

  it('shows key-value table when expanded', () => {
    const { container } = render(<AccordionAttributes {...defaultProps} isOpen />);
    expect(container.querySelector('.AccordionAttributes--summary')).not.toBeInTheDocument();
    const table = container.querySelector('[data-testid="key-values-table"]');
    expect(table).toBeInTheDocument();
    expect(table).toHaveAttribute('data-data', stringifyAttrs(tags));
  });

  it('passes the value renderers to the summary when collapsed and to the table when expanded', () => {
    const valueRenderers = new Map([['omg', value => ({ node: <em>rendered {value}</em> })]]);
    const { rerender } = render(<AccordionAttributes {...defaultProps} valueRenderers={valueRenderers} />);
    expect(screen.getByText('rendered mos-def')).toBeInTheDocument();

    rerender(<AccordionAttributes {...defaultProps} valueRenderers={valueRenderers} isOpen />);
    expect(screen.getByTestId('key-values-table')).toHaveAttribute('data-value-renderer-keys', 'omg');
  });

  it('calls onToggle when data is empty and interactive is true', () => {
    const propsWithEmptyData = {
      ...defaultProps,
      data: makeAttributes([]),
    };
    render(<AccordionAttributes {...propsWithEmptyData} />);
    const header = screen.getByText('le-label:').closest('div');
    fireEvent.click(header);
    expect(defaultProps.onToggle).toHaveBeenCalledTimes(1);
  });
});
