// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React, { useCallback } from 'react';

import SpanDetail from '../SpanDetail';
import DetailState from '../SpanDetail/DetailState';
import getLinks from '../../../../model/link-patterns';
import { IAttributes, IEvent, IOtelSpan, IOtelTrace } from '../../../../types/otel';
import { useTraceTimelineStore } from '../store';
import useFocusSpan from '../useFocusSpan';
import {
  trackDetailLogItemToggle,
  trackDetailLogsToggle,
  trackDetailProcessToggle,
  trackDetailTagsToggle,
} from '../store.track';

import './index.css';

type TProps = {
  trace: IOtelTrace;
  // The span of the trace whose detail the panel shows.
  span: IOtelSpan;
  currentViewRangeTime: [number, number];
  useOtelTerms: boolean;
};

export default function SpanDetailSidePanel(props: TProps) {
  const { trace, span, currentViewRangeTime, useOtelTerms } = props;
  const detailStates = useTraceTimelineStore(s => s.detailStates);
  const zustandDetailLogItemToggle = useTraceTimelineStore(s => s.detailLogItemToggle);
  const zustandDetailLogsToggle = useTraceTimelineStore(s => s.detailLogsToggle);
  const zustandDetailProcessToggle = useTraceTimelineStore(s => s.detailProcessToggle);
  const detailReferencesToggle = useTraceTimelineStore(s => s.detailReferencesToggle);
  const zustandDetailTagsToggle = useTraceTimelineStore(s => s.detailTagsToggle);
  const detailWarningsToggle = useTraceTimelineStore(s => s.detailWarningsToggle);
  const detailSpanFieldsToggle = useTraceTimelineStore(s => s.detailSpanFieldsToggle);
  const detailScopeToggle = useTraceTimelineStore(s => s.detailScopeToggle);
  const focusSpan = useFocusSpan(trace);

  // Each tracker reads the pre-update state, so it runs before the store action.
  const detailLogItemToggle = useCallback(
    (spanID: string, logItem: IEvent) => {
      trackDetailLogItemToggle(spanID, logItem);
      zustandDetailLogItemToggle(spanID, logItem);
    },
    [zustandDetailLogItemToggle]
  );

  const detailLogsToggle = useCallback(
    (spanID: string) => {
      trackDetailLogsToggle(spanID);
      zustandDetailLogsToggle(spanID);
    },
    [zustandDetailLogsToggle]
  );

  const detailProcessToggle = useCallback(
    (spanID: string) => {
      trackDetailProcessToggle(spanID);
      zustandDetailProcessToggle(spanID);
    },
    [zustandDetailProcessToggle]
  );

  const detailTagsToggle = useCallback(
    (spanID: string) => {
      trackDetailTagsToggle(spanID);
      zustandDetailTagsToggle(spanID);
    },
    [zustandDetailTagsToggle]
  );

  // A span that the panel shows because no span is selected has no detailStates entry. When the user
  // first interacts with an accordion of such a span, the reducer creates the entry (since
  // detailSubsectionToggle auto-initialises). This is intentional: the span then becomes explicitly
  // selected and gains selection highlight.
  const detailState = detailStates.get(span.spanID) ?? DetailState.forDetailPanelMode('sidepanel');

  const linksGetter = (attributes: IAttributes, index: number) => getLinks(span, attributes, index, trace);

  return (
    <div className="SpanDetailSidePanel">
      <div className="SpanDetailSidePanel--body">
        <SpanDetail
          detailState={detailState}
          linksGetter={linksGetter}
          eventItemToggle={detailLogItemToggle}
          eventsToggle={detailLogsToggle}
          resourceToggle={detailProcessToggle}
          span={span}
          attributesToggle={detailTagsToggle}
          traceStartTime={trace.startTime}
          warningsToggle={detailWarningsToggle}
          spanFieldsToggle={detailSpanFieldsToggle}
          scopeToggle={detailScopeToggle}
          linksToggle={detailReferencesToggle}
          focusSpan={focusSpan}
          currentViewRangeTime={currentViewRangeTime}
          traceDuration={trace.duration}
          useOtelTerms={useOtelTerms}
          eventsInitialVisibleCount={10}
        />
      </div>
    </div>
  );
}
