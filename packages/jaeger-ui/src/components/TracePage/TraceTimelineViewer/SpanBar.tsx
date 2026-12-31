// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React, { useMemo, useState } from 'react';
import { Popover } from 'antd';
import _groupBy from 'lodash/groupBy';

import EventMarkerPopover from './EventMarkerPopover';
import LazyTooltip from './LazyTooltip';

import { ViewedBoundsFunctionType } from './utils';
import { TNil } from '../../../types';
import { CriticalPathSection } from '../../../types/critical_path';
import { IEvent, IOtelSpan } from '../../../types/otel';

import './SpanBar.css';

type TSpanBarProps = {
  color: string;
  hintSide: string;
  // onClick: (evt: React.MouseEvent<any>) => void;
  onClick?: (evt: React.MouseEvent<any>) => void;
  criticalPath: CriticalPathSection[];
  viewEnd: number;
  viewStart: number;
  getViewedBounds: ViewedBoundsFunctionType;
  rpc:
    | {
        viewStart: number;
        viewEnd: number;
        color: string;
      }
    | TNil;
  traceStartTime: number;
  span: IOtelSpan;
  longLabel: string;
  shortLabel: string;
  useOtelTerms: boolean;
};

function toPercent(value: number) {
  return `${(value * 100).toFixed(1)}%`;
}

function toPercentInDecimal(value: number) {
  return `${value * 100}%`;
}

// Critical path segments that are closer than this share of the timeline are drawn as one. It is
// about one pixel on a wide screen.
const MIN_SEGMENT_GAP = 1 / 2000;

/**
 * The segments that a bar draws for its critical path sections, from left to right. A bar can have
 * tens of thousands of sections, so sections outside the view are left out and sections that are
 * too close to be told apart are joined, which limits the number of elements. The positions are
 * relative to the view, so zooming in separates the joined sections again.
 */
function getCriticalPathSegments(
  criticalPath: ReadonlyArray<CriticalPathSection>,
  getViewedBounds: ViewedBoundsFunctionType
): { start: number; end: number }[] {
  const visible = criticalPath
    .map(({ sectionStart, sectionEnd }) => getViewedBounds(sectionStart, sectionEnd))
    .filter(({ start, end }) => !(end < 0 || start > 1))
    .sort((a, b) => a.start - b.start);
  const segments: { start: number; end: number }[] = [];
  for (const { start, end } of visible) {
    const previous = segments[segments.length - 1];
    if (previous && start - previous.end < MIN_SEGMENT_GAP) {
      previous.end = Math.max(previous.end, end);
    } else {
      segments.push({ start, end });
    }
  }
  return segments;
}

function SpanBarCriticalPath(props: { criticalPathViewStart: number; criticalPathViewEnd: number }) {
  return (
    <LazyTooltip
      data-testid="SpanBar--criticalPath"
      className="SpanBar--criticalPath"
      style={{
        background: 'var(--critical-path-color)',
        left: toPercentInDecimal(props.criticalPathViewStart),
        width: toPercentInDecimal(props.criticalPathViewEnd - props.criticalPathViewStart),
      }}
      title={
        <div>
          A segment on the <em>critical path</em> of the overall trace/request/workflow.
        </div>
      }
    />
  );
}

function SpanBar(props: TSpanBarProps) {
  const {
    criticalPath,
    viewEnd,
    viewStart,
    getViewedBounds,
    color,
    hintSide,
    onClick,
    rpc,
    traceStartTime,
    span,
    shortLabel,
    longLabel,
    useOtelTerms,
  } = props;

  // group events based on timestamps
  const eventGroups = _groupBy(span.events, (event: IEvent) => {
    const posPercent = getViewedBounds(event.timestamp, event.timestamp).start;
    // round to the nearest 0.2%
    return toPercent(Math.round(posPercent * 500) / 500);
  });

  // Hovering the bar renders it again to change the label, which must not rebuild the segments.
  const criticalPathSegments = useMemo(
    () => (criticalPath ? getCriticalPathSegments(criticalPath, getViewedBounds) : []),
    [criticalPath, getViewedBounds]
  );

  const [label, setLabel] = useState(shortLabel);

  const setShortLabel = () => {
    setLabel(shortLabel);
  };

  const setLongLabel = () => {
    setLabel(longLabel);
  };

  return (
    <div
      className="SpanBar--wrapper"
      onClick={onClick}
      onMouseOut={setShortLabel}
      onMouseOver={setLongLabel}
      aria-hidden
    >
      <div
        aria-label={label}
        className="SpanBar--bar"
        style={{
          background: color,
          left: toPercent(viewStart),
          width: toPercent(viewEnd - viewStart),
        }}
      >
        <div className={`SpanBar--label is-${hintSide}`}>{label}</div>
      </div>
      <div>
        {Object.keys(eventGroups).map(positionKey => (
          <Popover
            key={positionKey}
            arrow={{ pointAtCenter: true }}
            classNames={{ root: 'SpanBar--logHint' }}
            placement="topLeft"
            content={
              <EventMarkerPopover
                events={eventGroups[positionKey]}
                timestamp={traceStartTime}
                useOtelTerms={useOtelTerms}
              />
            }
          >
            <div
              data-testid="SpanBar--logMarker"
              className="SpanBar--logMarker"
              style={{ left: positionKey, zIndex: 3 }}
            />
          </Popover>
        ))}
      </div>
      {rpc && (
        <div
          className="SpanBar--rpc"
          style={{
            background: rpc.color,
            left: toPercent(rpc.viewStart),
            width: toPercent(rpc.viewEnd - rpc.viewStart),
          }}
        />
      )}
      {criticalPathSegments.map(({ start, end }, index) => (
        <SpanBarCriticalPath key={index} criticalPathViewStart={start} criticalPathViewEnd={end} />
      ))}
    </div>
  );
}

export default SpanBar;
