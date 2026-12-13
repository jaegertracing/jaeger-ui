// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { Tabs, Tooltip } from 'antd';

import AccordionAttributes from './AccordionAttributes';
import AccordionEvents from './AccordionEvents';
import AccordionLinks from './AccordionLinks';
import AccordionText from './AccordionText';
import DetailState from './DetailState';
import GenAITab, { GenAITabLabel } from './GenAITab';
import { extractGenAiSections } from '../../../../utils/genai/sections';
import { getScopeFields, getSpanFields } from './spanFields';
import StatusPill from './StatusPill';
import { formatDuration, formatDurationCompact } from '../utils';
import LabeledList from '../../../common/LabeledList';
import ClickToCopy from '../../../common/ClickToCopy';
import { formatDisplayTime, STANDARD_DATETIME_FORMAT } from '../../../../utils/date';
import { isGenAISpan } from '../../../../utils/genai';

import { TNil } from '../../../../types';
import { Hyperlink } from '../../../../types/hyperlink';
import { IOtelSpan, IAttributes, IEvent, SpanKind, StatusCode } from '../../../../types/otel';

import './index.css';

type SpanDetailProps = {
  detailState: DetailState;
  linksGetter: ((links: IAttributes, index: number) => Hyperlink[]) | TNil;
  eventItemToggle: (spanID: string, event: IEvent) => void;
  eventsToggle: (spanID: string) => void;
  resourceToggle: (spanID: string) => void;
  span: IOtelSpan;
  attributesToggle: (spanID: string) => void;
  traceStartTime: number;
  warningsToggle: (spanID: string) => void;
  spanFieldsToggle: (spanID: string) => void;
  scopeToggle: (spanID: string) => void;
  linksToggle: (spanID: string) => void;
  focusSpan: (uiFind: string) => void;
  currentViewRangeTime: [number, number];
  traceDuration: number;
  useOtelTerms: boolean;
  eventsInitialVisibleCount?: number;
};

