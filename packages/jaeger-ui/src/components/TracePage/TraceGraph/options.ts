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
  // The direction of the layout at the Service and Endpoint levels. The Span level is always laid out left to
  // right.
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

// In the prototype of this view, a tree opened at the largest zoom from left to right, and a combined graph
// opened at the largest zoom top down (RFC 0010).
export function layoutDirectionOf(direction: EGraphDirection, isCombinedGraph: boolean): TLayoutDirection {
  if (direction !== EGraphDirection.Auto) return direction;
  return isCombinedGraph ? EGraphDirection.TopDown : EGraphDirection.LeftToRight;
}

function enumValueOf<T extends string>(members: Record<string, T>, value: unknown): T | undefined {
  return Object.values(members).find(member => member === value);
}

// Keeps the options whose values are valid, because a URL or storage supplies them as untrusted input.
export function pickValidOptions(
  rawOptions: Record<keyof TTraceGraphOptions, unknown>
): Partial<TTraceGraphOptions> {
  const options: Partial<TTraceGraphOptions> = {};
  const detailLevel = enumValueOf(EDetailLevel, rawOptions.detailLevel);
  const colorBy = enumValueOf(EColorBy, rawOptions.colorBy);
  const direction = enumValueOf(EGraphDirection, rawOptions.direction);
  const spacing = enumValueOf(EGraphSpacing, rawOptions.spacing);
  if (detailLevel !== undefined) options.detailLevel = detailLevel;
  if (typeof rawOptions.splitByInstance === 'boolean') options.splitByInstance = rawOptions.splitByInstance;
  if (typeof rawOptions.combineRepeatedNodes === 'boolean')
    options.combineRepeatedNodes = rawOptions.combineRepeatedNodes;
  if (colorBy !== undefined) options.colorBy = colorBy;
  if (typeof rawOptions.showCallOrder === 'boolean') options.showCallOrder = rawOptions.showCallOrder;
  if (direction !== undefined) options.direction = direction;
  if (spacing !== undefined) options.spacing = spacing;
  return options;
}
