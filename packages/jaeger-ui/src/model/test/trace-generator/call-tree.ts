// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import type { ITraceSpec } from '../trace-contract-spec';
import { type ISpanInput, type ITraceBuilder, createTraceBuilder } from './builder.ts';
import { createRandom } from './random.ts';

/** The service of the root service node of a call tree. The others are `service-01`, `service-02`, ... */
export const ROOT_SERVICE_NAME = 'frontend';

export const DEFAULT_SEED = 1;

// The range of the duration of a span that has no children, in microseconds.
const MIN_LEAF_SPAN_DURATION = 1000;
const MAX_LEAF_SPAN_DURATION = 50000;

/**
 * The parameters of a call tree. A call tree is a tree of calls between services in which
 * every call produces one service node (model/service-hops/service-nodes.ts): an entry span of
 * kind `server` in the called service, with internal spans and the calls to other services
 * under it. The request that starts the root service node counts as a call.
 *
 * The root service node is in the root service. Each callee is the next service in turn that is
 * not the service of the caller, and the turn returns to the root service after the last
 * service. A tree of one service is therefore its root service node alone.
 */
export interface ICallTreeParams {
  /**
   * The number of services, the root service included. A tree with fewer service nodes than
   * services uses fewer.
   */
  serviceCount: number;
  /**
   * The number of calls on the longest path from the root service node to a leaf service node.
   * Every level makes its enclosing span 1.1 times as long, so in a tree deeper than about 250
   * calls the duration of the root span can leave the range of safe integers, and the conversion
   * to OTLP then rejects the spec.
   */
  callDepth: number;
  /**
   * The number of callees of each service node. With fewer other services, a callee repeats.
   * Defaults to 2.
   */
  calleesPerServiceNode?: number;
  /** The number of calls from a service node to each of its callees. Defaults to 1. */
  callsPerCallee?: number;
  /**
   * Defaults to 1. A service with more instances spreads its service nodes over them in turn, and
   * the spans of an instance carry the resource attribute `service.instance.id`.
   */
  instancesPerService?: number;
  /** The number of internal spans under each entry span. Defaults to 1. */
  internalSpansPerServiceNode?: number;
  /**
   * The number of service nodes whose entry span has the status `error`. The seed picks them
   * from all service nodes, the root service node included. Defaults to 0.
   */
  failedCallCount?: number;
  /**
   * The tree stops growing at this number of spans, which is at least 1. It grows one level at
   * a time, so the limit cuts the deepest level short and leaves the upper levels whole.
   */
  maxSpanCount?: number;
  /** Decides which calls fail and how long the spans without children last. Defaults to `DEFAULT_SEED`. */
  seed?: number;
}

/** The compiler rejects this object when its keys are not the fields of `ICallTreeParams`. */
export const CALL_TREE_PARAM_NAMES = Object.keys({
  serviceCount: 0,
  callDepth: 0,
  calleesPerServiceNode: 0,
  callsPerCallee: 0,
  instancesPerService: 0,
  internalSpansPerServiceNode: 0,
  failedCallCount: 0,
  maxSpanCount: 0,
  seed: 0,
} satisfies Required<ICallTreeParams>) as (keyof ICallTreeParams)[];

/** One service node of the tree, from the time the tree is planned until its spans are added. */
interface IServiceNodePlan {
  /** 0 is `ROOT_SERVICE_NAME`. */
  serviceIndex: number;
  /** The number of calls between the root service node and this service node. */
  callDepth: number;
  hasCalls: boolean;
  /** The service node from which the call is made. The root service node has none. */
  caller?: IServiceNodePlan;
  entrySpanID?: string;
}

/** Returns the service nodes of the tree one level after another, so that a caller precedes its callees. */
function planServiceNodes(
  {
    serviceCount,
    callDepth,
    calleesPerServiceNode,
    callsPerCallee,
  }: Required<
    Pick<ICallTreeParams, 'serviceCount' | 'callDepth' | 'calleesPerServiceNode' | 'callsPerCallee'>
  >,
  maxServiceNodeCount: number
): IServiceNodePlan[] {
  const serviceNodes: IServiceNodePlan[] = [{ serviceIndex: 0, callDepth: 0, hasCalls: false }];
  let nextServiceIndex = 1;
  for (
    let index = 0;
    serviceCount > 1 && index < serviceNodes.length && serviceNodes.length < maxServiceNodeCount;
    index++
  ) {
    const caller = serviceNodes[index];
    if (caller.callDepth === callDepth) break;
    for (
      let callee = 0;
      callee < calleesPerServiceNode && serviceNodes.length < maxServiceNodeCount;
      callee++
    ) {
      let serviceIndex = nextServiceIndex++ % serviceCount;
      // The generator adds no client spans, so a call inside one service would start a service node
      // only between two instances.
      if (serviceIndex === caller.serviceIndex) serviceIndex = nextServiceIndex++ % serviceCount;
      for (let call = 0; call < callsPerCallee && serviceNodes.length < maxServiceNodeCount; call++) {
        serviceNodes.push({ serviceIndex, callDepth: caller.callDepth + 1, hasCalls: false, caller });
        caller.hasCalls = true;
      }
    }
  }
  return serviceNodes;
}

