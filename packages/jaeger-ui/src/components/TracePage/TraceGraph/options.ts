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

// The values of the direction option: a direction from a caller to the node that it calls, or Auto, for
// which `layoutDirectionOf()` chooses one.
export enum EGraphDirection {
  Auto = 'auto',
  LeftToRight = 'left-to-right',
  TopDown = 'top-down',
}

// A direction that a layout can have.
export type TLayoutDirection = Exclude<EGraphDirection, EGraphDirection.Auto>;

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
  // The direction option applies to the Service and Endpoint levels, because RFC 0010 leaves the Span level
  // unchanged.
  direction: EGraphDirection;
  spacing: EGraphSpacing;
};

export const DEFAULT_TRACE_GRAPH_OPTIONS: TTraceGraphOptions = {
  detailLevel: EDetailLevel.Service,
  splitByInstance: false,
  combineRepeatedNodes: false,
  colorBy: EColorBy.Service,
  showCallOrder: false,
  direction: EGraphDirection.Auto,
  spacing: EGraphSpacing.Compact,
};

export function layoutDirectionOf(direction: EGraphDirection, isCombinedGraph: boolean): TLayoutDirection {
  if (direction !== EGraphDirection.Auto) return direction;
  return isCombinedGraph ? EGraphDirection.TopDown : EGraphDirection.LeftToRight;
}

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
