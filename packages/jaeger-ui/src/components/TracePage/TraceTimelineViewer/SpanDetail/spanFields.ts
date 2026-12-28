// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { makeAttributes } from '../../../../model/attributes';
import { IAttribute, IAttributes, IOtelSpan, UNKNOWN_SCOPE_NAME } from '../../../../types/otel';

/**
 * The trace state and the flags of the span, as rows for the "Span" section of the span detail
 * panel. The keys are the OTLP field names. A field without a value has no row.
 */
export function getSpanFields(span: IOtelSpan): IAttributes {
  const fields: IAttribute[] = [];
  if (span.traceState) fields.push({ key: 'trace_state', value: span.traceState });
  if (span.flags) fields.push({ key: 'flags', value: `0x${span.flags.toString(16)}` });
  return makeAttributes(fields);
}

/**
 * The instrumentation scope of the span, as rows for the "Scope" section of the span detail
 * panel: its name and version, then its attributes. A span without a scope has no rows.
 */
export function getScopeFields(span: IOtelSpan): IAttributes {
  const { name, version, attributes } = span.instrumentationScope;
  const fields: IAttribute[] = [];
  if (name && name !== UNKNOWN_SCOPE_NAME) fields.push({ key: 'name', value: name });
  if (version) fields.push({ key: 'version', value: version });
  return makeAttributes(attributes ? fields.concat(attributes.entries()) : fields);
}
