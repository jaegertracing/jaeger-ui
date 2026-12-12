// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { TUpdateViewRangeTimeFunction } from '../types';

import './TimelineScrollbar.css';

type TimelineScrollbarProps = {
  ariaControls?: string;
  nameColumnWidth: number;
  timelineColumnWidth: number;
  updateViewRangeTime: TUpdateViewRangeTimeFunction;
  viewEnd: number;
  viewStart: number;
};

const MIN_THUMB_WIDTH_PX = 16;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export default function TimelineScrollbar(props: TimelineScrollbarProps) {
  const { ariaControls, nameColumnWidth, timelineColumnWidth, updateViewRangeTime, viewEnd, viewStart } =
    props;
  const trackRef = React.useRef<HTMLDivElement>(null);
  const dragCleanupRef = React.useRef<(() => void) | null>(null);
  const [trackWidth, setTrackWidth] = React.useState(0);
  const isVisible = !(viewStart <= 0 && viewEnd >= 1);

  React.useLayoutEffect(() => {
    if (!isVisible) return;
    const el = trackRef.current;
    if (!el) return;
    const updateWidth = () => setTrackWidth(el.getBoundingClientRect().width);
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isVisible]);

  React.useEffect(() => {
    if (!isVisible) {
      dragCleanupRef.current?.();
    }
  }, [isVisible]);

  React.useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  if (!isVisible) {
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

    const thumbWidth = Math.max(span * rect.width, MIN_THUMB_WIDTH_PX);
    const travelDistance = rect.width - thumbWidth;
    if (travelDistance <= 0 || maxStart <= 0) return;

    dragCleanupRef.current?.();

    const originX = event.clientX;
    const originStart = viewStart;
    const activePointerId = event.pointerId;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.userSelect = 'none';
    let latestStart = originStart;
    let rafId: number | null = null;

    const handlePointerMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== activePointerId) return;
      const deltaX = moveEvent.clientX - originX;
      latestStart = clamp(originStart + (deltaX / travelDistance) * maxStart, 0, maxStart);
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        updateViewRangeTime(latestStart, latestStart + span);
      });
    };

    const handlePointerUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== activePointerId) return;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      updateViewRangeTime(latestStart, latestStart + span, 'timeline-scrollbar');
      cleanup();
    };

    const handlePointerCancel = (cancelEvent: PointerEvent) => {
      if (cancelEvent.pointerId !== activePointerId) return;
      cleanup();
    };

    const cleanup = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      document.body.style.userSelect = prevUserSelect;
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
      dragCleanupRef.current = null;
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);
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

  const clampedStart = clamp(viewStart, 0, maxStart);
  const valueNow = maxStart > 0 ? Math.round((clampedStart / maxStart) * 100) : 0;
  const thumbWidthPx = trackWidth > 0 ? Math.max(span * trackWidth, MIN_THUMB_WIDTH_PX) : 0;
  const travelDistancePx = trackWidth > 0 ? Math.max(0, trackWidth - thumbWidthPx) : 0;
  const thumbLeft =
    trackWidth > 0 && maxStart > 0
      ? `${(clampedStart / maxStart) * travelDistancePx}px`
      : `min(${clampedStart * 100}%, calc(100% - ${MIN_THUMB_WIDTH_PX}px))`;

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
        aria-controls={ariaControls}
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
            left: thumbLeft,
            width: `${span * 100}%`,
          }}
          onPointerDown={handleThumbPointerDown}
        />
      </div>
    </div>
  );
}
