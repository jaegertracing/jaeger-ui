// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import memoizeOne from 'memoize-one';

import { IOtelSpan } from '../types/otel';

/**
 * The presets for `traceTimeline.spanColorGroup`, which decides the key that a span is colored by.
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

const byServiceInstance: TSpanColorGroupFn = ({ resource }) => {
  const namespace = resource.attributes.getValue(SERVICE_NAMESPACE);
  const instanceID = resource.attributes.getValue(SERVICE_INSTANCE_ID);
  if (namespace == null && instanceID == null) {
    return resource.serviceName;
  }
  // An array keeps 'a' + 'b:c' and 'a:b' + 'c' apart, which joining with a separator would not.
  return JSON.stringify([resource.serviceName, String(namespace ?? ''), String(instanceID ?? '')]);
};

/**
 * Turns the configured preset into the function that returns the color key of a span. Memoized on
 * the preset, so the configuration is read once rather than for every span, and the function keeps
 * its identity across renders.
 */
export const getSpanColorGroupFn = memoizeOne((preset: unknown): TSpanColorGroupFn => {
  switch (preset ?? DEFAULT_SPAN_COLOR_GROUP) {
    case 'service-name':
      return byServiceName;
    case 'otel-service-instance':
      return byServiceInstance;
    default:
      console.warn(
        `Unknown value '${String(preset)}' for 'traceTimeline.spanColorGroup', using '${DEFAULT_SPAN_COLOR_GROUP}'`
      );
      return byServiceName;
  }
});
