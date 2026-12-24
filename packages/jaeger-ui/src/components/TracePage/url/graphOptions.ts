// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { firstParamValue, parseOnOff, stringifyOnOff } from '.';
import {
  collectTraceGraphOptions,
  EColorBy,
  EDetailLevel,
  EGraphDirection,
  EGraphSpacing,
  type TTraceGraphOptions,
} from '../TraceGraph/options';

// enumValueOf returns the member of a string enum that equals `value`, which a URL or localStorage supplies.
function enumValueOf<T extends string>(members: Record<string, T>, value: unknown): T | undefined {
  return Object.values(members).find(member => member === value);
}

// How the URL of the trace page carries one option.
export type TOptionUrlCodec<T> = {
  // The name of the URL parameter.
  param: string;
  // The result is undefined for a value that is not a value of the option.
  parse(value: unknown): T | undefined;
  // The function must not throw for a value of another type, because `readSavedOptions()` calls it with a
  // value from localStorage to find out whether `parse` returns that value again.
  stringify(value: T): string;
};

function enumUrlCodec<T extends string>(param: string, members: Record<string, T>): TOptionUrlCodec<T> {
  return { param, parse: value => enumValueOf(members, value), stringify: value => value };
}

function onOffUrlCodec(param: string): TOptionUrlCodec<boolean> {
  return {
    param,
    parse: value => (typeof value === 'string' ? (parseOnOff(value) ?? undefined) : undefined),
    stringify: stringifyOnOff,
  };
}

// The URL parser, the URL writer and the saved options take the URL form of each option from this table,
// so an option is added by an entry here and a default in TraceGraph/options.ts.
export const TRACE_GRAPH_OPTION_URL_CODECS: {
  [K in keyof TTraceGraphOptions]: TOptionUrlCodec<TTraceGraphOptions[K]>;
} = {
  detailLevel: enumUrlCodec('graphDetail', EDetailLevel),
  splitByInstance: onOffUrlCodec('graphSplitByInstance'),
  combineRepeatedNodes: onOffUrlCodec('graphCombineRepeatedNodes'),
  colorBy: enumUrlCodec('graphColor', EColorBy),
  showCallOrder: onOffUrlCodec('graphCallOrder'),
  direction: enumUrlCodec('graphDirection', EGraphDirection),
  spacing: enumUrlCodec('graphSpacing', EGraphSpacing),
};

// An option is absent from the result when the URL does not set it or sets a value that is not known.
export function parseTraceGraphOptionsFromUrl(search: string): Partial<TTraceGraphOptions> {
  return collectTraceGraphOptions(name => {
    const codec = TRACE_GRAPH_OPTION_URL_CODECS[name];
    return codec.parse(firstParamValue(search, codec.param));
  });
}

export function stringifyTraceGraphOptions(options: Partial<TTraceGraphOptions>): Record<string, string> {
  const params: Record<string, string> = {};
  const setParam = <K extends keyof TTraceGraphOptions>(name: K) => {
    const value = options[name];
    const codec = TRACE_GRAPH_OPTION_URL_CODECS[name];
    if (value !== undefined) params[codec.param] = codec.stringify(value as TTraceGraphOptions[K]);
  };
  (Object.keys(options) as (keyof TTraceGraphOptions)[]).forEach(name => setParam(name));
  return params;
}
