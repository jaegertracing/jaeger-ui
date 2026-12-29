// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React, { useCallback, useId, useMemo, useRef } from 'react';
import { Tooltip } from 'antd';
import { IoAlert, IoGitNetwork, IoCloudUploadOutline, IoArrowForward, IoSearch } from 'react-icons/io5';
import { RECORDED_TREE, VisibleTree } from './generateRowStates';
import LazyTooltip from './LazyTooltip';
import ReferencesButton from './ReferencesButton';
import TimelineRow from './TimelineRow';
import { formatDurationCompact, ViewedBoundsFunctionType } from './utils';
import SpanTreeOffset, { getAncestorGuides } from './SpanTreeOffset';
import SpanBar from './SpanBar';
import { SpanDecorationIcon } from './SpanDecorationIcon';
import './CollapsedGapMarkers.css';
import Ticks from './Ticks';

import { TNil } from '../../../types';
import { CriticalPathSection } from '../../../types/critical_path';
import { IOtelSpan } from '../../../types/otel';
import { SpanPill } from './spanPills';
import { getSpanDecorationIcon, getSpanPillsForSpan } from './spanDecorations';
import { getSpanAttributeColumnValue, type IAttributeColumn } from './attributeColumns';

import './SpanBarRow.css';

const EMPTY_ATTRIBUTE_COLUMNS: ReadonlyArray<IAttributeColumn> = [];

type SpanBarRowProps = {
  attributeColumns?: ReadonlyArray<IAttributeColumn>;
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
  hasChildError: boolean;
  getViewedBounds: ViewedBoundsFunctionType;
  traceStartTime: number;
  span: IOtelSpan;
  focusSpan: (spanID: string) => void;
  spanPillsEnabled?: boolean;
  showServiceName?: boolean;
  useOtelTerms: boolean;
  // The tree the rows draw; it differs from the span tree when the filter lifts children.
  tree?: VisibleTree;
  // Whether the timeline collapses gaps; the list's `--collapsed-gap-mask` says where they are.
  showCollapsedGaps?: boolean;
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
  attributeColumns = EMPTY_ATTRIBUTE_COLUMNS,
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
  hasChildError,
  getViewedBounds,
  traceStartTime,
  span,
  focusSpan,
  spanPillsEnabled,
  showServiceName = true,
  onDetailToggled,
  onChildrenToggled,
  useOtelTerms,
  tree = RECORDED_TREE,
  showCollapsedGaps = false,
}) => {
  const {
    duration,
    name: operationName,
    resource: { serviceName },
  } = span;
  const isParent = tree.childCount(span) > 0;
  const liftedPast = tree.liftedPast(span);
  const filteredOutErrors = tree.filteredOutErrors(span);

  const _detailToggle = useCallback(() => {
    onDetailToggled(span.spanID);
  }, [onDetailToggled, span.spanID]);

  const _childrenToggle = useCallback(() => {
    onChildrenToggled(span.spanID);
  }, [onChildrenToggled, span.spanID]);

  // The arrow key whose current press toggled the children.
  const handledArrow = useRef<string | null>(null);
  const _detailToggleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onDetailToggled(span.spanID);
        return;
      }
      // Arrows toggle children only for the span name itself, not for a focused pill inside it.
      if (e.target !== e.currentTarget) return;
      // A fresh press of the same arrow ends the press that toggled the children.
      if (!e.repeat && e.key === handledArrow.current) handledArrow.current = null;
      // Leave modified arrows to the global shortcuts (e.g. Shift+Arrow pans) and the browser.
      if (e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
      // Holding an arrow that toggled the row sends repeats that have nothing left to toggle, so
      // they are consumed here instead of reaching the global shortcuts and panning the timeline.
      if (e.key === handledArrow.current) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.key === 'ArrowRight' && isParent && isCollapsed) {
        e.preventDefault();
        e.stopPropagation();
        handledArrow.current = e.key;
        onChildrenToggled(span.spanID);
      } else if (e.key === 'ArrowLeft' && isParent && !isCollapsed) {
        e.preventDefault();
        e.stopPropagation();
        handledArrow.current = e.key;
        onChildrenToggled(span.spanID);
      }
    },
    [onDetailToggled, onChildrenToggled, span.spanID, isParent, isCollapsed]
  );
  const ancestorGuides = useMemo(() => getAncestorGuides(span, tree), [span, tree]);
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
  const totalAttrWidth = attributeColumns.reduce((sum, col) => sum + col.width, 0);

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
            childCount={tree.childCount(span)}
            ancestors={ancestorGuides}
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
              {!hasOwnError && hasChildError && (
                <IoAlert className="SpanBarRow--errorIcon SpanBarRow--errorIcon--hollow" />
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
      {attributeColumns.map(col => {
        const attrValue = getSpanAttributeColumnValue(span, col.key);
        return (
          <TimelineRow.Cell
            key={col.key}
            className="SpanBarRow--attributeCell"
            width={col.width}
            onClick={_detailToggle}
          >
            {attrValue !== undefined && attrValue !== '' && (
              <LazyTooltip className="SpanBarRow--attributeValue" title={`${col.key}: ${attrValue}`}>
                {attrValue}
              </LazyTooltip>
            )}
          </TimelineRow.Cell>
        );
      })}
      {timelineBarsVisible && (
        <TimelineRow.Cell
          className="span-view"
          style={{ cursor: 'pointer' }}
          width={1 - nameColumnWidth - totalAttrWidth}
          onClick={_detailToggle}
        >
          <Ticks numTicks={numTicks} />
          {/* One element per row; the list sets the mask that shows the gaps in the view. */}
          {showCollapsedGaps && <div className="CollapsedGapBands" data-testid="collapsed-gap-bands" />}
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
            useOtelTerms={useOtelTerms}
          />
        </TimelineRow.Cell>
      )}
    </TimelineRow>
  );
};

export default React.memo(SpanBarRow);
