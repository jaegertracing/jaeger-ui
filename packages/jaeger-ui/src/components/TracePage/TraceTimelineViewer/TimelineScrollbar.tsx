// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { TUpdateViewRangeTimeFunction } from '../types';

import './TimelineScrollbar.css';

type TimelineScrollbarProps = {
  nameColumnWidth: number;
  timelineColumnWidth: number;
  updateViewRangeTime: TUpdateViewRangeTimeFunction;
  viewEnd: number;
  viewStart: number;
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export default function TimelineScrollbar(props: TimelineScrollbarProps) {
  const { nameColumnWidth, timelineColumnWidth, updateViewRangeTime, viewEnd, viewStart } = props;
  const trackRef = React.useRef<HTMLDivElement>(null);
  const dragCleanupRef = React.useRef<(() => void) | null>(null);

  React.useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  if (viewStart <= 0 && viewEnd >= 1) {
    return null;
  }

  const span = Math.max(0, Math.min(1, viewEnd - viewStart));
  const maxStart = Math.max(0, 1 - span);

  const handleTrackPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !trackRef.current) return;
    const rect = trackRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;

    const clickRatio = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    const nextStart = clamp(clickRatio - span / 2, 0, maxStart);
    updateViewRangeTime(nextStart, nextStart + span, 'timeline-scrollbar');
  };

  const handleThumbPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !trackRef.current) return;
    event.stopPropagation();

    const rect = trackRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;

    const originX = event.clientX;
    const originStart = viewStart;

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const deltaRatio = (moveEvent.clientX - originX) / rect.width;
      const nextStart = clamp(originStart + deltaRatio, 0, maxStart);
      updateViewRangeTime(nextStart, nextStart + span, 'timeline-scrollbar');
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      dragCleanupRef.current = null;
    };

    dragCleanupRef.current?.();
    dragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    event.stopPropagation();
    const step = Math.max(span * 0.1, 0.01);
    const delta = event.key === 'ArrowRight' ? step : -step;
    const nextStart = clamp(viewStart + delta, 0, maxStart);
    updateViewRangeTime(nextStart, nextStart + span, 'timeline-scrollbar');
  };

  const valueNow = maxStart > 0 ? Math.round((viewStart / maxStart) * 100) : 0;

  return (
    <div
      className="TimelineScrollbar"
      style={{
        marginLeft: `${nameColumnWidth * 100}%`,
        width: `${timelineColumnWidth * 100}%`,
      }}
    >
      <div
        ref={trackRef}
        className="TimelineScrollbar--track"
        role="scrollbar"
        tabIndex={0}
        aria-label="Timeline horizontal scrollbar"
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={valueNow}
        onPointerDown={handleTrackPointerDown}
        onKeyDown={handleKeyDown}
      >
        <div
          className="TimelineScrollbar--thumb"
          style={{
            left: `min(${viewStart * 100}%, calc(100% - 16px))`,
            width: `${span * 100}%`,
          }}
          onPointerDown={handleThumbPointerDown}
        />
      </div>
    </div>
  );
}
