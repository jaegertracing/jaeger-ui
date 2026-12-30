// Copyright (c) 2026 The Jaeger Authors.
// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { Button, InputRef, Tooltip } from 'antd';
import _maxBy from 'lodash/maxBy';
import memoizeOne from 'memoize-one';
import { IoArrowBack, IoFileTrayFull, IoChevronForward, IoWarning } from 'react-icons/io5';
import { Link } from 'react-router-dom';

import DocumentTitle from '../../../utils/documentTitle';
import AltViewOptions from './AltViewOptions';
import SpanGraph from './SpanGraph';
import TraceViewSettings from './TraceViewSettings';
import TracePageSearchBar from './TracePageSearchBar';
import {
  TUpdateViewRangeTimeFunction,
  IViewRange,
  ViewRangeTimeUpdate,
  ETraceViewType,
  viewTypeIsNavigable,
} from '../types';
import LabeledList from '../../common/LabeledList';
import NewWindowIcon from '../../common/NewWindowIcon';
import TraceName from '../../common/TraceName';
import { TNil } from '../../../types';
import { IOtelSpan, IOtelTrace } from '../../../types/otel';
import { formatDisplayTime, formatDurationCompact, STANDARD_DATETIME_FORMAT } from '../../../utils/date';
import { getTraceLinks } from '../../../model/link-patterns';
import { getIncompleteTraceTooltip } from '../../../model/trace-display-helpers';

import './TracePageHeader.css';
import ExternalLinks from '../../common/ExternalLinks';
import { getNewWindowSuffix, getTargetEmptyOrBlank } from '../../../utils/config/get-target';
import TraceId from '../../common/TraceId';
import GenAIExecutionSummary from './GenAIExecutionSummary';
import { isErrorSpan } from '../TraceTimelineViewer/utils';

type TracePageHeaderEmbedProps = {
  canCollapse: boolean;
  clearSearch: () => void;
  detailPanelMode: 'inline' | 'sidepanel';
  enableSidePanel: boolean;
  focusUiFindMatches: () => void;
  hideMap: boolean;
  hideSummary: boolean;
  linkToStandalone: string;
  nextResult: () => void;
  onArchiveClicked: () => void;
  onReloadTrace?: () => void;
  reloadingTrace?: boolean;
  onDetailPanelModeToggle: () => void;
  onSlimViewClicked: () => void;
  onTimelineToggle: () => void;
  onTraceViewChange: (viewType: ETraceViewType) => void;
  prevResult: () => void;
  searchMatchCount: number;
  filteredOutSearchMatchCount: number;
  // The span filter cluster: why a conversion entry is disabled, the text-to-chip conversion, and
  // the funnel button. The funnel is null in views that cannot hide spans.
  keepDisabledReason: string | null;
  hideDisabledReason: string | null;
  onConvertSearch: (verb: 'keep' | 'hide') => void;
  spanFilterNode: React.ReactNode;
  hiddenSpans: { count: number; clear: () => void } | null;
  showArchiveButton: boolean;
  showStandaloneLink: boolean;
  disableJsonView: boolean;
  showViewOptions: boolean;
  slimView: boolean;
  textFilter: string | TNil;
  timelineBarsVisible: boolean;
  toSearch: string | null;
  trace: IOtelTrace;
  viewType: ETraceViewType;
  updateNextViewRangeTime: (update: ViewRangeTimeUpdate) => void;
  updateViewRangeTime: TUpdateViewRangeTimeFunction;
  viewRange: IViewRange;
  useOtelTerms: boolean;
};

// The header re-renders on every search keystroke, so the count is computed once per span list.
const countErrors = memoizeOne((spans: ReadonlyArray<IOtelSpan>) => spans.filter(isErrorSpan).length);

