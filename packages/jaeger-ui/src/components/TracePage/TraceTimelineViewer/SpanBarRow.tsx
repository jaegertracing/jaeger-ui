// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React, { useCallback, useId } from 'react';
import { Tooltip } from 'antd';
import { IoAlert, IoGitNetwork, IoCloudUploadOutline, IoArrowForward, IoSearch } from 'react-icons/io5';
import { RECORDED_TREE, VisibleTree } from './generateRowStates';
import LazyTooltip from './LazyTooltip';
import ReferencesButton from './ReferencesButton';
import TimelineRow from './TimelineRow';
import { formatDurationCompact, ViewedBoundsFunctionType } from './utils';
import SpanTreeOffset from './SpanTreeOffset';
import SpanBar from './SpanBar';
import { SpanDecorationIcon } from './SpanDecorationIcon';
import Ticks from './Ticks';

import { TNil } from '../../../types';
import { CriticalPathSection } from '../../../types/critical_path';
import { IOtelSpan } from '../../../types/otel';
import { SpanPill } from './spanPills';
import { getSpanDecorationIcon, getSpanPillsForSpan } from './spanDecorations';

import './SpanBarRow.css';

type SpanBarRowProps = {
  className?: string;
  color: string;
  criticalPath: CriticalPathSection[];
  nameColumnWidth: number;
  isCollapsed: boolean;
  isDetailExpanded: boolean;
  isSearchMatch: boolean;
  collapsedSearchMatchCount?: number;
  isSelected?: boolean;
  timelineBarsVisible: boolean;
  onDetailToggled: (spanID: string) => void;
  onChildrenToggled: (spanID: string) => void;
  numTicks: number;
  rpc?:
    | {
        viewStart: number;
        viewEnd: number;
        color: string;
        operationName: string;
        serviceName: string;
      }
    | TNil;
  noInstrumentedServer?:
    | {
        color: string;
        serviceName: string;
      }
    | TNil;
  hasOwnError: boolean;
  // The spans with an error that the collapsed row hides, in tree order; empty for an expanded row.
  childErrors?: ReadonlyArray<IOtelSpan>;
  // The span that a click on the child error icon focuses; defaults to the first of childErrors. It
  // differs when the filter hides that error, which then has no row to focus.
  childErrorFocusID?: string;
  getViewedBounds: ViewedBoundsFunctionType;
  traceStartTime: number;
  span: IOtelSpan;
  focusSpan: (spanID: string) => void;
  traceDuration: number;
  spanPillsEnabled?: boolean;
  showServiceName?: boolean;
  useOtelTerms: boolean;
  // The tree the rows draw; it differs from the span tree when the filter lifts children.
  tree?: VisibleTree;
};

// Hover text on the connector glyph and the hidden-errors badge names this many spans at most.
export const TOOLTIP_SPAN_LIMIT = 6;

/** The body of such a tooltip: a heading and the first few spans, one per line as "service::operation". */
export function SpanListTooltip({ heading, spans }: { heading: string; spans: ReadonlyArray<IOtelSpan> }) {
  const shown = spans.slice(0, TOOLTIP_SPAN_LIMIT);
  const rest = spans.length - shown.length;
  return (
    <div className="SpanBarRow--spanList">
      {heading}
      <ul>
        {shown.map((s, i) => (
          <li key={`${s.spanID}-${i}`}>
            {s.resource.serviceName}::{s.name}
          </li>
        ))}
        {rest > 0 && <li className="SpanBarRow--spanListMore">and {rest} more</li>}
      </ul>
    </div>
  );
}

const NO_CHILD_ERRORS: ReadonlyArray<IOtelSpan> = [];

function getChildErrorsLabel(count: number): string {
  return `${count} collapsed ${count === 1 ? 'span' : 'spans'} with errors, click to show the first`;
}

/**
 * The tooltip and accessible name of the search match badge, which a row shows when its span is a
 * search match, when it stands for collapsed search matches, or both. Null for a row with no badge.
 */
