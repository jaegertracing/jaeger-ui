// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { act, render, screen } from '@testing-library/react';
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

  it('notes the gaps too narrow for a marker, even when no marker is drawn', () => {
    const { rerender } = render(<CollapsedGapMarkers gaps={[]} hiddenGaps={{ count: 1, duration: 1500 }} />);
    expect(screen.getByRole('note')).toHaveTextContent(
      '+1 gap too narrow to draw, 1.5ms skipped; zoom in to see them'
    );
    rerender(<CollapsedGapMarkers gaps={gaps} hiddenGaps={{ count: 0, duration: 0 }} />);
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('draws the note after the markers when some gaps are drawn and some are not', () => {
    render(<CollapsedGapMarkers gaps={gaps} hiddenGaps={{ count: 3, duration: 4500 }} showLabels />);
    const markers = screen.getAllByTestId('collapsed-gap');
    expect(markers).toHaveLength(2);
    const note = screen.getByRole('note');
    expect(note).toHaveTextContent('+3 gaps too narrow to draw, 4.5ms skipped; zoom in to see them');
    // Later siblings are painted on top, so the note is not hidden under a marker it meets.
    markers.forEach(marker =>
      expect(marker.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    );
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

  describe('label overlap', () => {
    const crowded = [0.1, 0.25, 0.4, 0.55].map(left => ({ left, width: 0, duration: 999_000 }));
    let timelineWidth = 1000;
    let observed: ResizeObserverCallback | undefined;

    beforeEach(() => {
      // jsdom does no layout: a label is 80px wide and centered on its marker.
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function rect(
        this: HTMLElement
      ) {
        const center = parseFloat(this.parentElement!.style.left) * 0.01 * timelineWidth;
        return { left: center - 40, right: center + 40 } as DOMRect;
      });
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(callback: ResizeObserverCallback) {
            observed = callback;
          }
          observe() {}
          disconnect() {}
        }
      );
    });

    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
      timelineWidth = 1000;
    });

    const visible = () =>
      screen.getAllByRole('img').flatMap((marker, i) => {
        const label = marker.firstElementChild as HTMLElement;
        return label.style.visibility === 'hidden' ? [] : [i];
      });

    it('shows every label when there is room', () => {
      render(<CollapsedGapMarkers gaps={crowded} showLabels />);
      expect(visible()).toEqual([0, 1, 2, 3]);
    });

    it('hides labels that would overlap on a narrow timeline and keeps their accessible names', () => {
      timelineWidth = 300;
      render(<CollapsedGapMarkers gaps={crowded} showLabels />);
      // Labels are 45px apart and 80px wide, so only every other one fits.
      expect(visible()).toEqual([0, 2]);
      screen.getAllByRole('img').forEach(marker => expect(marker).toHaveAccessibleName('999ms skipped'));
    });

    it('lays the labels out again when the timeline is resized', () => {
      render(<CollapsedGapMarkers gaps={crowded} showLabels />);
      timelineWidth = 300;
      act(() => observed!([], {} as ResizeObserver));
      expect(visible()).toEqual([0, 2]);
      timelineWidth = 1000;
      act(() => observed!([], {} as ResizeObserver));
      expect(visible()).toEqual([0, 1, 2, 3]);
    });
  });

  it('names no marker for assistive technology when it shows no labels', () => {
    render(<CollapsedGapMarkers gaps={gaps} />);
    expect(screen.queryAllByRole('img')).toHaveLength(0);
  });
});
