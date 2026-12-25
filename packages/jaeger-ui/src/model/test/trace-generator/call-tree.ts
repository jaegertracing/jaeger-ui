// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import type { ITraceSpec } from '../trace-contract-spec';
import { type ISpanInput, type ITraceBuilder, createTraceBuilder } from './builder.ts';
import { createRandom } from './random.ts';

/** The service of the root visit of a call tree. The others are `service-01`, `service-02`, ... */
export const ROOT_SERVICE_NAME = 'frontend';

export const DEFAULT_SEED = 1;

// The range of the duration of a span that has no children, in microseconds.
const MIN_LEAF_SPAN_DURATION = 1000;
const MAX_LEAF_SPAN_DURATION = 50000;

/**
 * The parameters of a call tree. A call tree is a tree of calls between services in which
 * every call produces one visit (model/service-hops/visits.ts): an entry span of kind `server`
 * in the called service, with internal spans and the calls to other services under it. The
 * root visit counts as a call.
 *
 * The root visit is in the root service. Each callee is the next service in turn that is not
 * the service of the caller, and the turn returns to the root service after the last service.
 * A tree of one service is therefore its root visit alone.
 */
export interface ICallTreeParams {
  /** The number of services, the root service included. A tree with fewer visits than services uses fewer. */
  serviceCount: number;
  /**
   * The number of calls on the longest path from the root visit to a leaf visit. Every level
   * makes its enclosing span 1.1 times as long, so in a tree deeper than about 250 calls the
   * duration of the root span can leave the range of safe integers, and the conversion to OTLP
   * then rejects the spec.
   */
  callDepth: number;
  /** The number of callees of each visit. With fewer other services, a callee repeats. Defaults to 2. */
  calleesPerVisit?: number;
  /** How many times a visit calls each of its callees. Defaults to 1. */
  callsPerCallee?: number;
  /**
   * Defaults to 1. A service with more instances spreads its visits over them in turn, and
   * the spans of an instance carry the resource attribute `service.instance.id`.
   */
  instancesPerService?: number;
  /** The number of internal spans under each entry span. Defaults to 1. */
  internalSpansPerVisit?: number;
  /**
   * The number of visits whose entry span has the status `error`. The seed picks them from all
   * visits, the root visit included. Defaults to 0.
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
  calleesPerVisit: 0,
  callsPerCallee: 0,
  instancesPerService: 0,
  internalSpansPerVisit: 0,
  failedCallCount: 0,
  maxSpanCount: 0,
  seed: 0,
} satisfies Required<ICallTreeParams>) as (keyof ICallTreeParams)[];

/** One visit of the tree, from the time the tree is planned until its spans are added. */
interface IVisitPlan {
  /** 0 is `ROOT_SERVICE_NAME`. */
  serviceIndex: number;
  /** The number of calls between the root visit and this visit. */
  callDepth: number;
  hasCalls: boolean;
  /** The visit that makes the call. The root visit has none. */
  caller?: IVisitPlan;
  entrySpanID?: string;
}

/** Returns the visits of the tree one level after another, so that a caller precedes its callees. */
function planVisits(
  {
    serviceCount,
    callDepth,
    calleesPerVisit,
    callsPerCallee,
  }: Required<Pick<ICallTreeParams, 'serviceCount' | 'callDepth' | 'calleesPerVisit' | 'callsPerCallee'>>,
  maxVisitCount: number
): IVisitPlan[] {
  const visits: IVisitPlan[] = [{ serviceIndex: 0, callDepth: 0, hasCalls: false }];
  let nextServiceIndex = 1;
  for (let index = 0; serviceCount > 1 && index < visits.length && visits.length < maxVisitCount; index++) {
    const caller = visits[index];
    if (caller.callDepth === callDepth) break;
    for (let callee = 0; callee < calleesPerVisit && visits.length < maxVisitCount; callee++) {
      let serviceIndex = nextServiceIndex++ % serviceCount;
      // In the service hops model, a call inside one service is a visit only between two instances.
      if (serviceIndex === caller.serviceIndex) serviceIndex = nextServiceIndex++ % serviceCount;
      for (let call = 0; call < callsPerCallee && visits.length < maxVisitCount; call++) {
        visits.push({ serviceIndex, callDepth: caller.callDepth + 1, hasCalls: false, caller });
        caller.hasCalls = true;
      }
    }
  }
  return visits;
}

/** Returns `count` of the visits, picked by the random sequence. */
function sampleVisits(visits: IVisitPlan[], count: number, random: () => number): Set<IVisitPlan> {
  // A partial shuffle: after it, the first `count` entries are a random sample.
  const shuffledVisits = [...visits];
  for (let index = 0; index < count; index++) {
    const pickedIndex = index + Math.floor(random() * (shuffledVisits.length - index));
    [shuffledVisits[index], shuffledVisits[pickedIndex]] = [
      shuffledVisits[pickedIndex],
      shuffledVisits[index],
    ];
  }
  return new Set(shuffledVisits.slice(0, count));
}

/**
 * Adds a call tree to a builder. With `parentSpanID` the root visit of the tree is a child of
 * that span, which puts a generated subtree under spans that were added by hand. The root visit
 * is then a visit of the service hops model only when that span is in another service than
 * `ROOT_SERVICE_NAME`.
 */
export function addCallTree(builder: ITraceBuilder, params: ICallTreeParams, parentSpanID?: string): void {
  const {
    serviceCount,
    callDepth,
    calleesPerVisit = 2,
    callsPerCallee = 1,
    instancesPerService = 1,
    internalSpansPerVisit = 1,
    failedCallCount = 0,
    maxSpanCount = Infinity,
    seed = DEFAULT_SEED,
  } = params;
  const random = createRandom(seed);
  const randomLeafSpanDuration = () =>
    MIN_LEAF_SPAN_DURATION + Math.floor(random() * (MAX_LEAF_SPAN_DURATION - MIN_LEAF_SPAN_DURATION));

  // The visits are planned before any span is added, because the failed calls are picked from
  // the whole tree and a span gets its status when it is added.
  const visits = planVisits(
    { serviceCount, callDepth, calleesPerVisit, callsPerCallee },
    Math.ceil(maxSpanCount / (1 + internalSpansPerVisit))
  );
  if (failedCallCount > visits.length) {
    throw new Error(`failedCallCount is ${failedCallCount}, and the call tree has ${visits.length} calls`);
  }
  const failedVisits = sampleVisits(visits, failedCallCount, random);

  const visitCountsByService = Array.from({ length: serviceCount }, () => 0);
  let remainingSpanCount = maxSpanCount;
  for (const visit of visits) {
    const serviceName =
      visit.serviceIndex === 0 ? ROOT_SERVICE_NAME : `service-${String(visit.serviceIndex).padStart(2, '0')}`;
    const instance = visitCountsByService[visit.serviceIndex]++ % instancesPerService;
    const resource: Pick<ISpanInput, 'serviceName' | 'resourceAttributes'> = {
      serviceName,
      ...(instancesPerService > 1
        ? { resourceAttributes: [{ key: 'service.instance.id', value: `${serviceName}-${instance + 1}` }] }
        : {}),
    };
    const internalSpanCount = Math.min(internalSpansPerVisit, remainingSpanCount - 1);
    remainingSpanCount -= 1 + internalSpanCount;
    visit.entrySpanID = builder.addSpan({
      ...resource,
      name: `GET /${serviceName}`,
      kind: 'server',
      parentSpanID: visit.caller ? visit.caller.entrySpanID : parentSpanID,
      ...(failedVisits.has(visit) ? { status: { code: 'error' } } : {}),
      // An entry span with nothing under it would otherwise last zero microseconds.
      ...(visit.hasCalls || internalSpanCount > 0 ? {} : { duration: randomLeafSpanDuration() }),
    });
    for (let index = 0; index < internalSpanCount; index++) {
      builder.addSpan({
        ...resource,
        name: `step-${index + 1}`,
        kind: 'internal',
        parentSpanID: visit.entrySpanID,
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
