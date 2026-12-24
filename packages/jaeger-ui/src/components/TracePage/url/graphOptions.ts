// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { firstParamValue, parseOnOff, stringifyOnOff } from '.';
import {
  EColorBy,
  EDetailLevel,
  EGraphSpacing,
  enumValueOf,
  type TTraceGraphOptions,
} from '../TraceGraph/options';

const PARAM_NAMES = {
  detailLevel: 'graphDetail',
  splitByInstance: 'graphSplitByInstance',
  colorBy: 'graphColor',
  spacing: 'graphSpacing',
} as const satisfies Record<keyof TTraceGraphOptions, string>;

// An option is absent from the result when the URL does not set it or sets a value that is not known.
export function parseTraceGraphOptionsFromUrl(search: string): Partial<TTraceGraphOptions> {
  const options: Partial<TTraceGraphOptions> = {};
  const detailLevel = enumValueOf(EDetailLevel, firstParamValue(search, PARAM_NAMES.detailLevel));
  const splitByInstance = parseOnOff(firstParamValue(search, PARAM_NAMES.splitByInstance));
  const colorBy = enumValueOf(EColorBy, firstParamValue(search, PARAM_NAMES.colorBy));
  const spacing = enumValueOf(EGraphSpacing, firstParamValue(search, PARAM_NAMES.spacing));
  if (detailLevel !== undefined) options.detailLevel = detailLevel;
  if (splitByInstance !== null) options.splitByInstance = splitByInstance;
  if (colorBy !== undefined) options.colorBy = colorBy;
  if (spacing !== undefined) options.spacing = spacing;
  return options;
}

export function stringifyTraceGraphOptions(options: Partial<TTraceGraphOptions>): Record<string, string> {
  const params: Record<string, string> = {};
  if (options.detailLevel !== undefined) params[PARAM_NAMES.detailLevel] = options.detailLevel;
  if (options.splitByInstance !== undefined) {
    params[PARAM_NAMES.splitByInstance] = stringifyOnOff(options.splitByInstance);
  }
  if (options.colorBy !== undefined) params[PARAM_NAMES.colorBy] = options.colorBy;
  if (options.spacing !== undefined) params[PARAM_NAMES.spacing] = options.spacing;
  return params;
}
