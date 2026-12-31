// Copyright (c) 2026 The Jaeger Authors.
// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import _sortBy from 'lodash/sortBy';

import AccordionAttributes from './AccordionAttributes';
import { formatDuration } from '../../../../utils/date';
import { TNil } from '../../../../types';
import { Hyperlink } from '../../../../types/hyperlink';
import { IEvent, IAttributes } from '../../../../types/otel';

import './EventList.css';

type EventListProps = {
  linksGetter?: ((pairs: IAttributes, index: number) => Hyperlink[]) | TNil;
  events: ReadonlyArray<IEvent>;
  // A list without this handler is static: no event can be opened, and the list has neither the
  // range control nor the "show N more" button, so it takes no view range and shows every event.
  onItemToggle?: (event: IEvent) => void;
  openedItems?: Set<IEvent>;
  timestamp: number;
  spanStartTime?: number;
  currentViewRangeTime?: [number, number];
  traceDuration?: number;
  initialVisibleCount?: number;
  useOtelTerms: boolean;
};

/**
 * The list of the events of a span, each of which opens to show its attributes. At first an
 * interactive list shows only the events inside the view range of the timeline.
 */
export default function EventList({
  linksGetter,
  events,
  openedItems,
  onItemToggle,
  timestamp,
  spanStartTime,
  currentViewRangeTime,
  traceDuration,
  initialVisibleCount = 3,
  useOtelTerms,
}: EventListProps) {
  const [showOutOfRangeEvents, setShowOutOfRangeEvents] = React.useState(false);
  const [showAllEvents, setShowAllEvents] = React.useState(false);
  const [relativeToSpan, setRelativeToSpan] = React.useState(false);
  const interactive = Boolean(onItemToggle);
  const canUseSpanRelative = interactive && spanStartTime !== undefined;
  const useSpanRelative = canUseSpanRelative && relativeToSpan;
  const timestampOrigin = useSpanRelative ? spanStartTime : timestamp;

  const inRangeEvents = React.useMemo(() => {
    if (!interactive || !currentViewRangeTime || traceDuration === undefined) return events;
    const viewStartAbsolute = timestamp + currentViewRangeTime[0] * traceDuration;
    const viewEndAbsolute = timestamp + currentViewRangeTime[1] * traceDuration;
    return events.filter(event => {
      return event.timestamp >= viewStartAbsolute && event.timestamp <= viewEndAbsolute;
    });
  }, [interactive, events, timestamp, currentViewRangeTime, traceDuration]);

  const eventsToDisplay = showOutOfRangeEvents ? events : inRangeEvents;
  const inRangeCount = inRangeEvents.length;
  const totalCount = events.length;

  let inRangeCountText: string | null = null;
  let toggleLink: React.ReactNode = null;

  if (!showOutOfRangeEvents && inRangeCount < totalCount) {
    inRangeCountText = `${inRangeCount} of ${totalCount}`;
    toggleLink = (
      <button type="button" className="EventList--toggle" onClick={() => setShowOutOfRangeEvents(true)}>
        show all
      </button>
    );
  } else if (showOutOfRangeEvents && inRangeCount < totalCount) {
    toggleLink = (
      <button type="button" className="EventList--toggle" onClick={() => setShowOutOfRangeEvents(false)}>
        show in range
      </button>
    );
  }

  return (
    <div>
      <small className="EventList--timestampNote">
        {useOtelTerms ? 'Event' : 'Log'} timestamps are relative to the start time of{' '}
        {useSpanRelative ? 'this span' : 'the full trace'}.
        {canUseSpanRelative && (
          <>
            {' '}
            <button
              type="button"
              className="EventList--toggle"
              onClick={() => setRelativeToSpan(current => !current)}
            >
              {useSpanRelative ? 'relative to trace' : 'relative to span'}
            </button>
          </>
        )}
      </small>
      {toggleLink && (
        <div className="ub-mb1">
          {inRangeCountText && <strong>{inRangeCountText}</strong>} {toggleLink}
        </div>
      )}
      {(() => {
        const sortedEvents = _sortBy(eventsToDisplay, event => event.timestamp);
        const visibleLogs =
          interactive && !showAllEvents && sortedEvents.length > initialVisibleCount
            ? sortedEvents.slice(0, initialVisibleCount)
            : sortedEvents;
        return visibleLogs.map((event, i) => {
          const offset = event.timestamp - timestampOrigin;
          const durationLabel =
            useSpanRelative && offset < 0
              ? `-${formatDuration(Math.abs(offset) as IEvent['timestamp'])}`
              : formatDuration(offset as IEvent['timestamp']);
          const labelContent = useOtelTerms ? `${event.name} (${durationLabel})` : durationLabel;
          return (
            <AccordionAttributes
              // `i` is necessary in the key because timestamps can repeat

              key={`${event.timestamp}-${i}`}
              className={i < visibleLogs.length - 1 ? 'ub-mb1' : null}
              data={event.attributes}
              highContrast
              interactive={interactive}
              isOpen={openedItems ? openedItems.has(event) : false}
              label={labelContent}
              linksGetter={linksGetter}
              onToggle={onItemToggle ? () => onItemToggle(event) : null}
            />
          );
        });
      })()}
      {interactive && _sortBy(eventsToDisplay, event => event.timestamp).length > initialVisibleCount && (
        <div>
          {!showAllEvents ? (
            <button
              type="button"
              className="EventList--toggle"
              onClick={() => {
                setShowAllEvents(true);
              }}
            >
              {`show ${eventsToDisplay.length - initialVisibleCount} more`}
            </button>
          ) : (
            <button
              type="button"
              className="EventList--toggle"
              onClick={() => {
                setShowAllEvents(false);
              }}
            >
              show fewer
            </button>
          )}
        </div>
      )}
    </div>
  );
}
