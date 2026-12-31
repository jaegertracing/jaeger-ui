// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { useConfig } from './useConfig';
import { getSpanColorGroupFn, TSpanColorGroupFn } from '../utils/span-color-group';

/**
 * Returns the function that gives the color key of a span, per `traceTimeline.defaultSpanColorGroup`.
 * The function keeps its identity while the configuration does not change.
 */
export function useSpanColorGroup(): TSpanColorGroupFn {
  return getSpanColorGroupFn(useConfig().traceTimeline?.defaultSpanColorGroup);
}
