// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

// The level of detail: what one node of the graph stands for.
export enum EDetailLevel {
  Service = 'service',
  Endpoint = 'endpoint',
  Span = 'span',
}

// What the fill of a node shows.
export enum EColorBy {
  Service = 'service',
  Time = 'time',
  SelfTime = 'selftime',
}

// How much space the layout leaves between the nodes.
export enum EGraphSpacing {
  Compact = 'compact',
  Comfortable = 'comfortable',
}

export type TTraceGraphOptions = {
  detailLevel: EDetailLevel;
  // Whether two instances of one service are two nodes. It applies to the Service and Endpoint levels.
  splitByInstance: boolean;
  // Whether all the nodes of one node key are drawn as one node. It applies to the Service and Endpoint
  // levels.
  combineRepeatedNodes: boolean;
  colorBy: EColorBy;
  // Whether each node shows its number in the order in which the nodes were first called.
  showCallOrder: boolean;
  spacing: EGraphSpacing;
};

export const DEFAULT_TRACE_GRAPH_OPTIONS: TTraceGraphOptions = {
  detailLevel: EDetailLevel.Service,
  splitByInstance: false,
  combineRepeatedNodes: false,
  colorBy: EColorBy.Service,
  showCallOrder: false,
  spacing: EGraphSpacing.Compact,
};

// The levels whose nodes are visit nodes, which TVisitNodeData defines.
export type TVisitNodeLevel = EDetailLevel.Service | EDetailLevel.Endpoint;

// collectTraceGraphOptions returns the options for which `optionValueOf` returns a value.
export function collectTraceGraphOptions(
  optionValueOf: <K extends keyof TTraceGraphOptions>(name: K) => TTraceGraphOptions[K] | undefined
): Partial<TTraceGraphOptions> {
  const options: Partial<TTraceGraphOptions> = {};
  const collectOption = <K extends keyof TTraceGraphOptions>(name: K) => {
    const value = optionValueOf(name);
    if (value !== undefined) options[name] = value;
  };
  (Object.keys(DEFAULT_TRACE_GRAPH_OPTIONS) as (keyof TTraceGraphOptions)[]).forEach(name =>
    collectOption(name)
  );
  return options;
}