export const HEADER_ITEMS = [
  {
    key: 'timestamp',
    label: 'Trace Start',
    renderer: (trace: IOtelTrace) => {
      const dateStr = formatDisplayTime(trace.startTime, STANDARD_DATETIME_FORMAT);
      const match = dateStr.match(/^(.+)(\.\d+)( [ap]m)?$/);
      return match ? (
        <span className="TracePageHeader--overviewItem--value">
          {match[1]}
          <span className="TracePageHeader--overviewItem--valueDetail">{match[2]}</span>
          {match[3]}
        </span>
      ) : (
        dateStr
      );
    },
  },
  {
    key: 'duration',
    label: 'Duration',
    renderer: (trace: IOtelTrace) => formatDurationCompact(trace.duration),
  },
  {
    key: 'service-count',
    label: 'Services',
    renderer: (trace: IOtelTrace) => trace.services.length,
  },
  {
    key: 'depth',
    label: 'Depth',
    renderer: (trace: IOtelTrace) => (_maxBy(trace.spans, 'depth')?.depth ?? 0) + 1,
  },
  {
    key: 'span-count',
    label: 'Total Spans',
    renderer: (trace: IOtelTrace) => trace.spans.length,
  },
  {
    key: 'error-count',
    label: 'Errors',
    renderer: (trace: IOtelTrace) => countErrors(trace.spans),
  },
  {
    key: 'genai-calls',
    label: null,
    renderer: (trace: IOtelTrace) =>
      trace.isGenAITrace ? <GenAIExecutionSummary spans={trace.spans} /> : null,
  },
];

