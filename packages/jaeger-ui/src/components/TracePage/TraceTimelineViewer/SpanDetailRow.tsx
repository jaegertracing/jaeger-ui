// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React, { useMemo } from 'react';

import SpanDetail from './SpanDetail';
import DetailState from './SpanDetail/DetailState';
import SpanTreeOffset, { getAncestorGuides } from './SpanTreeOffset';
import { RECORDED_TREE, VisibleTree } from './generateRowStates';
import TimelineRow from './TimelineRow';

import { IOtelSpan, IAttributes, IEvent } from '../../../types/otel';
import colorGenerator from '../../../utils/color-generator';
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
  eventsToggle: (spanID: string) => void;
  resourceToggle: (spanID: string) => void;
  linksToggle: (spanID: string) => void;
  warningsToggle: (spanID: string) => void;
  spanFieldsToggle: (spanID: string) => void;
  scopeToggle: (spanID: string) => void;
  span: IOtelSpan;
  tree?: VisibleTree;
  attributesToggle: (spanID: string) => void;
  traceStartTime: number;
  focusSpan: (uiFind: string) => void;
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
    eventsToggle,
    resourceToggle,
    linksToggle,
    warningsToggle,
    spanFieldsToggle,
    scopeToggle,
    span,
    tree = RECORDED_TREE,
    attributesToggle,
    traceStartTime,
    focusSpan,
    currentViewRangeTime,
    traceDuration,
    linksGetter,
    eventItemToggle,
    useOtelTerms,
  } = props;
  const ancestorGuides = useMemo(() => getAncestorGuides(span, tree), [span, tree]);
  return (
    <TimelineRow className="detail-row">
      {timelineBarsVisible && (
        <TimelineRow.Cell width={nameColumnWidth}>
          <SpanTreeOffset
            childCount={tree.childCount(span)}
            ancestors={ancestorGuides}
            showChildrenIcon={false}
            isDetailRow
            color={colorGenerator.getColorByKey(span.resource.serviceName)}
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
          <SpanDetail
            detailState={detailState}
            linksGetter={linksGetter}
            eventItemToggle={eventItemToggle}
            eventsToggle={eventsToggle}
            resourceToggle={resourceToggle}
            linksToggle={linksToggle}
            warningsToggle={warningsToggle}
            spanFieldsToggle={spanFieldsToggle}
            scopeToggle={scopeToggle}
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
