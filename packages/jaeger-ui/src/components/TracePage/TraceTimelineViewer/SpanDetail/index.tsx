// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { Tabs, TabsRef, Tooltip } from 'antd';

import AccordionAttributes from './AccordionAttributes';
import EventList from './EventList';
import LinkList from './LinkList';
import AccordionText from './AccordionText';
import DetailState, { SpanDetailTabKey } from './DetailState';
import GenAITab, { GenAITabLabel } from './GenAITab';
import { extractGenAiSections } from '../../../../utils/genai/sections';
import { getScopeFields, getSpanFields } from './spanFields';
import StatusPill from './StatusPill';
import { trackDetailLogsOpen, trackDetailReferencesOpen } from '../store.track';
import { formatDuration, formatDurationCompact } from '../utils';
import LabeledList from '../../../common/LabeledList';
import ClickToCopy from '../../../common/ClickToCopy';
import NewWindowIcon from '../../../common/NewWindowIcon';
import { formatDisplayTime, STANDARD_DATETIME_FORMAT } from '../../../../utils/date';
import { isGenAISpan } from '../../../../utils/genai';
import { getSpanLinks } from '../../../../model/link-patterns';
import { getTargetEmptyOrBlank } from '../../../../utils/config/get-target';

import { TNil } from '../../../../types';
import { Hyperlink } from '../../../../types/hyperlink';
import { IOtelSpan, IAttributes, IEvent, SpanKind, StatusCode } from '../../../../types/otel';

import './index.css';

type SpanDetailProps = {
  detailState: DetailState;
  linksGetter: ((links: IAttributes, index: number) => Hyperlink[]) | TNil;
  eventItemToggle: (spanID: string, event: IEvent) => void;
  resourceToggle: (spanID: string) => void;
  span: IOtelSpan;
  attributesToggle: (spanID: string) => void;
  traceStartTime: number;
  warningsToggle: (spanID: string) => void;
  spanFieldsToggle: (spanID: string) => void;
  scopeToggle: (spanID: string) => void;
  tabSelect: (spanID: string, tabKey: SpanDetailTabKey) => void;
  focusSpan: (uiFind: string) => void;
  currentViewRangeTime: [number, number];
  traceDuration: number;
  useOtelTerms: boolean;
  eventsInitialVisibleCount?: number;
};

type SpanDetailTab = {
  key: SpanDetailTabKey;
  label: React.ReactNode;
  children: React.ReactNode;
  // Reports to analytics that the user chose the tab.
  trackOpen?: () => void;
};

export default function SpanDetail(props: SpanDetailProps) {
  const {
    detailState,
    linksGetter,
    eventItemToggle,
    resourceToggle,
    span,
    attributesToggle,
    traceStartTime,
    warningsToggle,
    spanFieldsToggle,
    scopeToggle,
    tabSelect,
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
    selectedTabKey,
  } = detailState;
  const spanFields = React.useMemo(() => getSpanFields(span), [span]);
  const scopeFields = React.useMemo(() => getScopeFields(span), [span]);
  const warnings = span.warnings;
  const events = span.events || [];
  const links = span.links || [];

  // Display labels based on terminology flag
  const attributesLabel = useOtelTerms ? 'Attributes' : 'Tags';
  const resourceLabel = useOtelTerms ? 'Resource' : 'Process';
  const eventsLabel = useOtelTerms ? 'Events' : 'Logs';
  const linksLabel = useOtelTerms ? 'Links' : 'References';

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
    </div>
  );

  const spanLinks = getSpanLinks(span);
  const linkTarget = getTargetEmptyOrBlank();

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
      {spanLinks.map(({ url, text }, index) => (
        <a
          key={`${url}-${index}`}
          className="SpanDetail--debugItem"
          href={url}
          title={text}
          target={linkTarget || undefined}
          rel="noopener noreferrer"
        >
          {text} <NewWindowIcon />
        </a>
      ))}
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

  // The overview and the IDs line distract from a list of events or links, so only these tabs start
  // with the overview and end with the IDs line.
  const tabsWithOverviewAndIDs = [
    ...(showGenAITab
      ? [
          {
            key: 'genai' as const,
            label: <GenAITabLabel span={span} sections={genAiSections} />,
            children: <GenAITab span={span} />,
          },
        ]
      : []),
    { key: 'details' as const, label: 'Details', children: detailsContent },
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

  const tabs: SpanDetailTab[] = [
    ...tabsWithOverviewAndIDs,
    ...(events.length > 0
      ? [
          {
            key: 'events' as const,
            label: `${eventsLabel} (${events.length})`,
            trackOpen: trackDetailLogsOpen,
            children: (
              <EventList
                linksGetter={linksGetter}
                events={events}
                openedItems={eventsState.openedItems}
                onItemToggle={eventItem => eventItemToggle(span.spanID, eventItem)}
                timestamp={traceStartTime}
                currentViewRangeTime={currentViewRangeTime}
                traceDuration={traceDuration}
                useOtelTerms={useOtelTerms}
                initialVisibleCount={eventsInitialVisibleCount}
              />
            ),
          },
        ]
      : []),
    ...(links.length > 0
      ? [
          {
            key: 'links' as const,
            label: `${linksLabel} (${links.length})`,
            trackOpen: trackDetailReferencesOpen,
            children: <LinkList links={links} focusSpan={focusSpan} />,
          },
        ]
      : []),
  ];

  // The timeline measures the row when the store records the chosen tab, which is one render before
  // antd shows that tab. The height of the tabs is therefore observed, so that the timeline measures
  // the row again when the tab is shown.
  const tabsRef = React.useRef<TabsRef>(null);
  const { spanID } = span;
  const hasTabBar = tabs.length > 1;
  React.useEffect(() => {
    const tabsElement = tabsRef.current?.nativeElement;
    if (!tabsElement) return undefined;
    const observer = new ResizeObserver(() => window.dispatchEvent(new Event('jaeger:detail-measure')));
    observer.observe(tabsElement);
    return () => observer.disconnect();
    // The effect runs again for another span and when the tab bar appears, because each of them
    // gives the tabs a new element.
  }, [spanID, hasTabBar]);

  if (!hasTabBar) return tabs[0].children;
  return (
    <Tabs
      ref={tabsRef}
      // The key gives each span new tabs, because the content of a tab holds local state, such as the
      // "show all" choice of the event list, that the side panel would carry over to the next span.
      key={span.spanID}
      className="SpanDetail--tabs"
      size="small"
      // The span can lose the tab that the detail state holds, when the trace is loaded again.
      activeKey={tabs.some(tab => tab.key === selectedTabKey) ? selectedTabKey : tabs[0].key}
      items={tabs}
      onChange={tabKey => {
        const selectedTab = tabs.find(tab => tab.key === tabKey);
        if (!selectedTab) return;
        selectedTab.trackOpen?.();
        tabSelect(span.spanID, selectedTab.key);
      }}
    />
  );
}
