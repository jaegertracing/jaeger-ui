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
  colorBy: EColorBy;
  spacing: EGraphSpacing;
};

export const DEFAULT_TRACE_GRAPH_OPTIONS: TTraceGraphOptions = {
  detailLevel: EDetailLevel.Service,
  splitByInstance: false,
  colorBy: EColorBy.Service,
  spacing: EGraphSpacing.Compact,
};

// The levels whose nodes are visit nodes, which TVisitNodeData defines.
export type TVisitNodeLevel = EDetailLevel.Service | EDetailLevel.Endpoint;

// enumValueOf returns the member of a string enum that equals `value`, which a URL or localStorage supplies.
export function enumValueOf<T extends string>(members: Record<string, T>, value: unknown): T | undefined {
  return Object.values(members).find(member => member === value);
}
