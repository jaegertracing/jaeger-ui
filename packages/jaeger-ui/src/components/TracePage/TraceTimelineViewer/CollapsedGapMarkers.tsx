// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';

import { formatDuration } from '../../../utils/date';
import { Microseconds } from '../../../types/units';
import type { ICollapsedGapLayout } from './collapsedGaps';

import './CollapsedGapMarkers.css';

// Labels whose centers are closer than this share of the timeline width would overlap, so only the
// first of them is shown; every marker still names its duration to assistive technology.
const MIN_LABEL_SPACING = 0.12;

type Props = {
  gaps: ReadonlyArray<ICollapsedGapLayout>;
  showLabels?: boolean;
};

// The gaps come in timeline order, so each label only has to clear the last one shown.
function fittingLabels(gaps: ReadonlyArray<ICollapsedGapLayout>): boolean[] {
  let lastCenter = -Infinity;
  return gaps.map(gap => {
    const center = gap.left + gap.width / 2;
    if (center - lastCenter < MIN_LABEL_SPACING) return false;
    lastCenter = center;
    return true;
  });
}

/** Draws a page tear where the timeline skips a gap in which no span was running. */
export default function CollapsedGapMarkers({ gaps, showLabels = false }: Props) {
  if (!gaps.length) return null;
  const labelFits = showLabels ? fittingLabels(gaps) : [];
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
            {labelFits[i] && (
              <span className="CollapsedGapMarker--label" aria-hidden>
                {skipped}
              </span>
            )}
          </div>
        );
      })}
    </>
  );
}