function getSearchMatchBadgeLabel(isSearchMatch: boolean, collapsedSearchMatchCount: number): string | null {
  const parts: string[] = [];
  if (isSearchMatch) parts.push('Matches the search');
  if (collapsedSearchMatchCount > 0) {
    const matchNoun = collapsedSearchMatchCount === 1 ? 'search match' : 'search matches';
    parts.push(`${collapsedSearchMatchCount} ${matchNoun} hidden in this collapsed span`);
  }
  return parts.length > 0 ? parts.join('; ') : null;
}

type SearchMatchBadgeContentProps = {
  isSearchMatch: boolean;
  collapsedSearchMatchCount: number;
};

/**
 * The icon and the text of the search match badge. The badge and the spacer that reserves its width
 * in the row both render this component, so that the spacer is as wide as the badge.
 */
function SearchMatchBadgeContent({ isSearchMatch, collapsedSearchMatchCount }: SearchMatchBadgeContentProps) {
  return (
    <>
      <IoSearch />
      {/* The plus says that the count is in addition to the row, which is itself a match. */}
      {collapsedSearchMatchCount > 0 && `${isSearchMatch ? '+' : ''}${collapsedSearchMatchCount}`}
    </>
  );
}

/**
 * This was originally a stateless function, but changing to a PureComponent
 * reduced the render time of expanding a span row detail by ~50%. This is
 * even true in the case where the stateless function has the same prop types as
 * this class and arrow functions are created in the stateless function as
 * handlers to the onClick props. E.g. for now, the PureComponent is more
 * performance than the stateless function.
 */
