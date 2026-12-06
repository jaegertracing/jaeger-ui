// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';

import { formatDurationTickLabel, formatDurationTickLabels } from '../../../utils/date';
import { TNil } from '../../../types';
import { IOtelSpan } from '../../../types/otel';
import { Microseconds } from '../../../types/units';

import './Ticks.css';

// The last label is right-anchored so the final interval needs ~2× a single label's width.
const MIN_LABEL_SPACING_PX = 130;

// Labels ticks that are unevenly spaced in time with the precision that the closest pair needs.
function formatUnevenTickLabels(tickTimes: ReadonlyArray<number>): string[] {
  let minDistance = Infinity;
  for (let i = 1; i < tickTimes.length; i++) {
    minDistance = Math.min(minDistance, tickTimes[i] - tickTimes[i - 1]);
  }
  const tickDistance = Number.isFinite(minDistance) ? minDistance : 0;
  return tickTimes.map(time => formatDurationTickLabel(time as Microseconds, tickDistance));
}

type TicksProps = {
  numTicks: number;
  showLabels?: boolean | TNil;
  startTime?: IOtelSpan['startTime'] | TNil;
  endTime?: IOtelSpan['endTime'] | TNil;
  // The time at each tick, when the ticks are not evenly spaced in time (collapsed gaps).
  tickTimes?: ReadonlyArray<number> | TNil;
};

export default function Ticks({
  endTime = null,
  numTicks,
  showLabels = null,
  startTime = null,
  tickTimes = null,
}: TicksProps) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = React.useState(0);

  React.useLayoutEffect(() => {
    if (!showLabels || !containerRef.current) return undefined;
    const el = containerRef.current;
    setContainerWidth(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(entries => {
      setContainerWidth(entries[0].contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [showLabels]);

  let labels: string[] | undefined;
  if (showLabels && tickTimes) {
    labels = formatUnevenTickLabels(tickTimes);
  } else if (showLabels) {
    labels = formatDurationTickLabels(
      (startTime || 0) as Microseconds,
      (endTime || 0) as Microseconds,
      numTicks
    );
  }

  let labelStep = 1;
  if (labels && containerWidth > 0 && numTicks > 1) {
    const tickSpacing = containerWidth / (numTicks - 1);
    while (tickSpacing * labelStep < MIN_LABEL_SPACING_PX && labelStep < numTicks) {
      labelStep *= 2;
    }
  }

  const ticks: React.ReactNode[] = [];
  for (let i = 0; i < numTicks; i++) {
    const portion = i / (numTicks - 1);
    const isLast = i === numTicks - 1;
    const showLabel = labels != null && (i === 0 || isLast || i % labelStep === 0);
    if (labels && !showLabel) continue;
    ticks.push(
      <div
        key={portion}
        className="Ticks--tick"
        style={{
          left: `${portion * 100}%`,
        }}
      >
        {showLabel && (
          <span className={`Ticks--tickLabel ${portion >= 1 ? 'isEndAnchor' : ''}`}>{labels![i]}</span>
        )}
      </div>
    );
  }
  return (
    <div className="Ticks" ref={containerRef}>
      {ticks}
    </div>
  );
}
