// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import type { ResourceSpansWire, TracesDataWire } from '../../packages/jaeger-ui/src/api/v3/schemas';

/** The OTLP/HTTP receiver of a Jaeger that runs on this machine with its default ports. */
export const DEFAULT_OTLP_TRACES_URL = 'http://localhost:4318/v1/traces';

// A request holds at most this many spans, so that the body of a request stays small: 5,000
// spans of a generated call tree are about 1.4 MB of JSON, and 80,000 spans are 22.7 MB.
const MAX_SPANS_PER_REQUEST = 5000;

/**
 * Splits the data into parts of at most `MAX_SPANS_PER_REQUEST` spans. Every part keeps the
 * resource and the scope of its spans, and a scope without spans is left out.
 */
function splitTracesData(tracesData: TracesDataWire): TracesDataWire[] {
  const parts: TracesDataWire[] = [];
  let resourceSpansOfPart: ResourceSpansWire[] = [];
  let spanCountOfPart = 0;
  for (const resourceSpans of tracesData.resourceSpans ?? []) {
    let scopeSpansOfPart: ResourceSpansWire['scopeSpans'] = [];
    // A file that a person edited can omit the empty lists, which ProtoJSON allows.
    for (const scopeSpans of resourceSpans.scopeSpans ?? []) {
      const spansOfScope = scopeSpans.spans ?? [];
      for (let takenSpanCount = 0; takenSpanCount < spansOfScope.length;) {
        const spans = spansOfScope.slice(
          takenSpanCount,
          takenSpanCount + MAX_SPANS_PER_REQUEST - spanCountOfPart
        );
        scopeSpansOfPart.push({ ...scopeSpans, spans });
        takenSpanCount += spans.length;
        spanCountOfPart += spans.length;
        if (spanCountOfPart === MAX_SPANS_PER_REQUEST) {
          resourceSpansOfPart.push({ ...resourceSpans, scopeSpans: scopeSpansOfPart });
          parts.push({ resourceSpans: resourceSpansOfPart });
          resourceSpansOfPart = [];
          scopeSpansOfPart = [];
          spanCountOfPart = 0;
        }
      }
    }
    if (scopeSpansOfPart.length > 0) {
      resourceSpansOfPart.push({ ...resourceSpans, scopeSpans: scopeSpansOfPart });
    }
  }
  if (resourceSpansOfPart.length > 0) parts.push({ resourceSpans: resourceSpansOfPart });
  return parts;
}

/**
 * Sends the spans to an OTLP/HTTP receiver in as many POST requests as `MAX_SPANS_PER_REQUEST`
 * requires, one after another. It fails on the first response that is not a success, or that is
 * a success in which the receiver says that it rejected spans.
 */
export async function postTracesData(
  tracesData: TracesDataWire,
  tracesUrl: string = DEFAULT_OTLP_TRACES_URL
): Promise<void> {
  for (const part of splitTracesData(tracesData)) {
    const response = await fetch(tracesUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(part),
    });
    const responseText = await response.text();
    if (!response.ok) {
      throw new Error(`POST ${tracesUrl} returned ${response.status}: ${responseText}`);
    }
    // The body of a success is empty, or a JSON object that has `partialSuccess` when the
    // receiver took only some of the spans.
    const { partialSuccess } = responseText === '' ? {} : JSON.parse(responseText);
    if (Number(partialSuccess?.rejectedSpans) > 0) {
      throw new Error(
        `POST ${tracesUrl} rejected ${partialSuccess.rejectedSpans} spans: ${partialSuccess.errorMessage}`
      );
    }
  }
}
