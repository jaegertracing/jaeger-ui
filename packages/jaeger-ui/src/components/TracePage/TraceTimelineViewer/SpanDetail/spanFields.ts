// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { makeAttributes } from '../../../../model/attributes';
import { IAttribute, IAttributes, IOtelSpan, StatusCode, UNKNOWN_SCOPE_NAME } from '../../../../types/otel';

/** The key of the status code row that getSpanFields() returns. */
export const STATUS_CODE_FIELD = 'status.code';

/**
 * The fields that OTLP defines on the span itself, as rows for the "Span" section of the span
 * detail panel. The keys are the OTLP field names. An unset status and a missing parent have
 * no row.
 */
export function getSpanFields(span: IOtelSpan): IAttributes {
  const fields: IAttribute[] = [{ key: 'kind', value: span.kind.toLowerCase() }];
  if (span.status.code !== StatusCode.UNSET) {
    fields.push({ key: STATUS_CODE_FIELD, value: span.status.code.toLowerCase() });
  }
  if (span.status.message) fields.push({ key: 'status.message', value: span.status.message });
  if (span.parentSpanID) fields.push({ key: 'parent_span_id', value: span.parentSpanID });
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
