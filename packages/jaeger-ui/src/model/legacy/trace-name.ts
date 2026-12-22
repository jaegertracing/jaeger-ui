// Copyright (c) 2026 The Jaeger Authors.
// Copyright (c) 2020 The Jaeger Authors
// SPDX-License-Identifier: Apache-2.0

import memoizeOne from 'memoize-one';

import { Span } from './types';
import { getParentSpanID } from './span';

type TracePageHeaderParts = {
  serviceName: string;
  operationName: string;
};

export function _getTracePageHeaderPartsImpl(spans: ReadonlyArray<Span>): TracePageHeaderParts | null {
  // The header chooses the span with the earliest start time among those with no resolvable parent.
  let candidateSpan: Span | undefined;
  const allIDs: Set<string> = new Set(spans.map(({ spanID }) => spanID));

  for (let i = 0; i < spans.length; i++) {
    const parentSpanID = getParentSpanID(spans[i]);
    if (parentSpanID && allIDs.has(parentSpanID)) continue;

    if (!candidateSpan || spans[i].startTime < candidateSpan.startTime) {
      candidateSpan = spans[i];
    }
  }

  if (!candidateSpan) {
    return null;
  }

  return {
    serviceName: candidateSpan.process.serviceName,
    // The header names an unnamed span as OtelSpanFacade does, so that the trace and its span agree.
    operationName: candidateSpan.operationName || 'no-name',
  };
}

const getTracePageHeaderParts = memoizeOne(_getTracePageHeaderPartsImpl);

export function getTraceName(spans: ReadonlyArray<Span>): string {
  const parts = getTracePageHeaderParts(spans);

  return parts ? `${parts.serviceName}: ${parts.operationName}` : '';
}

export function getTracePageTitle(spans: ReadonlyArray<Span>): string {
  const parts = getTracePageHeaderParts(spans);

  return parts ? `${parts.operationName} (${parts.serviceName})` : '';
}
