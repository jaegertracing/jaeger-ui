// Copyright (c) 2019 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import LinkList from './AccordionLinks';

vi.mock('../../url/ReferenceLink', () => {
  return mockDefault(function MockReferenceLink({ children, link }) {
    return (
      <div data-testid="reference-link" data-span-id={link.spanID}>
        {children}
      </div>
    );
  });
});

const traceID = 'trace1';
const links = [
  {
    span: {
      spanID: 'span1',
      traceID,
      name: 'op1',
      resource: {
        serviceName: 'service1',
      },
    },
    spanID: 'span1',
    traceID,
  },
  {
    span: {
      spanID: 'span3',
      traceID,
      name: 'op2',
      resource: {
        serviceName: 'service2',
      },
    },
    spanID: 'span3',
    traceID,
  },
  {
    spanID: 'span5',
    traceID: 'trace2',
  },
];

describe('<LinkList />', () => {
  const props = {
    links,
    focusSpan: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders full references list with service, operation, and span IDs', () => {
    render(<LinkList {...props} />);

    const renderedLinks = screen.getAllByTestId('reference-link');
    expect(renderedLinks).toHaveLength(links.length);

    // spans with data
    expect(screen.getByText('service1')).toBeInTheDocument();
    expect(screen.getByText('op1')).toBeInTheDocument();

    expect(screen.getByText('service2')).toBeInTheDocument();
    expect(screen.getByText('op2')).toBeInTheDocument();

    // span without data
    expect(screen.getByText('< span in another trace >')).toBeInTheDocument();

    // span IDs
    expect(screen.getByText('span1')).toBeInTheDocument();
    expect(screen.getByText('span3')).toBeInTheDocument();
    expect(screen.getByText('span5')).toBeInTheDocument();
  });

  it('renders correct structure for each reference item', () => {
    render(<LinkList {...props} />);

    const listItems = screen.getAllByRole('listitem');
    expect(listItems).toHaveLength(links.length);

    listItems.forEach(item => {
      expect(item).toHaveClass('ReferencesList--Item');
    });
  });
});
