// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import memoizeOne from 'memoize-one';

import { useConfig } from '../../../hooks/useConfig';
import {
  AttributeValue,
  IOtelSpan,
  IResource,
  SpanKind,
  StatusCode,
  UNKNOWN_SCOPE_NAME,
} from '../../../types/otel';

export interface IAttributeColumn {
  key: string;
  width: number;
}

export interface IAvailableAttributeKey {
  key: string;
  spanCount: number;
}

const OTLP_FIELD_KEYS = [
  'span.kind',
  'error',
  'otel.status_code',
  'otel.status_description',
  'otel.scope.name',
  'otel.scope.version',
  'w3c.tracestate',
] as const;

function safeStringify(value: object): string {
  try {
    return JSON.stringify(value);
  } catch {
    return '[unserializable]';
  }
}

/** Enabled unless explicitly disabled via config (default on). */
export function useAttributeColumnsEnabled(): boolean {
  return useConfig().traceTimeline?.attributeColumnsEnabled !== false;
}

/** Formats an OTel attribute value into a compact single-line string for a table column cell. */
export function formatAttributeColumnValue(value: AttributeValue | null | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (value instanceof Uint8Array) {
    return safeStringify(Array.from(value));
  }
  if (typeof value === 'object') {
    return safeStringify(value);
  }
  return String(value);
}

function getOtlpFieldValue(span: IOtelSpan, key: string): string | undefined {
  switch (key) {
    case 'span.kind':
      return span.kind && span.kind !== SpanKind.UNSPECIFIED ? span.kind.toLowerCase() : undefined;
    case 'error':
      return span.status?.code === StatusCode.ERROR ? 'true' : undefined;
    case 'otel.status_code':
      return span.status && span.status.code !== StatusCode.UNSET ? span.status.code : undefined;
    case 'otel.status_description':
      return span.status?.message ? span.status.message : undefined;
    case 'otel.scope.name':
      return span.instrumentationScope && span.instrumentationScope.name !== UNKNOWN_SCOPE_NAME
        ? span.instrumentationScope.name
        : undefined;
    case 'otel.scope.version':
      return span.instrumentationScope?.version ? span.instrumentationScope.version : undefined;
    case 'w3c.tracestate':
      return span.traceState ? span.traceState : undefined;
    default:
      return undefined;
  }
}

/**
 * Resolves the display string for `key` on `span` in O(1) time without linear attribute scans.
 * Priority: span attributes -> resource attributes -> OTLP span fields (matching filterSpans).
 * Returns `undefined` when the span does not carry `key`.
 */
export function getSpanAttributeColumnValue(span: IOtelSpan, key: string): string | undefined {
  const spanAttr = span.attributes?.getValue(key);
  if (spanAttr !== undefined && spanAttr !== null) {
    return formatAttributeColumnValue(spanAttr);
  }
  const resourceAttr = span.resource?.attributes?.getValue(key);
  if (resourceAttr !== undefined && resourceAttr !== null) {
    return formatAttributeColumnValue(resourceAttr);
  }
  return getOtlpFieldValue(span, key);
}

function getPrefixRank(lowerKey: string, normalizedPrefixes: readonly string[]): number {
  for (let i = 0; i < normalizedPrefixes.length; i++) {
    if (lowerKey.startsWith(normalizedPrefixes[i])) {
      return i;
    }
  }
  return normalizedPrefixes.length;
}

function buildAvailableAttributeKeys(
  spans: ReadonlyArray<IOtelSpan>,
  topTagPrefixes?: readonly string[]
): IAvailableAttributeKey[] {
  if (spans.length === 0) {
    return [];
  }

  const counts = new Map<string, number>();

  // Spans from the same OTLP ResourceSpans batch share an IResource reference. Counting spans per
  // unique IResource avoids re-iterating resource attribute keys across tens of thousands of spans.
  const resourceSpanCounts = new Map<IResource, number>();
  for (const span of spans) {
    if (span.resource) {
      resourceSpanCounts.set(span.resource, (resourceSpanCounts.get(span.resource) ?? 0) + 1);
    }
  }

  for (const [resource, resSpanCount] of resourceSpanCounts) {
    for (const rKey of resource.attributes?.keys() ?? []) {
      if (resource.attributes.getValue(rKey) != null) {
        counts.set(rKey, (counts.get(rKey) ?? 0) + resSpanCount);
      }
    }
  }

  for (const span of spans) {
    const resourceAttrs = span.resource?.attributes;
    const spanAttrs = span.attributes;

    for (const sKey of spanAttrs?.keys() ?? []) {
      if (spanAttrs.getValue(sKey) == null) continue;
      if (resourceAttrs?.getValue(sKey) == null) {
        counts.set(sKey, (counts.get(sKey) ?? 0) + 1);
      }
    }

    for (const fieldKey of OTLP_FIELD_KEYS) {
      if (getOtlpFieldValue(span, fieldKey) === undefined) continue;
      if (spanAttrs?.getValue(fieldKey) == null && resourceAttrs?.getValue(fieldKey) == null) {
        counts.set(fieldKey, (counts.get(fieldKey) ?? 0) + 1);
      }
    }
  }

  const normalizedPrefixes = (topTagPrefixes ?? []).map(p => p.toLowerCase());
  const items: IAvailableAttributeKey[] = [];
  for (const [key, spanCount] of counts) {
    items.push({ key, spanCount });
  }

  items.sort((a, b) => {
    if (normalizedPrefixes.length > 0) {
      const aRank = getPrefixRank(a.key.toLowerCase(), normalizedPrefixes);
      const bRank = getPrefixRank(b.key.toLowerCase(), normalizedPrefixes);
      if (aRank !== bRank) {
        return aRank - bRank;
      }
    }
    if (b.spanCount !== a.spanCount) {
      return b.spanCount - a.spanCount;
    }
    return a.key < b.key ? -1 : 1;
  });

  return items;
}

/**
 * Lazily discovers all available attribute keys and their per-span occurrence counts in a trace.
 * Memoized on `(spans, topTagPrefixes)` so repeated opens of the column picker do no extra work.
 */
export const discoverTraceAttributeKeys: (
  spans: ReadonlyArray<IOtelSpan>,
  topTagPrefixes?: readonly string[]
) => IAvailableAttributeKey[] = memoizeOne(buildAvailableAttributeKeys);
