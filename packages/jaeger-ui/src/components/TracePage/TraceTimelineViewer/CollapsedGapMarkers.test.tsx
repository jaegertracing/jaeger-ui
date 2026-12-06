// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import CollapsedGapMarkers from './CollapsedGapMarkers';

describe('<CollapsedGapMarkers>', () => {
  const gaps = [
    { left: 0.1, width: 0.02, duration: 7_200_000_000 },
    { left: 0.6, width: 0.02, duration: 1500 },
  ];

  it('renders nothing without gaps', () => {
    const { container } = render(<CollapsedGapMarkers gaps={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('places a marker over each gap', () => {
    render(<CollapsedGapMarkers gaps={gaps} />);
    const markers = screen.getAllByTestId('collapsed-gap');
    expect(markers).toHaveLength(2);
    expect(markers[0]).toHaveStyle({ left: '10%', width: '2%' });
    expect(markers[1]).toHaveStyle({ left: '60%' });
    expect(markers[0]).toHaveTextContent('');
  });

  it('labels each marker with the skipped duration when asked', () => {
    render(<CollapsedGapMarkers gaps={gaps} showLabels />);
    const markers = screen.getAllByTestId('collapsed-gap');
    expect(markers[0]).toHaveTextContent('2h skipped');
    expect(markers[0]).toHaveAttribute('title', '2h skipped');
    expect(markers[1]).toHaveTextContent('1.5ms skipped');
  });
});
