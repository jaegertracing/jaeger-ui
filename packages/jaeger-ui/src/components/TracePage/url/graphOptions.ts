// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { firstParamValue, parseOnOff, stringifyOnOff } from '.';
import { pickValidOptions, type TTraceGraphOptions } from '../TraceGraph/options';

const PARAM_NAMES = {
  detailLevel: 'graphDetail',
  splitByInstance: 'graphSplitByInstance',
  combineRepeatedNodes: 'graphCombineRepeatedNodes',
  colorBy: 'graphColor',
  showCallOrder: 'graphCallOrder',
  direction: 'graphDirection',
  spacing: 'graphSpacing',
} as const satisfies Record<keyof TTraceGraphOptions, string>;

// An option is absent from the result when the URL does not set it or sets a value that is not known.
export function parseTraceGraphOptionsFromUrl(search: string): Partial<TTraceGraphOptions> {
  return pickValidOptions({
    detailLevel: firstParamValue(search, PARAM_NAMES.detailLevel),
    splitByInstance: parseOnOff(firstParamValue(search, PARAM_NAMES.splitByInstance)),
    combineRepeatedNodes: parseOnOff(firstParamValue(search, PARAM_NAMES.combineRepeatedNodes)),
    colorBy: firstParamValue(search, PARAM_NAMES.colorBy),
    showCallOrder: parseOnOff(firstParamValue(search, PARAM_NAMES.showCallOrder)),
    direction: firstParamValue(search, PARAM_NAMES.direction),
    spacing: firstParamValue(search, PARAM_NAMES.spacing),
  });
}

export function stringifyTraceGraphOptions(options: Partial<TTraceGraphOptions>): Record<string, string> {
  const params: Record<string, string> = {};
  for (const name of Object.keys(PARAM_NAMES) as Array<keyof TTraceGraphOptions>) {
    const value = options[name];
    if (value !== undefined) {
      params[PARAM_NAMES[name]] = typeof value === 'boolean' ? stringifyOnOff(value) : value;
    }
  }
  return params;
}
