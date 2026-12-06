// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';

import { formatDuration } from '../../../utils/date';
import { Microseconds } from '../../../types/units';
import type { ICollapsedGapLayout } from './collapsedGaps';

import './CollapsedGapMarkers.css';

type Props = {
  gaps: ReadonlyArray<ICollapsedGapLayout>;
  showLabels?: boolean;
};

/** Draws a page tear where the timeline skips a gap in which no span was running. */
export default function CollapsedGapMarkers({ gaps, showLabels = false }: Props) {
  if (!gaps.length) return null;
  return (
    <>
      {gaps.map(gap => {
        const skipped = `${formatDuration(gap.duration as Microseconds)} skipped`;
        return (
          <div
            key={gap.left}
            className="CollapsedGapMarker"
            style={{ left: `${gap.left * 100}%`, width: `${gap.width * 100}%` }}
            title={showLabels ? skipped : undefined}
            data-testid="collapsed-gap"
          >
            {showLabels && <span className="CollapsedGapMarker--label">{skipped}</span>}
          </div>
        );
      })}
    </>
  );
}
