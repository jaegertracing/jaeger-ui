// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { Divider, Tabs } from 'antd';

import { IoLinkOutline } from 'react-icons/io5';
import AccordionAttributes from './AccordionAttributes';
import AccordionEvents from './AccordionEvents';
import AccordionLinks from './AccordionLinks';
import AccordionText from './AccordionText';
import DetailState from './DetailState';
import GenAITab from './GenAITab';
import { extractGenAiSections } from '../../../../utils/genai/sections';
import type { ValueRenderer } from './valueRenderer';
import { getScopeFields, getSpanFields, STATUS_CODE_FIELD } from './spanFields';
import StatusPill from './StatusPill';
import { formatDuration, formatDurationCompact } from '../utils';
import LabeledList from '../../../common/LabeledList';
import CopyIcon from '../../../common/CopyIcon';
import NewWindowIcon from '../../../common/NewWindowIcon';
import { isGenAISpan } from '../../../../utils/genai';
import { getSpanLinks } from '../../../../model/link-patterns';
import { getTargetEmptyOrBlank } from '../../../../utils/config/get-target';

import { TNil } from '../../../../types';
import { Hyperlink } from '../../../../types/hyperlink';
import { IOtelSpan, IAttributes, IEvent, StatusCode } from '../../../../types/otel';

import './index.css';

// The status code row holds "ok" or "error"; getSpanFields() adds no row for an unset status.
const SPAN_FIELD_RENDERERS: ReadonlyMap<string, ValueRenderer> = new Map([
  [
    STATUS_CODE_FIELD,
    value => ({
      node: (
        <StatusPill status={value === StatusCode.ERROR.toLowerCase() ? StatusCode.ERROR : StatusCode.OK}>
          {String(value)}
        </StatusPill>
      ),
    }),
  ],
]);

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

  const deepLinkCopyText = `${window.location.origin}${window.location.pathname}?uiFind=${span.spanID}`;
  const spanLinks = getSpanLinks(span);
  const linkTarget = getTargetEmptyOrBlank();

  const showGenAITab =
    isGenAISpan(span) && extractGenAiSections(span.attributes).some(section => section.type !== 'other');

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
      <small className="SpanDetail--debugInfo">
        <span className="SpanDetail--debugLabel" data-label="SpanID:" /> {span.spanID}
        <CopyIcon
          className="SpanDetail--copyDeepLink CopyIcon--compact"
          copyText={deepLinkCopyText}
          icon={<IoLinkOutline />}
          placement="topRight"
          tooltipTitle="Copy deep link to this span"
          buttonText="Copy"
        />
        {spanLinks.map(({ url, text }, index) => (
          <a
            key={`${url}-${index}`}
            className="SpanDetail--externalLink ub-ml1"
            href={url}
            title={text}
            target={linkTarget || undefined}
            rel="noopener noreferrer"
          >
            {text} <NewWindowIcon />
          </a>
        ))}
      </small>
    </div>
  );

  const overviewItems = [
    {
      key: 'duration',
      label: 'Duration:',
      value: formatDurationCompact(span.duration),
    },
    {
      key: 'start',
      label: 'Start Time:',
      value: formatDuration(span.relativeStartTime),
    },
  ];

  const header = (
    <div>
      <div className="SpanDetail--header">
        <h2 className="ub-m0 SpanDetail--headerTitle" title={`${span.resource.serviceName}::${span.name}`}>
          {span.resource.serviceName} <small className="SpanDetail--headerEndpointName">{span.name}</small>
        </h2>
        <div className="SpanDetail--overview" role="group" aria-label="Span overview">
          <LabeledList dividerClassName="SpanDetail--divider" items={overviewItems} />
        </div>
      </div>
      <Divider className="SpanDetail--divider ub-my1" />
      <AccordionAttributes
        data={spanFields}
        valueRenderers={SPAN_FIELD_RENDERERS}
        label="Span"
        linksGetter={null}
        isOpen={isSpanFieldsOpen}
        onToggle={() => spanFieldsToggle(span.spanID)}
      />
    </div>
  );

  if (showGenAITab) {
    return (
      <div>
        {header}
        <Tabs
          key={span.spanID}
          defaultActiveKey="genai"
          items={[
            {
              key: 'details',
              label: 'Details',
              children: detailsContent,
            },
            {
              key: 'genai',
              label: 'GenAI',
              children: <GenAITab span={span} />,
            },
          ]}
        />
      </div>
    );
  }

  return (
    <div>
      {header}
      {detailsContent}
    </div>
  );
}
