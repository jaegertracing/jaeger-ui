// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import type { ITraceSpec } from '../trace-contract-spec';
import { type ISpanInput, type ITraceBuilder, createTraceBuilder } from './builder.ts';
import { createRandom } from './random.ts';

/** The service of the root service call of a call tree. The others are `service-01`, `service-02`, ... */
export const ROOT_SERVICE_NAME = 'frontend';

export const DEFAULT_SEED = 1;

// The range of the duration of a span that has no children, in microseconds.
const MIN_LEAF_SPAN_DURATION = 1000;
const MAX_LEAF_SPAN_DURATION = 50000;

/**
 * The parameters of a call tree. A call tree is a tree of calls between services in which
 * every call produces one service call (model/service-hops/service-calls.ts): an entry span of
 * kind `server` in the called service, with internal spans and the calls to other services under
 * it. The root service call is counted in the total, although nothing in the tree calls it.
 *
 * The root service call is in the root service. Each callee is the next service in turn that is not
 * the service of the caller, and the turn returns to the root service after the last service.
 * A tree of one service is therefore its root service call alone.
 */
export interface ICallTreeParams {
  /**
   * The number of services, the root service included. A tree with fewer service calls than
   * services uses fewer.
   */
  serviceCount: number;
  /**
   * The number of calls on the longest path from the root service call to a leaf service call. Every level
   * makes its enclosing span 1.1 times as long, so in a tree deeper than about 250 calls the
   * duration of the root span can leave the range of safe integers, and the conversion to OTLP
   * then rejects the spec.
   */
  callDepth: number;
  /**
   * The number of callees of each service call. With fewer other services, a callee repeats.
   * Defaults to 2.
   */
  calleesPerServiceCall?: number;
  /** How many times a service call calls each of its callees. Defaults to 1. */
  callsPerCallee?: number;
  /**
   * Defaults to 1. A service with more instances spreads its service calls over them in turn, and
   * the spans of an instance carry the resource attribute `service.instance.id`.
   */
  instancesPerService?: number;
  /** The number of internal spans under each entry span. Defaults to 1. */
  internalSpansPerServiceCall?: number;
  /**
   * The number of service calls whose entry span has the status `error`. The seed picks them from all
   * service calls, the root service call included. Defaults to 0.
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
  calleesPerServiceCall: 0,
  callsPerCallee: 0,
  instancesPerService: 0,
  internalSpansPerServiceCall: 0,
  failedCallCount: 0,
  maxSpanCount: 0,
  seed: 0,
} satisfies Required<ICallTreeParams>) as (keyof ICallTreeParams)[];

/** One service call of the tree, from the time the tree is planned until its spans are added. */
interface IServiceCallPlan {
  /** 0 is `ROOT_SERVICE_NAME`. */
  serviceIndex: number;
  /** The number of calls between the root service call and this service call. */
  callDepth: number;
  hasCalls: boolean;
  /** The service call that makes the call. The root service call has none. */
  caller?: IServiceCallPlan;
  entrySpanID?: string;
}

/**
 * Returns the service calls of the tree one level after another, so that a caller precedes its callees.
 * Each callee is in a service other than its caller's. A service instance that calls itself starts a
 * service call only when a CLIENT or PRODUCER span is the parent of a SERVER or CONSUMER span (the
 * header of service-calls.ts), so the generator leaves such a call out.
 */
function planServiceCalls(
  {
    serviceCount,
    callDepth,
    calleesPerServiceCall,
    callsPerCallee,
  }: Required<
    Pick<ICallTreeParams, 'serviceCount' | 'callDepth' | 'calleesPerServiceCall' | 'callsPerCallee'>
  >,
  maxServiceCallCount: number
): IServiceCallPlan[] {
  const serviceCalls: IServiceCallPlan[] = [{ serviceIndex: 0, callDepth: 0, hasCalls: false }];
  let nextServiceIndex = 1;
  for (
    let index = 0;
    serviceCount > 1 && index < serviceCalls.length && serviceCalls.length < maxServiceCallCount;
    index++
  ) {
    const caller = serviceCalls[index];
    if (caller.callDepth === callDepth) break;
    for (
      let callee = 0;
      callee < calleesPerServiceCall && serviceCalls.length < maxServiceCallCount;
      callee++
    ) {
      let serviceIndex = nextServiceIndex++ % serviceCount;
      // The generator excludes calls within one service.
      if (serviceIndex === caller.serviceIndex) serviceIndex = nextServiceIndex++ % serviceCount;
      for (let call = 0; call < callsPerCallee && serviceCalls.length < maxServiceCallCount; call++) {
        serviceCalls.push({ serviceIndex, callDepth: caller.callDepth + 1, hasCalls: false, caller });
        caller.hasCalls = true;
      }
    }
  }
  return serviceCalls;
}

/** Returns `count` of the service calls, picked by the random sequence. */
function sampleServiceCalls(
  serviceCalls: IServiceCallPlan[],
  count: number,
  random: () => number
): Set<IServiceCallPlan> {
  // A partial shuffle: after it, the first `count` entries are a random sample.
  const shuffledServiceCalls = [...serviceCalls];
  for (let index = 0; index < count; index++) {
    const pickedIndex = index + Math.floor(random() * (shuffledServiceCalls.length - index));
    [shuffledServiceCalls[index], shuffledServiceCalls[pickedIndex]] = [
      shuffledServiceCalls[pickedIndex],
      shuffledServiceCalls[index],
    ];
  }
  return new Set(shuffledServiceCalls.slice(0, count));
}

/**
 * Adds a call tree to a builder. With `parentSpanID` the root service call of the tree is a child of
 * that span, which puts a generated subtree under spans that were added by hand. The root service call
 * is then a service call of the service hops model only when that span is in another service than
 * `ROOT_SERVICE_NAME`.
 */
export function addCallTree(builder: ITraceBuilder, params: ICallTreeParams, parentSpanID?: string): void {
  const {
    serviceCount,
    callDepth,
    calleesPerServiceCall = 2,
    callsPerCallee = 1,
    instancesPerService = 1,
    internalSpansPerServiceCall = 1,
    failedCallCount = 0,
    maxSpanCount = Infinity,
    seed = DEFAULT_SEED,
  } = params;
  const random = createRandom(seed);
  const randomLeafSpanDuration = () =>
    MIN_LEAF_SPAN_DURATION + Math.floor(random() * (MAX_LEAF_SPAN_DURATION - MIN_LEAF_SPAN_DURATION));

  // The service calls are planned before any span is added, because the failed calls are picked from
  // the whole tree and a span gets its status when it is added.
  const serviceCalls = planServiceCalls(
    { serviceCount, callDepth, calleesPerServiceCall, callsPerCallee },
    Math.ceil(maxSpanCount / (1 + internalSpansPerServiceCall))
  );
  if (failedCallCount > serviceCalls.length) {
    throw new Error(
      `failedCallCount is ${failedCallCount}, and the call tree has ${serviceCalls.length} calls`
    );
  }
  const failedServiceCalls = sampleServiceCalls(serviceCalls, failedCallCount, random);

  const serviceCallCountsByService = Array.from({ length: serviceCount }, () => 0);
  let remainingSpanCount = maxSpanCount;
  for (const serviceCall of serviceCalls) {
    const serviceName =
      serviceCall.serviceIndex === 0
        ? ROOT_SERVICE_NAME
        : `service-${String(serviceCall.serviceIndex).padStart(2, '0')}`;
    const instance = serviceCallCountsByService[serviceCall.serviceIndex]++ % instancesPerService;
    const resource: Pick<ISpanInput, 'serviceName' | 'resourceAttributes'> = {
      serviceName,
      ...(instancesPerService > 1
        ? { resourceAttributes: [{ key: 'service.instance.id', value: `${serviceName}-${instance + 1}` }] }
        : {}),
    };
    const internalSpanCount = Math.min(internalSpansPerServiceCall, remainingSpanCount - 1);
    remainingSpanCount -= 1 + internalSpanCount;
    serviceCall.entrySpanID = builder.addSpan({
      ...resource,
      name: `GET /${serviceName}`,
      kind: 'server',
      parentSpanID: serviceCall.caller ? serviceCall.caller.entrySpanID : parentSpanID,
      ...(failedServiceCalls.has(serviceCall) ? { status: { code: 'error' } } : {}),
      // An entry span with nothing under it would otherwise last zero microseconds.
      ...(serviceCall.hasCalls || internalSpanCount > 0 ? {} : { duration: randomLeafSpanDuration() }),
    });
    for (let index = 0; index < internalSpanCount; index++) {
      builder.addSpan({
        ...resource,
        name: `step-${index + 1}`,
        kind: 'internal',
        parentSpanID: serviceCall.entrySpanID,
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
