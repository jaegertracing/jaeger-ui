// Copyright (c) 2020 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import MetricCard from './MetricCard';

describe('MetricCard', () => {
  const metric = {
    name: 'Metric Name',
    description: 'Metric Description',
    metricDocumentationLink: 'metric.documentation.link',
    passCount: 108,
    passExamples: ['foo'],
    failureCount: 255,
    failureExamples: ['bar'],
    exemptionCount: 42,
    exemptionExamples: ['baz'],
  };
  const details = [
    {
      columns: ['col0', 'col1'],
      description: 'Details[0] Description',
    },
    {
      columns: ['col2', 'col3'],
      description: 'Details[1] Description',
      rows: [],
    },
    {
      columns: ['col4', 'col5'],
      description: 'Details[2] Description',
      rows: [
        {
          col4: 'value for fourth column',
          col5: 'value for fifth column',
        },
      ],
    },
    {
      columns: ['col6', 'col7'],
      description: 'Details[3] Description',
      header: 'Details[3] Header',
      rows: [
        {
          col6: 'value for sixth column',
          col7: 'value for seventh column',
        },
      ],
    },
  ];

  it('renders as expected without details', () => {
    const { container } = render(<MetricCard metric={metric} />);
    expect(screen.getByText('Metric Name')).toBeInTheDocument();
    expect(screen.getByText('Metric Description')).toBeInTheDocument();
    expect(container.querySelector('.MetricCard--Details')).not.toBeInTheDocument();
  });

  it('renders as expected with details', () => {
    render(<MetricCard metric={{ ...metric, details }} />);
    expect(screen.getByText(metric.name)).toBeInTheDocument();
    expect(screen.getByText(metric.description)).toBeInTheDocument();
    details.forEach(detail => {
      if (detail.rows && detail.rows.length) {
        expect(screen.getByText(detail.description)).toBeInTheDocument();
      }
    });
  });

  it('renders as expected when passCount is zero', () => {
    render(<MetricCard metric={{ ...metric, passCount: 0 }} />);
    expect(screen.getByText('Metric Name')).toBeInTheDocument();
    expect(screen.getByText('0.0%')).toBeInTheDocument();
    expect(screen.getByText('Passing')).toBeInTheDocument();
  });

  it('renders 0.0% instead of NaN.0% when both passCount and failureCount are zero', () => {
    const { container } = render(<MetricCard metric={{ ...metric, passCount: 0, failureCount: 0 }} />);
    expect(screen.getByText('0.0%')).toBeInTheDocument();
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
    const trail = container.querySelector('.CircularProgressbar-trail');
    expect(trail).toHaveStyle({ stroke: 'rgba(0, 0, 0, 0)' });
  });

  it('renders 100.0% when passCount is nonzero and failureCount is zero', () => {
    render(<MetricCard metric={{ ...metric, passCount: 10, failureCount: 0 }} />);
    expect(screen.getByText('100.0%')).toBeInTheDocument();
  });

  it('renders documentation link with accessible name and target="_blank"', () => {
    render(<MetricCard metric={metric} />);
    const link = screen.getByRole('link', { name: `${metric.name} documentation in a new window` });
    expect(link).toBeInTheDocument();
    expect(link).toHaveAttribute('href', metric.metricDocumentationLink);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('aria-label', `${metric.name} documentation in a new window`);
  });
});
