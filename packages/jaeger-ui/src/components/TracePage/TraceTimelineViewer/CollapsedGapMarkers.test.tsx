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
    expect(markers[0]).toHaveAccessibleName('2h skipped');
    expect(markers[1]).toHaveTextContent('1.5ms skipped');
  });

  it('hides a label that would overlap the previous one but keeps its accessible name', () => {
    const crowded = Array.from({ length: 20 }, (_, i) => ({ left: i * 0.05, width: 0, duration: 999_000 }));
    render(<CollapsedGapMarkers gaps={crowded} showLabels />);
    const markers = screen.getAllByRole('img');
    expect(markers).toHaveLength(20);
    markers.forEach(marker => expect(marker).toHaveAccessibleName('999ms skipped'));
    // Markers 5% apart need 12% between labels, so every third marker is labelled.
    const labelled = markers.flatMap((marker, i) => (marker.textContent ? [i] : []));
    expect(labelled).toEqual([0, 3, 6, 9, 12, 15, 18]);
  });

  it('names no marker for assistive technology when it shows no labels', () => {
    render(<CollapsedGapMarkers gaps={gaps} />);
    expect(screen.queryAllByRole('img')).toHaveLength(0);
  });
});
