// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { Button, Pagination } from 'antd';
import { Link } from 'react-router-dom';
import queryString from 'query-string';

import { fetchedState } from '../../constants';
import { getCachedTrace, useTraces } from '../../hooks/useTraceLoading';
import type { IOtelTrace } from '../../types/otel';
import type { Microseconds } from '../../types/units';
import { toTraceIdHex } from '../../utils/trace-id';
import { formatDuration } from '../../utils/date';
import Ticks from '../TracePage/TraceTimelineViewer/Ticks';
import { getTracePageLink } from '../TracePage/url';

import './SharedTimeline.css';

const SPANS_PER_PAGE = 100;
const MAX_TICKS = 5;

interface ITimeRange {
  start: number;
  duration: number;
  tickCount: number;
}

function TimelineBar({ start, end, range }: { start: Microseconds; end: Microseconds; range: ITimeRange }) {
  const offset = (start - range.start) as Microseconds;
  const duration = (end - start) as Microseconds;
  const description = `Starts at ${formatDuration(offset)}, lasts ${formatDuration(duration)}`;
  const left = (offset / range.duration) * 100;

  return (
    <div className="SharedTimeline--track">
      <Ticks numTicks={range.tickCount} />
      <span
        className="SharedTimeline--bar"
        role="img"
        aria-label={description}
        title={description}
        style={{ left: `min(${left}%, calc(100% - 2px))`, width: `${(duration / range.duration) * 100}%` }}
      />
    </div>
  );
}

function TraceGroup({ trace, range }: { trace: IOtelTrace; range: ITimeRange }) {
  const [expanded, setExpanded] = React.useState(false);
  const [selectedPage, setPage] = React.useState(1);
  const rowsId = React.useId();
  const page = Math.min(selectedPage, Math.max(1, Math.ceil(trace.spans.length / SPANS_PER_PAGE)));
  const offset = (page - 1) * SPANS_PER_PAGE;

  return (
    <section aria-label={`Trace ${trace.traceID}`}>
      <div className="SharedTimeline--row SharedTimeline--summary">
        <div className="SharedTimeline--label">
          <Link to={getTracePageLink(trace.traceID)} title={trace.traceID}>
            {trace.traceName && trace.traceName !== trace.traceID
              ? `${trace.traceName} (${trace.traceID.slice(-8)})`
              : trace.traceID}
          </Link>
          <Button
            type="text"
            size="small"
            aria-expanded={expanded}
            aria-controls={rowsId}
            onClick={() => setExpanded(value => !value)}
          >
            {expanded ? 'Hide spans' : `Show spans (${trace.spans.length})`}
          </Button>
        </div>
        <TimelineBar start={trace.startTime} end={trace.endTime} range={range} />
      </div>
      <div id={rowsId} hidden={!expanded}>
        {expanded &&
          trace.spans.slice(offset, offset + SPANS_PER_PAGE).map(span => (
            <div className="SharedTimeline--row" key={span.spanID}>
              <span className="SharedTimeline--spanLabel">
                {span.resource.serviceName}: {span.name}
              </span>
              <TimelineBar start={span.startTime} end={span.endTime} range={range} />
            </div>
          ))}
        {expanded && trace.spans.length > SPANS_PER_PAGE && (
          <Pagination
            className="SharedTimeline--pagination"
            current={page}
            onChange={setPage}
            pageSize={SPANS_PER_PAGE}
            showSizeChanger={false}
            size="small"
            total={trace.spans.length}
          />
        )}
      </div>
    </section>
  );
}

export default function SharedTimeline({ cohort }: { cohort: string[] }) {
  const traceIDs = React.useMemo(() => {
    const keys = new Map<string, string>();
    for (const id of cohort) {
      const canonical = toTraceIdHex(id).toLowerCase();
      // FileLoader caches legacy imports under their original IDs. Prefer that
      // exact key over a backend lookup, while sharing one query across aliases.
      if (id !== canonical && getCachedTrace(id)) {
        keys.set(canonical, id);
      } else if (!keys.has(canonical)) {
        keys.set(canonical, canonical);
      }
    }
    return Array.from(keys.values());
  }, [cohort]);
  const traces = useTraces(traceIDs);
  const ready = React.useMemo(() => {
    const byId = new Map<string, IOtelTrace>();
    for (const id of traceIDs) {
      const data = traces.get(id)?.data;
      if (data) byId.set(data.traceID, data);
    }
    return Array.from(byId.values()).sort((a, b) => a.startTime - b.startTime);
  }, [traces, traceIDs]);
  const range = ready.reduce(
    ({ start, end }, trace) => ({
      start: Math.min(start, trace.startTime),
      end: Math.max(end, trace.endTime),
    }),
    { start: Infinity, end: -Infinity }
  );
  const duration = Math.max(range.end - range.start, 1) as Microseconds;
  const tickCount = Math.min(MAX_TICKS, Math.floor(duration) + 1);

  return (
    <section className="SharedTimeline" aria-labelledby="shared-timeline-title">
      <h1 id="shared-timeline-title">Shared Trace Timeline</h1>
      {/* Keep the current path so an empty comparison slot stays empty. */}
      {cohort.length > 1 && <Link to={{ search: queryString.stringify({ cohort }) }}>View Comparison</Link>}
      {traceIDs.map(id => {
        const trace = traces.get(id);
        if (trace?.data) return null;
        if (trace?.state === fetchedState.ERROR) {
          return (
            <p key={id} role="alert">
              Could not load trace {id}.
            </p>
          );
        }
        return (
          <p key={id} role="status">
            Loading trace {id}…
          </p>
        );
      })}
      {cohort.length === 0 && <p>Select traces from the search results to view them together.</p>}
      {ready.length > 0 && (
        <>
          <p>Bars are at least 2 pixels wide. Hover over a bar for its start time and duration.</p>
          <div className="SharedTimeline--row SharedTimeline--axis">
            <span>Time since earliest trace</span>
            <div className="SharedTimeline--track">
              <Ticks numTicks={tickCount} startTime={0 as Microseconds} endTime={duration} showLabels />
            </div>
          </div>
          {ready.map(trace => (
            <TraceGroup
              key={trace.traceID}
              trace={trace}
              range={{ start: range.start, duration, tickCount }}
            />
          ))}
        </>
      )}
    </section>
  );
}