export default function SpanDetail(props: SpanDetailProps) {
  const {
    detailState,
    linksGetter,
    eventItemToggle,
    eventsToggle,
    resourceToggle,
    span,
    attributesToggle,
    traceStartTime,
    warningsToggle,
    spanFieldsToggle,
    scopeToggle,
    linksToggle,
    focusSpan,
    currentViewRangeTime,
    traceDuration,
    useOtelTerms,
    eventsInitialVisibleCount,
  } = props;

  const {
    isAttributesOpen,
    isResourceOpen,
    isSpanFieldsOpen,
    isScopeOpen,
    events: eventsState,
    isWarningsOpen,
    isLinksOpen,
  } = detailState;
  const spanFields = React.useMemo(() => getSpanFields(span), [span]);
  const scopeFields = React.useMemo(() => getScopeFields(span), [span]);
  const warnings = span.warnings;

  // Get links for display in AccordionLinks
  const links = span.links || [];

  // Display labels based on terminology flag
  const attributesLabel = useOtelTerms ? 'Attributes' : 'Tags';
  const resourceLabel = useOtelTerms ? 'Resource' : 'Process';

  const genAiSections = React.useMemo(
    () => (isGenAISpan(span) ? extractGenAiSections(span.attributes) : []),
    [span]
  );
  const showGenAITab = genAiSections.some(section => section.type !== 'other');

  const detailsContent = (
    <div>
      <div className="ub-mb1">
        <AccordionAttributes
          data={span.attributes}
          label={attributesLabel}
          linksGetter={linksGetter}
          isOpen={isAttributesOpen}
          onToggle={() => attributesToggle(span.spanID)}
        />
        {span.resource.attributes && span.resource.attributes.size > 0 && (
          <AccordionAttributes
            data={span.resource.attributes}
            label={resourceLabel}
            linksGetter={linksGetter}
            isOpen={isResourceOpen}
            onToggle={() => resourceToggle(span.spanID)}
          />
        )}
        {scopeFields.size > 0 && (
          <AccordionAttributes
            data={scopeFields}
            label="Scope"
            linksGetter={null}
            isOpen={isScopeOpen}
            onToggle={() => scopeToggle(span.spanID)}
          />
        )}
        {spanFields.size > 0 && (
          <AccordionAttributes
            data={spanFields}
            label="Span"
            linksGetter={null}
            isOpen={isSpanFieldsOpen}
            onToggle={() => spanFieldsToggle(span.spanID)}
          />
        )}
      </div>
      {span.events && span.events.length > 0 && (
        <AccordionEvents
          linksGetter={linksGetter}
          events={span.events}
          isOpen={eventsState.isOpen}
          openedItems={eventsState.openedItems}
          onToggle={() => eventsToggle(span.spanID)}
          onItemToggle={eventItem => eventItemToggle(span.spanID, eventItem)}
          timestamp={traceStartTime}
          currentViewRangeTime={currentViewRangeTime}
          traceDuration={traceDuration}
          spanID={span.spanID}
          useOtelTerms={useOtelTerms}
          initialVisibleCount={eventsInitialVisibleCount}
        />
      )}
      {warnings && warnings.length > 0 && (
        <AccordionText
          className="AccordianWarnings"
          headerClassName="AccordianWarnings--header"
          label={<span className="AccordianWarnings--label">Warnings</span>}
          data={warnings}
          isOpen={isWarningsOpen}
          onToggle={() => warningsToggle(span.spanID)}
        />
      )}
      {links && links.length > 0 && (
        <AccordionLinks
          data={links}
          isOpen={isLinksOpen}
          onToggle={() => linksToggle(span.spanID)}
          focusSpan={focusSpan}
          useOtelTerms={useOtelTerms}
        />
      )}
    </div>
  );

  // Each ID control is keyed by its ID, because a side panel that shows another span keeps the
  // control mounted, and its "Copied" feedback would then stand beside an ID that was not copied.
  const idsLine = (
    <small className="SpanDetail--debugInfo">
      <span className="SpanDetail--debugItem">
        <span className="SpanDetail--debugLabel" data-label="SpanID:" />{' '}
        <ClickToCopy key={span.spanID} text={span.spanID}>
          {span.spanID}
        </ClickToCopy>
      </span>
      {span.parentSpanID && (
        <span className="SpanDetail--debugItem">
          <span className="SpanDetail--debugLabel" data-label="ParentID:" />{' '}
          <ClickToCopy key={span.parentSpanID} text={span.parentSpanID}>
            {span.parentSpanID}
          </ClickToCopy>
        </span>
      )}
    </small>
  );

  // The overview holds the fields of the span that are short and bounded. A field without a value
  // has no item.
  const overviewItems = [
    {
      key: 'start',
      label: 'Start',
      value: (
        <Tooltip title={formatDisplayTime(span.startTime, STANDARD_DATETIME_FORMAT)}>
          <span>+{formatDuration(span.relativeStartTime)}</span>
        </Tooltip>
      ),
    },
    { key: 'duration', label: 'Duration', value: formatDurationCompact(span.duration) },
    ...(span.kind === SpanKind.UNSPECIFIED
      ? []
      : [{ key: 'kind', label: 'Kind', value: span.kind.toLowerCase() }]),
    ...(span.status.code === StatusCode.UNSET
      ? []
      : [{ key: 'status', label: 'Status', value: <StatusPill status={span.status.code} /> }]),
  ];

  const overview = (
    <div className="SpanDetail--overview" role="group" aria-label="Span overview">
      <LabeledList dividerClassName="SpanDetail--divider" items={overviewItems} />
      {span.status.message && <div className="SpanDetail--statusMessage">{span.status.message}</div>}
    </div>
  );

  const tabs = [
    ...(showGenAITab
      ? [
          {
            key: 'genai',
            label: <GenAITabLabel span={span} sections={genAiSections} />,
            children: <GenAITab span={span} />,
          },
        ]
      : []),
    { key: 'details', label: 'Details', children: detailsContent },
  ].map(tab => ({
    ...tab,
    children: (
      <>
        {overview}
        {tab.children}
        {idsLine}
      </>
    ),
  }));

  if (tabs.length === 1) return tabs[0].children;
  return (
    <Tabs
      key={span.spanID}
      className="SpanDetail--tabs"
      size="small"
      defaultActiveKey={tabs[0].key}
      items={tabs}
    />
  );
}
