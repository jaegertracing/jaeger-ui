// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React, { useMemo } from 'react';

import SpanDetail from './SpanDetail';
import DetailState, { SpanDetailTabKey } from './SpanDetail/DetailState';
import SpanTitle from './SpanTitle';
import SpanTreeOffset, { getAncestorGuides } from './SpanTreeOffset';
import { RECORDED_TREE, VisibleTree } from './generateRowStates';
import TimelineRow from './TimelineRow';

import { useSpanColorGroup } from '../../../hooks/useSpanColorGroup';
import { IOtelSpan, IAttributes, IEvent } from '../../../types/otel';
import { Hyperlink } from '../../../types/hyperlink';

import './SpanDetailRow.css';

type SpanDetailRowProps = {
  color: string;
  nameColumnWidth: number;
  timelineBarsVisible: boolean;
  detailState: DetailState;
  onDetailToggled: (spanID: string) => void;
  linksGetter: (attributes: IAttributes, index: number) => Hyperlink[];
  eventItemToggle: (spanID: string, event: IEvent) => void;
  resourceToggle: (spanID: string) => void;
  warningsToggle: (spanID: string) => void;
  spanFieldsToggle: (spanID: string) => void;
  scopeToggle: (spanID: string) => void;
  tabSelect: (spanID: string, tabKey: SpanDetailTabKey) => void;
  span: IOtelSpan;
  tree?: VisibleTree;
  attributesToggle: (spanID: string) => void;
  traceStartTime: number;
  focusSpan: (uiFind: string) => void;
  filteredOutSpanIDs: ReadonlySet<string>;
  currentViewRangeTime: [number, number];
  traceDuration: number;
  useOtelTerms: boolean;
};

const SpanDetailRow = React.memo((props: SpanDetailRowProps) => {
  const _detailToggle = () => {
    props.onDetailToggled(props.span.spanID);
  };

  const {
    color,
    nameColumnWidth,
    timelineBarsVisible,
    detailState,
    resourceToggle,
    warningsToggle,
    spanFieldsToggle,
    scopeToggle,
    tabSelect,
    span,
    tree = RECORDED_TREE,
    attributesToggle,
    traceStartTime,
    focusSpan,
    filteredOutSpanIDs,
    currentViewRangeTime,
    traceDuration,
    linksGetter,
    eventItemToggle,
    useOtelTerms,
  } = props;
  const colorGroupOf = useSpanColorGroup();
  const ancestorGuides = useMemo(
    () => getAncestorGuides(span, colorGroupOf, tree),
    [span, colorGroupOf, tree]
  );
  return (
    <TimelineRow className="detail-row">
      {timelineBarsVisible && (
        <TimelineRow.Cell width={nameColumnWidth}>
          <SpanTreeOffset
            childCount={tree.childCount(span)}
            ancestors={ancestorGuides}
            showChildrenIcon={false}
            isDetailRow
            color={color}
          />
          <span>
            <span
              className="detail-row-expanded-accent"
              aria-checked="true"
              onClick={_detailToggle}
              role="switch"
              style={{ borderColor: color }}
            />
          </span>
        </TimelineRow.Cell>
      )}
      <TimelineRow.Cell width={timelineBarsVisible ? 1 - nameColumnWidth : 1}>
        <div className="detail-info-wrapper" style={{ borderTopColor: color }}>
          {/* An inline detail has no header row above it, so it carries its own title. */}
          <SpanTitle span={span} focusSpan={focusSpan} filteredOutSpanIDs={filteredOutSpanIDs} />
          <SpanDetail
            detailState={detailState}
            linksGetter={linksGetter}
            eventItemToggle={eventItemToggle}
            resourceToggle={resourceToggle}
            warningsToggle={warningsToggle}
            spanFieldsToggle={spanFieldsToggle}
            scopeToggle={scopeToggle}
            tabSelect={tabSelect}
            span={span}
            attributesToggle={attributesToggle}
            traceStartTime={traceStartTime}
            focusSpan={focusSpan}
            currentViewRangeTime={currentViewRangeTime}
            traceDuration={traceDuration}
            useOtelTerms={useOtelTerms}
          />
        </div>
      </TimelineRow.Cell>
    </TimelineRow>
  );
});

export default SpanDetailRow;
