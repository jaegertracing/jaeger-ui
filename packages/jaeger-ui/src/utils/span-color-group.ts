// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import memoizeOne from 'memoize-one';

import { IOtelSpan } from '../types/otel';

/**
 * The presets for `traceTimeline.defaultSpanColorGroup`, which decides the key that a span is colored by.
 *
 * - `'service-name'` (default): `service.name`, the behavior of earlier releases.
 * - `'otel-service-instance'`: `service.name`, `service.namespace` and `service.instance.id`, so that
 *   instances of one service get different colors. A span whose resource has neither of the last two
 *   attributes is colored as with `'service-name'`.
 *   @see https://opentelemetry.io/docs/specs/semconv/registry/attributes/service/
 */
export type TSpanColorGroupPreset = 'service-name' | 'otel-service-instance';

// The span only as wide as the presets read it.
type TColorGroupSpan = Pick<IOtelSpan, 'resource'>;

export type TSpanColorGroupFn = (span: TColorGroupSpan) => string;

const DEFAULT_SPAN_COLOR_GROUP: TSpanColorGroupPreset = 'service-name';

const SERVICE_NAMESPACE = 'service.namespace';
const SERVICE_INSTANCE_ID = 'service.instance.id';

const byServiceName: TSpanColorGroupFn = span => span.resource.serviceName;

// Only scalar values identify an instance. Arrays and maps (OTLP kvlist values, which the parser keeps
// as null-prototype objects that String() cannot convert) are treated as absent.
function scalarAttribute(span: TColorGroupSpan, key: string): string | undefined {
  const value = span.resource.attributes.getValue(key);
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : undefined;
}

const byServiceInstance: TSpanColorGroupFn = span => {
  const namespace = scalarAttribute(span, SERVICE_NAMESPACE);
  const instanceID = scalarAttribute(span, SERVICE_INSTANCE_ID);
  if (namespace === undefined && instanceID === undefined) {
    return span.resource.serviceName;
  }
  // An array keeps 'a' + 'b:c' and 'a:b' + 'c' apart, which joining with a separator would not.
  return JSON.stringify([span.resource.serviceName, namespace ?? '', instanceID ?? '']);
};

/**
 * Turns the configured preset into the function that returns the color key of a span. Both preset
 * functions are module constants, so the result keeps its identity either way; the memoization only
 * keeps an unknown preset from logging its warning on every render.
 */
export const getSpanColorGroupFn = memoizeOne((preset: unknown): TSpanColorGroupFn => {
  switch (preset ?? DEFAULT_SPAN_COLOR_GROUP) {
    case 'service-name':
      return byServiceName;
    case 'otel-service-instance':
      return byServiceInstance;
    default:
      console.warn(
        `Unknown value '${String(preset)}' for 'traceTimeline.defaultSpanColorGroup', using '${DEFAULT_SPAN_COLOR_GROUP}'`
      );
      return byServiceName;
  }
});
