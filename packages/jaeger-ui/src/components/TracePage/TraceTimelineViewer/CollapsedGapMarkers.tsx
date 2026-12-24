// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';

import { formatDuration } from '../../../utils/date';
import { Microseconds } from '../../../types/units';
import type { ICollapsedGapLayout, IHiddenGaps } from './collapsedGaps';

import './CollapsedGapMarkers.css';

// The space, in pixels, kept between two visible labels.
const LABEL_SPACING_PX = 4;

type Props = {
  gaps: ReadonlyArray<ICollapsedGapLayout>;
  showLabels?: boolean;
  // The gaps in the view that are too narrow for a marker, which a note in the corner counts.
  hiddenGaps?: IHiddenGaps;
};

/**
 * Hides each label that would touch the last visible one, measured as rendered, so that labels
 * never overlap at any timeline width. The gaps come in timeline order.
 */
function hideOverlappingLabels(labels: ReadonlyArray<HTMLElement | null>) {
  let lastRight = -Infinity;
  labels.forEach(label => {
    if (!label) return;
    const { left, right } = label.getBoundingClientRect();
    const fits = left >= lastRight + LABEL_SPACING_PX;
    label.style.visibility = fits ? '' : 'hidden';
    if (fits) lastRight = right;
  });
}

/** Draws a page tear where the timeline skips a gap in which no span was running. */
export default function CollapsedGapMarkers({ gaps, showLabels = false, hiddenGaps }: Props) {
  const labelsRef = React.useRef<(HTMLSpanElement | null)[]>([]);

  React.useLayoutEffect(() => {
    const labels = labelsRef.current.slice(0, gaps.length);
    const container = labels.find(Boolean)?.parentElement?.parentElement;
    if (!showLabels || !container) return undefined;
    hideOverlappingLabels(labels);
    // The timeline column can be resized, which changes the room between labels.
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => hideOverlappingLabels(labels));
    observer.observe(container);
    return () => observer.disconnect();
  }, [gaps, showLabels]);

  const hiddenCount = hiddenGaps?.count ?? 0;
  if (!gaps.length && !hiddenCount) return null;
  return (
    <>
      {gaps.map((gap, i) => {
        const skipped = `${formatDuration(gap.duration as Microseconds)} skipped`;
        return (
          <div
            key={gap.left}
            className="CollapsedGapMarker"
            style={{ left: `${gap.left * 100}%`, width: `${gap.width * 100}%` }}
            role={showLabels ? 'img' : undefined}
            aria-label={showLabels ? skipped : undefined}
            data-testid="collapsed-gap"
          >
            {showLabels && (
              <span
                className="CollapsedGapMarker--label"
                aria-hidden
                ref={label => {
                  labelsRef.current[i] = label;
                }}
              >
                {skipped}
              </span>
            )}
          </div>
        );
      })}
      {/* The note comes after the markers, so that it is painted over a marker that it meets. */}
      {hiddenCount > 0 && (
        <span className="CollapsedGapMarkers--hidden" role="note" data-testid="collapsed-gaps-hidden">
          {`+${hiddenCount} ${hiddenCount === 1 ? 'gap' : 'gaps'} too narrow to draw, `}
          {`${formatDuration(hiddenGaps!.duration as Microseconds)} skipped; zoom in to see them`}
        </span>
      )}
    </>
  );
}