/** Returns `count` of the service nodes, picked by the random sequence. */
function sampleServiceNodes(
  serviceNodes: IServiceNodePlan[],
  count: number,
  random: () => number
): Set<IServiceNodePlan> {
  // A partial shuffle: after it, the first `count` entries are a random sample.
  const shuffledServiceNodes = [...serviceNodes];
  for (let index = 0; index < count; index++) {
    const pickedIndex = index + Math.floor(random() * (shuffledServiceNodes.length - index));
    [shuffledServiceNodes[index], shuffledServiceNodes[pickedIndex]] = [
      shuffledServiceNodes[pickedIndex],
      shuffledServiceNodes[index],
    ];
  }
  return new Set(shuffledServiceNodes.slice(0, count));
}

/**
 * Adds a call tree to a builder. With `parentSpanID` the entry span of the root service node is a
 * child of that span, which puts a generated subtree under spans that were added by hand. That
 * entry span starts a service node of the service hops model only when the span given by
 * `parentSpanID` is in another service, has another `service.instance.id`, or is a `client` or
 * `producer` span.
 */
export function addCallTree(builder: ITraceBuilder, params: ICallTreeParams, parentSpanID?: string): void {
  const {
    serviceCount,
    callDepth,
    calleesPerServiceNode = 2,
    callsPerCallee = 1,
    instancesPerService = 1,
    internalSpansPerServiceNode = 1,
    failedCallCount = 0,
    maxSpanCount = Infinity,
    seed = DEFAULT_SEED,
  } = params;
  const random = createRandom(seed);
  const randomLeafSpanDuration = () =>
    MIN_LEAF_SPAN_DURATION + Math.floor(random() * (MAX_LEAF_SPAN_DURATION - MIN_LEAF_SPAN_DURATION));

  // The service nodes are planned before any span is added, because the failed calls are picked
  // from the whole tree and a span gets its status when it is added.
  const serviceNodes = planServiceNodes(
    { serviceCount, callDepth, calleesPerServiceNode, callsPerCallee },
    Math.ceil(maxSpanCount / (1 + internalSpansPerServiceNode))
  );
  if (failedCallCount > serviceNodes.length) {
    throw new Error(
      `failedCallCount is ${failedCallCount}, and the call tree has ${serviceNodes.length} calls`
    );
  }
  const failedServiceNodes = sampleServiceNodes(serviceNodes, failedCallCount, random);

  const serviceNodeCountsByService = Array.from({ length: serviceCount }, () => 0);
  let remainingSpanCount = maxSpanCount;
  for (const serviceNode of serviceNodes) {
    const serviceName =
      serviceNode.serviceIndex === 0
        ? ROOT_SERVICE_NAME
        : `service-${String(serviceNode.serviceIndex).padStart(2, '0')}`;
    const instance = serviceNodeCountsByService[serviceNode.serviceIndex]++ % instancesPerService;
    const resource: Pick<ISpanInput, 'serviceName' | 'resourceAttributes'> = {
      serviceName,
      ...(instancesPerService > 1
        ? { resourceAttributes: [{ key: 'service.instance.id', value: `${serviceName}-${instance + 1}` }] }
        : {}),
    };
    const internalSpanCount = Math.min(internalSpansPerServiceNode, remainingSpanCount - 1);
    remainingSpanCount -= 1 + internalSpanCount;
    serviceNode.entrySpanID = builder.addSpan({
      ...resource,
      name: `GET /${serviceName}`,
      kind: 'server',
      parentSpanID: serviceNode.caller ? serviceNode.caller.entrySpanID : parentSpanID,
      ...(failedServiceNodes.has(serviceNode) ? { status: { code: 'error' } } : {}),
      // An entry span with nothing under it would otherwise last zero microseconds.
      ...(serviceNode.hasCalls || internalSpanCount > 0 ? {} : { duration: randomLeafSpanDuration() }),
    });
    for (let index = 0; index < internalSpanCount; index++) {
      builder.addSpan({
        ...resource,
        name: `step-${index + 1}`,
        kind: 'internal',
        parentSpanID: serviceNode.entrySpanID,
        duration: randomLeafSpanDuration(),
      });
    }
  }
}

/** Returns the spec of a trace that holds one call tree and nothing else. */
export function generateCallTreeSpec(
  traceID: string,
  params: ICallTreeParams,
  traceStartTime?: number
): ITraceSpec {
  const builder = createTraceBuilder({ traceID, serviceName: ROOT_SERVICE_NAME }, traceStartTime);
  addCallTree(builder, params);
  return builder.build();
}
