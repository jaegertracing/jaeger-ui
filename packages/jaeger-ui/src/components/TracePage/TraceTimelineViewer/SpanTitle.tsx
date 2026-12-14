// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { IoLinkOutline } from 'react-icons/io5';

import AncestorsMenu from './AncestorsMenu';
import CopyIcon from '../../common/CopyIcon';
import { IOtelSpan } from '../../../types/otel';

import './SpanTitle.css';

type SpanTitleProps = {
  span: IOtelSpan;
  focusSpan: (spanID: string) => void;
  filteredOutSpanIDs: ReadonlySet<string>;
};

const DEEP_LINK_LABEL = 'Copy deep link to this span';

/**
 * SpanTitle is the one-line title of the detail of a span: "Root:" for a span without a parent in
 * the trace and "Span:" for any other, then the service name, the span name, the ancestors menu
 * and a button that copies a deep link to the span. In a line that is too narrow for them, the
 * span name is cut with an ellipsis first and the service name after it.
 */
export default function SpanTitle({ span, focusSpan, filteredOutSpanIDs }: SpanTitleProps) {
  const { serviceName } = span.resource;
  const deepLinkCopyText = `${window.location.origin}${window.location.pathname}?uiFind=${span.spanID}`;
  return (
    <div className="SpanTitle">
      <div className="SpanTitle--name" title={`${serviceName}::${span.name}`}>
        {/* The prefix is an h3 because the title of the first column of the timeline header row is
            one, and the two must look the same. */}
        <h3 className="SpanTitle--prefix">{span.parentSpan ? 'Span:' : 'Root:'}</h3>
        <span className="span-svc-name">{serviceName}</span>
        <small className="endpoint-name">{span.name}</small>
      </div>
      {span.parentSpan && (
        <AncestorsMenu span={span} focusSpan={focusSpan} filteredOutSpanIDs={filteredOutSpanIDs} />
      )}
      {/* The button has no text, so the icon carries its accessible name. */}
      <CopyIcon
        className="SpanTitle--deepLink"
        copyText={deepLinkCopyText}
        icon={<IoLinkOutline role="img" aria-label={DEEP_LINK_LABEL} />}
        placement="topRight"
        tooltipTitle={DEEP_LINK_LABEL}
        buttonText=""
      />
    </div>
  );
}
