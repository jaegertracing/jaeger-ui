// Copyright (c) 2019 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

// oxlint-disable-next-line no-restricted-imports
import { KeyValuePair, Span } from '../types/trace';
import { IOtelSpan, IAttribute, SpanKind, StatusCode, UNKNOWN_SCOPE_NAME } from '../types/otel';
import { TNil } from '../types';

// The search and the attribute criterion of the span filter treat the OTLP fields of a span as
// attributes under the tag names that the backend gives them in a legacy span, so that the
// search span.kind=client and the criterion span.kind:client find the same spans in a trace of
// either model. An error status also counts as an `error` tag with the value true, because an
// OTLP span reports an error in its status and need not carry an `error` attribute.
export function otlpFieldsAsLegacyTags(span: IOtelSpan): IAttribute[] {
  const tags: IAttribute[] = [];
  if (span.kind !== SpanKind.UNSPECIFIED) tags.push({ key: 'span.kind', value: span.kind.toLowerCase() });
  if (span.status.code === StatusCode.ERROR) tags.push({ key: 'error', value: true });
  if (span.status.code !== StatusCode.UNSET) {
    tags.push({ key: 'otel.status_code', value: span.status.code });
  }
  if (span.status.message) tags.push({ key: 'otel.status_description', value: span.status.message });
  const { name, version } = span.instrumentationScope;
  if (name !== UNKNOWN_SCOPE_NAME) tags.push({ key: 'otel.scope.name', value: name });
  if (version) tags.push({ key: 'otel.scope.version', value: version });
  if (span.traceState) tags.push({ key: 'w3c.tracestate', value: span.traceState });
  return tags;
}

/** The text of an attribute value as the search and the span filter match it. */
export function stringifyAttributeValue(value: unknown): string {
  if (typeof value === 'object' && value !== null && !(value instanceof Uint8Array)) {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

export default function filterSpans(textFilter: string, spans: ReadonlyArray<Span | IOtelSpan> | TNil) {
  if (!spans) {
    return null;
  }

  // if a span field includes at least one filter in includeFilters, the span is a match
  const includeFilters: string[] = [];

  // values with keys that include text in any one of the excludeKeys will be ignored
  const excludeKeys: string[] = [];

  // split textFilter by whitespace, but not that in double quotes, remove empty strings, and extract includeFilters and excludeKeys
  const regex = /[^\s"]+|"([^"]*)"/g;
  const match = textFilter.match(regex);
  const results = match ? match.map(e => e.replace(/"(.*)"/, '$1')) : [];

  results.filter(Boolean).forEach(w => {
    if (w[0] === '-') {
      excludeKeys.push(w.substr(1).toLowerCase());
    } else {
      includeFilters.push(w.toLowerCase());
    }
  });

  const isTextInFilters = (filters: Array<string>, text: string) =>
    filters.some(filter => text.toLowerCase().includes(filter));

  const isTextInKeyValues = (kvs: ReadonlyArray<KeyValuePair | IAttribute>) =>
    kvs
      ? kvs.some(kv => {
          // ignore checking key and value for a match if key is in excludeKeys
          if (isTextInFilters(excludeKeys, kv.key)) return false;
          const value = (kv as any).value; // handle legacy KeyValuePair and IAttribute
          if (value === null || value === undefined) return false;
          const valueString = stringifyAttributeValue(value);
          // match if key, value or key=value string matches an item in includeFilters
          return (
            isTextInFilters(includeFilters, kv.key) ||
            isTextInFilters(includeFilters, valueString) ||
            isTextInFilters(includeFilters, `${kv.key}=${valueString}`)
          );
        })
      : false;

  const isSpanAMatch = (span: Span | IOtelSpan) => {
    if ('operationName' in span) {
      // Legacy Span
      return (
        isTextInFilters(includeFilters, span.operationName) ||
        isTextInFilters(includeFilters, span.process.serviceName) ||
        isTextInKeyValues(span.tags) ||
        (Array.isArray(span.logs) && span.logs.some(log => isTextInKeyValues(log.fields))) ||
        isTextInKeyValues(span.process.tags) ||
        includeFilters.some(filter => filter === span.spanID)
      );
    }
    // IOtelSpan
    return (
      isTextInFilters(includeFilters, span.name) ||
      isTextInFilters(includeFilters, span.resource.serviceName) ||
      isTextInKeyValues(span.attributes.entries()) ||
      isTextInKeyValues(otlpFieldsAsLegacyTags(span)) ||
      (Array.isArray(span.events) &&
        span.events.some(event => isTextInKeyValues(event.attributes.entries()))) ||
      isTextInKeyValues(span.resource.attributes.entries()) ||
      includeFilters.some(filter => filter === span.spanID)
    );
  };

  // declare as const because need to disambiguate the type
  const rv: Set<string> = new Set(spans.filter(isSpanAMatch).map((span: Span | IOtelSpan) => span.spanID));
  return rv;
}
