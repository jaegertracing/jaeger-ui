// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';

import EventList from './SpanDetail/AccordionEvents';
import { IEvent } from '../../../types/otel';

import './EventMarkerPopover.css';

type EventMarkerPopoverProps = {
  events: ReadonlyArray<IEvent>;
  timestamp: number;
  useOtelTerms: boolean;
};

/**
 * The content of the popover of an event marker on a span bar: a static list of all the events of
 * the marker, under a header that states their count.
 */
export default function EventMarkerPopover({ events, timestamp, useOtelTerms }: EventMarkerPopoverProps) {
  return (
    <div className="EventMarkerPopover">
      <div className="EventMarkerPopover--header">
        <strong>
          {useOtelTerms ? 'Events' : 'Logs'} ({events.length})
        </strong>
      </div>
      <div className="EventMarkerPopover--content">
        <EventList events={events} timestamp={timestamp} useOtelTerms={useOtelTerms} />
      </div>
    </div>
  );
}