export function TracePageHeaderFn(props: TracePageHeaderEmbedProps & { forwardedRef: React.Ref<InputRef> }) {
  const {
    canCollapse,
    clearSearch,
    detailPanelMode,
    enableSidePanel,
    focusUiFindMatches,
    forwardedRef,
    hideMap,
    hideSummary,
    linkToStandalone,
    nextResult,
    onArchiveClicked,
    onReloadTrace,
    reloadingTrace,
    onDetailPanelModeToggle,
    onSlimViewClicked,
    onTimelineToggle,
    onTraceViewChange,
    prevResult,
    searchMatchCount,
    filteredOutSearchMatchCount,
    keepDisabledReason,
    hideDisabledReason,
    onConvertSearch,
    spanFilterNode,
    hiddenSpans,
    showArchiveButton,
    showStandaloneLink,
    showViewOptions,
    disableJsonView,
    slimView,
    textFilter,
    timelineBarsVisible,
    toSearch,
    trace,
    viewType,
    updateNextViewRangeTime,
    updateViewRangeTime,
    viewRange,
    useOtelTerms,
  } = props;

  if (!trace) {
    return null;
  }

  const links = getTraceLinks(trace);

  const summaryItems =
    !hideSummary &&
    !slimView &&
    HEADER_ITEMS.map(item => {
      const { renderer, ...rest } = item;
      return { ...rest, value: renderer(trace) };
    }).filter(item => item.value !== null);

  if (summaryItems && hiddenSpans) {
    summaryItems.push({
      key: 'filtered-out',
      label: 'Filtered out',
      value: (
        <>
          {hiddenSpans.count}
          <Button type="link" size="small" onClick={hiddenSpans.clear}>
            Show all spans
          </Button>
        </>
      ),
    });
  }

  const traceShortID = trace.traceID.slice(0, 7);
  const orphanCount = trace.orphanSpanCount ?? 0;

  const title = (
    <h1 className={`TracePageHeader--title ${canCollapse ? 'is-collapsible' : ''}`}>
      {canCollapse ? (
        <button
          className="TracePageHeader--titleLink"
          type="button"
          onClick={onSlimViewClicked}
          role="switch"
          aria-checked={!slimView}
          title={trace.traceName || undefined}
        >
          <IoChevronForward className={`TracePageHeader--detailToggle ${!slimView ? 'is-expanded' : ''}`} />
          <TraceName traceName={trace.traceName} />
        </button>
      ) : (
        <span className="TracePageHeader--titleText" title={trace.traceName || undefined}>
          <TraceName traceName={trace.traceName} />
        </span>
      )}{' '}
      <TraceId traceId={trace.traceID} />
      {orphanCount > 0 && (
        <span className="TracePageHeader--incompleteActions" data-testid="header-item-incomplete">
          <Tooltip title={getIncompleteTraceTooltip(orphanCount, Boolean(onReloadTrace))}>
            <span className="TracePageHeader--incompleteTag">
              <IoWarning className="TracePageHeader--incompleteIcon" />
              Incomplete
            </span>
          </Tooltip>
          {onReloadTrace && (
            <Button
              type="link"
              size="small"
              htmlType="button"
              loading={reloadingTrace}
              onClick={event => {
                event.stopPropagation();
                onReloadTrace();
              }}
            >
              Reload trace
            </Button>
          )}
        </span>
      )}
    </h1>
  );

  const target = getTargetEmptyOrBlank();
  const suffix = getNewWindowSuffix(target);

  return (
    <header className="TracePageHeader">
      <DocumentTitle title={`${trace.traceEmoji} ${traceShortID}: ${trace.tracePageTitle} — Jaeger UI`} />
      <div className="TracePageHeader--titleRow">
        {toSearch && (
          <Link aria-label="Back to search results" className="TracePageHeader--back" to={toSearch}>
            <IoArrowBack />
          </Link>
        )}
        {links && links.length > 0 && <ExternalLinks links={links} />}
        {title}
        <TracePageSearchBar
          clearSearch={clearSearch}
          focusUiFindMatches={focusUiFindMatches}
          nextResult={nextResult}
          prevResult={prevResult}
          ref={forwardedRef}
          searchMatchCount={searchMatchCount}
          filteredOutSearchMatchCount={filteredOutSearchMatchCount}
          keepDisabledReason={keepDisabledReason}
          hideDisabledReason={hideDisabledReason}
          onConvertSearch={onConvertSearch}
          spanFilterNode={spanFilterNode}
          textFilter={textFilter}
          navigable={viewTypeIsNavigable(viewType)}
          useOtelTerms={useOtelTerms}
        />
        <TraceViewSettings
          className="ub-m2"
          detailPanelMode={detailPanelMode}
          enableSidePanel={enableSidePanel}
          onDetailPanelModeToggle={onDetailPanelModeToggle}
          onTimelineToggle={onTimelineToggle}
          timelineBarsVisible={timelineBarsVisible}
        />
        {showViewOptions && (
          <AltViewOptions
            disableJsonView={disableJsonView}
            onTraceViewChange={onTraceViewChange}
            traceID={trace.traceID}
            viewType={viewType}
          />
        )}
        {showArchiveButton && (
          <Button className="ub-mr2 ub-flex ub-items-center" htmlType="button" onClick={onArchiveClicked}>
            <IoFileTrayFull className="TracePageHeader--archiveIcon" />
            Archive Trace
          </Button>
        )}
        {showStandaloneLink && (
          <Link
            aria-label={`Open trace${suffix}`}
            className="u-tx-inherit ub-nowrap ub-mx2"
            to={linkToStandalone}
            target={target}
            rel="noopener noreferrer"
          >
            <NewWindowIcon isLarge />
          </Link>
        )}
      </div>
      {summaryItems && <LabeledList className="TracePageHeader--overviewItems" items={summaryItems} />}
      {!hideMap && !slimView && (
        <SpanGraph
          trace={trace}
          viewRange={viewRange}
          updateNextViewRangeTime={updateNextViewRangeTime}
          updateViewRangeTime={updateViewRangeTime}
        />
      )}
    </header>
  );
}

export default React.forwardRef((props: TracePageHeaderEmbedProps, ref: React.Ref<InputRef>) => (
  <TracePageHeaderFn {...props} forwardedRef={ref} />
));