const SpanBarRow: React.FC<SpanBarRowProps> = ({
  className = '',
  color,
  criticalPath,
  nameColumnWidth,
  isCollapsed,
  isDetailExpanded,
  isSearchMatch,
  collapsedSearchMatchCount = 0,
  isSelected,
  timelineBarsVisible,
  numTicks,
  rpc = null,
  noInstrumentedServer,
  hasOwnError,
  childErrors = NO_CHILD_ERRORS,
  childErrorFocusID,
  getViewedBounds,
  traceStartTime,
  span,
  focusSpan,
  traceDuration,
  spanPillsEnabled,
  showServiceName = true,
  onDetailToggled,
  onChildrenToggled,
  useOtelTerms,
  tree = RECORDED_TREE,
}) => {
  const _detailToggle = useCallback(() => {
    onDetailToggled(span.spanID);
  }, [onDetailToggled, span.spanID]);

  const _childrenToggle = useCallback(() => {
    onChildrenToggled(span.spanID);
  }, [onChildrenToggled, span.spanID]);

  // Focusing the first hidden error expands its ancestors, opens its detail and scrolls to it, as a
  // link to another span does.
  const firstChildErrorID = childErrorFocusID ?? childErrors[0]?.spanID;
  const _revealChildError = useCallback(
    (e: React.SyntheticEvent) => {
      // The icon sits inside the link that toggles the span detail, so the event stops here.
      e.stopPropagation();
      if (firstChildErrorID) focusSpan(firstChildErrorID);
    },
    [focusSpan, firstChildErrorID]
  );

  const _revealChildErrorKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        _revealChildError(e);
      }
    },
    [_revealChildError]
  );

  const _detailToggleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onDetailToggled(span.spanID);
      }
    },
    [onDetailToggled, span.spanID]
  );
  const {
    duration,
    name: operationName,
    resource: { serviceName },
  } = span;
  const isParent = tree.childCount(span) > 0;
  const liftedPast = tree.liftedPast(span);
  const filteredOutErrors = tree.filteredOutErrors(span);
  const pills = spanPillsEnabled ? getSpanPillsForSpan(span) : [];
  const decoration = getSpanDecorationIcon(span);
  const label = formatDurationCompact(duration);
  const viewBounds = getViewedBounds(span.startTime, span.endTime);
  const viewStart = viewBounds.start;
  const viewEnd = viewBounds.end;

  const labelDetail = `${serviceName}::${operationName}`;
  let longLabel;
  let hintSide;
  if (viewStart > 1 - viewEnd) {
    longLabel = `${labelDetail} | ${label}`;
    hintSide = 'left';
  } else {
    longLabel = `${label} | ${labelDetail}`;
    hintSide = 'right';
  }

  // In OTEL model, links are used for "related" spans (not parent spans).
  // Show the references button if there's at least one link.
  const hasLinks = span.links && span.links.length > 0;
  const hasInboundLinks = span.inboundLinks && span.inboundLinks.length > 0;

  const shouldShowServiceName =
    showServiceName || Boolean(rpc) || Boolean(noInstrumentedServer) || !operationName;
  const searchMatchBadgeLabel = getSearchMatchBadgeLabel(isSearchMatch, collapsedSearchMatchCount);
  const searchMatchBadgeId = useId();

  return (
    <TimelineRow
      className={`
          span-row
          ${className || ''}
          ${isDetailExpanded ? 'is-expanded' : ''}
          ${isSearchMatch ? 'is-search-match' : ''}
          ${isSelected ? 'is-selected' : ''}
        `}
    >
      <TimelineRow.Cell className="span-name-column" width={nameColumnWidth}>
        <div className={`span-name-wrapper ${isSearchMatch ? 'is-search-match' : ''}`}>
          <SpanTreeOffset
            isCollapsed={isCollapsed}
            span={span}
            tree={tree}
            onClick={isParent ? _childrenToggle : undefined}
            color={color}
            // The badge is not focusable, so the toggle, which is, announces the badge as its description.
            childrenToggleDescribedBy={searchMatchBadgeLabel ? searchMatchBadgeId : undefined}
          />
          <a
            className={`span-name ${isDetailExpanded ? 'is-detail-expanded' : ''}`}
            aria-checked={isDetailExpanded}
            onClick={_detailToggle}
            onKeyDown={_detailToggleKeyDown}
            role="switch"
            style={{ borderColor: color }}
            tabIndex={0}
          >
            <span className={`span-svc-name ${isParent && isCollapsed ? 'is-children-collapsed' : ''}`}>
              {liftedPast.length > 0 && (
                <Tooltip
                  mouseEnterDelay={0}
                  rootClassName="SpanBarRow--spanListTip"
                  title={
                    <SpanListTooltip
                      heading={`Lifted past ${liftedPast.length} hidden ${liftedPast.length === 1 ? 'span' : 'spans'}`}
                      spans={liftedPast}
                    />
                  }
                >
                  <span className="SpanBarRow--liftedGlyph" data-testid="lifted-glyph">
                    ⤷
                  </span>
                </Tooltip>
              )}
              {decoration && <SpanDecorationIcon decoration={decoration} />}
              {hasOwnError && (
                <LazyTooltip title={span.status.message} className="SpanBarRow--errorIconWrap">
                  <IoAlert className="SpanBarRow--errorIcon" />
                </LazyTooltip>
              )}
              {!hasOwnError && childErrors.length > 0 && (
                <Tooltip
                  mouseEnterDelay={0}
                  rootClassName="SpanBarRow--spanListTip"
                  title={
                    <SpanListTooltip heading={getChildErrorsLabel(childErrors.length)} spans={childErrors} />
                  }
                >
                  <span
                    aria-label={getChildErrorsLabel(childErrors.length)}
                    className="SpanBarRow--errorIconWrap SpanBarRow--childErrors"
                    data-testid="child-errors"
                    onClick={_revealChildError}
                    onKeyDown={_revealChildErrorKeyDown}
                    role="button"
                    tabIndex={0}
                  >
                    <IoAlert className="SpanBarRow--errorIcon SpanBarRow--errorIcon--hollow" />
                  </span>
                </Tooltip>
              )}
              {shouldShowServiceName ? (
                <>{serviceName} </>
              ) : (
                <span className="SpanBarRow--visuallyHidden">{serviceName} </span>
              )}
              {rpc && (
                <span>
                  <IoArrowForward className="SpanBarRow--arrowForwardIcon" />{' '}
                  <i className="SpanBarRow--rpcColorMarker" style={{ background: rpc.color }} />
                  {rpc.serviceName}
                </span>
              )}
              {noInstrumentedServer && (
                <span>
                  <IoArrowForward className="SpanBarRow--arrowForwardIcon" />{' '}
                  <i
                    className="SpanBarRow--rpcColorMarker"
                    style={{ background: noInstrumentedServer.color }}
                  />
                  {noInstrumentedServer.serviceName}
                </span>
              )}
            </span>
            <small
              className={`endpoint-name ${
                !shouldShowServiceName && isParent && isCollapsed ? 'is-children-collapsed' : ''
              }`}
            >
              {rpc ? rpc.operationName : operationName}
            </small>
            {pills.map(pill => (
              <SpanPill key={pill.label} pill={pill} />
            ))}
            {filteredOutErrors.length > 0 && (
              <Tooltip
                mouseEnterDelay={0}
                rootClassName="SpanBarRow--spanListTip"
                title={<SpanListTooltip heading="Hidden spans with errors" spans={filteredOutErrors} />}
              >
                <span className="SpanBarRow--hiddenErrors" data-testid="hidden-errors">
                  <IoAlert className="SpanBarRow--errorIcon SpanBarRow--errorIcon--hollow" />
                  {filteredOutErrors.length} hidden {filteredOutErrors.length === 1 ? 'error' : 'errors'}
                </span>
              </Tooltip>
            )}
          </a>
          {hasLinks && (
            <ReferencesButton
              links={span.links}
              tooltipText={useOtelTerms ? 'Contains multiple links' : 'Contains multiple references'}
              focusSpan={focusSpan}
            >
              <IoGitNetwork />
            </ReferencesButton>
          )}
          {hasInboundLinks && (
            <ReferencesButton
              links={span.inboundLinks}
              tooltipText={
                (useOtelTerms ? 'This span is linked from ' : 'This span is referenced by ') +
                (span.inboundLinks.length === 1 ? 'another span' : 'multiple other spans')
              }
              focusSpan={focusSpan}
            >
              <IoCloudUploadOutline />
            </ReferencesButton>
          )}
          {searchMatchBadgeLabel && (
            <span
              aria-hidden="true"
              className="SpanBarRow--searchMatchBadgeSpacer"
              data-testid="search-match-badge-spacer"
            >
              <SearchMatchBadgeContent
                isSearchMatch={isSearchMatch}
                collapsedSearchMatchCount={collapsedSearchMatchCount}
              />
            </span>
          )}
        </div>
        {searchMatchBadgeLabel && (
          <LazyTooltip
            aria-label={searchMatchBadgeLabel}
            className="SpanBarRow--searchMatchBadge"
            id={searchMatchBadgeId}
            role="img"
            title={searchMatchBadgeLabel}
          >
            <SearchMatchBadgeContent
              isSearchMatch={isSearchMatch}
              collapsedSearchMatchCount={collapsedSearchMatchCount}
            />
          </LazyTooltip>
        )}
      </TimelineRow.Cell>
      {timelineBarsVisible && (
        <TimelineRow.Cell
          className="span-view"
          style={{ cursor: 'pointer' }}
          width={1 - nameColumnWidth}
          onClick={_detailToggle}
        >
          <Ticks numTicks={numTicks} />
          <SpanBar
            criticalPath={criticalPath}
            rpc={rpc}
            viewStart={viewStart}
            viewEnd={viewEnd}
            getViewedBounds={getViewedBounds}
            color={color}
            shortLabel={label}
            longLabel={longLabel}
            hintSide={hintSide}
            traceStartTime={traceStartTime}
            span={span}
            traceDuration={traceDuration}
            useOtelTerms={useOtelTerms}
          />
        </TimelineRow.Cell>
      )}
    </TimelineRow>
  );
};

export default React.memo(SpanBarRow);
