// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { SpanKind, StatusCode } from '../../types/otel';
import type { AttributeValue, IOtelSpan, IOtelTrace } from '../../types/otel';
import type { Nanoseconds } from '../../types/units';

// The span attributes that name the callee of a call. The first one with a non-empty value
// gives the name of a synthetic service call, and a renamed attribute has its newest name first
// (RFC 0023 of the jaeger repository, section 3.3).
const CALLEE_SERVICE_ATTRIBUTES = [
  'server.service.name',
  'service.peer.name',
  'peer.service.name',
  'peer.service',
  'messaging.destination.name',
  'db.namespace',
  'db.name',
  'db.system.name',
  'db.system',
  'server.address',
];

// A service call is the set of spans that one service instance produces while it handles one
// inbound call. RFC 0023 of the jaeger repository calls it a "node" and the call that leads to
// it a "hop"; the UI keeps "node" for what a graph draws. A service instance that calls itself
// starts a new service call only when a CLIENT or PRODUCER span is the parent of a SERVER or
// CONSUMER span.
export interface IServiceCall {
  // The span through which the call entered the service instance. A synthetic service call has none.
  entrySpan?: IOtelSpan;
  // Every span of the service call, the entry span included, by start time and then by span ID.
  spans: ReadonlyArray<IOtelSpan>;
  // The index of the parent service call in the array that splitIntoServiceCalls returns.
  parentIndex?: number;
  // The span of the parent service call that made the call. Absent when parentIndex is.
  callerSpan?: IOtelSpan;
  // Empty when the entry span names no service.
  service: string;
  // Empty when the resource of the entry span has no service.instance.id.
  instance: string;
  // The name of the entry span, or of the caller span for a synthetic service call.
  endpoint: string;
  // A synthetic service call stands for a callee that reported no spans.
  isSynthetic: boolean;
  // The duration of the entry span, or of the caller span for a synthetic service call.
  duration: Nanoseconds;
  // The duration minus the time during which the service call waits for its child service calls.
  selfTime: Nanoseconds;
  hasError: boolean;
}

type TServiceCallWithoutStatistics = Omit<IServiceCall, 'duration' | 'selfTime' | 'hasError'>;

// The start and the end of a span as it was received, in nanoseconds since the Unix epoch.
// The end is the start for a span that ends before it starts, so such a span has no duration.
interface IInterval {
  start: bigint;
  end: bigint;
}

type TCompareSpans = (a: IOtelSpan, b: IOtelSpan) => number;

// readIntervals reads the times of each span once, because a span of a legacy trace converts
// them on every access and a sort compares one span many times.
function readIntervals(spans: ReadonlyArray<IOtelSpan>): Map<IOtelSpan, IInterval> {
  const intervalOf = new Map<IOtelSpan, IInterval>();
  for (const span of spans) {
    const start = span.startTimeUnixNano;
    const end = span.endTimeUnixNano;
    intervalOf.set(span, { start, end: end > start ? end : start });
  }
  return intervalOf;
}

// spanComparator returns the function that orders two spans by start time and then by span ID.
function spanComparator(intervalOf: Map<IOtelSpan, IInterval>): TCompareSpans {
  return (a, b) => {
    const aStart = intervalOf.get(a)!.start;
    const bStart = intervalOf.get(b)!.start;
    if (aStart !== bStart) {
      return aStart < bStart ? -1 : 1;
    }
    return Number(a.spanID > b.spanID) - Number(a.spanID < b.spanID);
  };
}

// receivedNameOf returns an empty name for a span that was received without a name. The loader
// sets the `name` of such a span to 'no-name', and a span that was received with the name
// 'no-name' is a different endpoint.
function receivedNameOf(span: IOtelSpan): string {
  return span.isNameRepaired ? '' : span.name;
}

// makesCall reports whether the span is the caller side of a call.
function makesCall(span: IOtelSpan): boolean {
  return span.kind === SpanKind.CLIENT || span.kind === SpanKind.PRODUCER;
}

function hasErrorStatus(span: IOtelSpan): boolean {
  return span.status.code === StatusCode.ERROR;
}

// receivedServiceOf returns an empty service for a span whose resource is marked with
// `isServiceNameRepaired`. The loader sets the `serviceName` of such a resource to
// 'unknown-service', and a span that was received with the service name 'unknown-service' is in a
// different service.
function receivedServiceOf(span: IOtelSpan): string {
  const { serviceName, isServiceNameRepaired } = span.resource;
  return isServiceNameRepaired ? '' : serviceName;
}

// A value that is not a string is treated as absent, because the semantic conventions
// define the instance ID and the attributes that name a callee as strings.
function stringValueOf(value: AttributeValue | undefined): string {
  return typeof value === 'string' ? value : '';
}

function instanceIdOf(span: IOtelSpan): string {
  return stringValueOf(span.resource.attributes.getValue('service.instance.id'));
}

// A span without an instance ID shows nothing about its instance.
function inDifferentInstances(span: IOtelSpan, parent: IOtelSpan): boolean {
  if (receivedServiceOf(span) !== receivedServiceOf(parent)) {
    return true;
  }
  const instance = instanceIdOf(span);
  const parentInstance = instanceIdOf(parent);
  return instance !== '' && parentInstance !== '' && instance !== parentInstance;
}

// isEntrySpan reports whether the span received a call from its parent, or has no parent
// (RFC 0023, section 3.2).
function isEntrySpan(span: IOtelSpan): boolean {
  const parent = span.parentSpan;
  if (!parent) {
    return true;
  }
  const receivesCall = span.kind === SpanKind.SERVER || span.kind === SpanKind.CONSUMER;
  return inDifferentInstances(span, parent) || (receivesCall && makesCall(parent));
}

// timingSpanOf returns the span that gives a service call its interval and its place among its
// siblings: the entry span, or the caller span of a synthetic service call.
function timingSpanOf(serviceCall: TServiceCallWithoutStatistics): IOtelSpan {
  return serviceCall.entrySpan ?? serviceCall.callerSpan!;
}

// syntheticServiceCallCallers maps the caller span of each synthetic service call to the client spans below
// the caller span in the same service call, because the attributes of those client spans can also name
// the callee (RFC 0023, section 3.3). A client span is a CLIENT or PRODUCER span.
function syntheticServiceCallCallers(trace: IOtelTrace): Map<IOtelSpan, IOtelSpan[]> {
  const { spans } = trace;
  // trace.spans lists a span before the spans below it, so the backward loop marks each
  // span that has an entry span below it.
  const spansAboveEntrySpan = new Set<IOtelSpan>();
  for (let i = spans.length - 1; i >= 0; i--) {
    const span = spans[i];
    if (span.parentSpan && (isEntrySpan(span) || spansAboveEntrySpan.has(span))) {
      spansAboveEntrySpan.add(span.parentSpan);
    }
  }

  // outermostClientSpanOf maps a span to the outermost client span that is the span itself or is
  // above the span in the same service call.
  const outermostClientSpanOf = new Map<IOtelSpan, IOtelSpan>();
  const clientSpansBelowOf = new Map<IOtelSpan, IOtelSpan[]>();
  for (const span of spans) {
    const outermostClientSpan = isEntrySpan(span) ? undefined : outermostClientSpanOf.get(span.parentSpan!);
    if (outermostClientSpan) {
      outermostClientSpanOf.set(span, outermostClientSpan);
      if (makesCall(span)) {
        clientSpansBelowOf.get(outermostClientSpan)?.push(span);
      }
    } else if (makesCall(span)) {
      outermostClientSpanOf.set(span, span);
      if (!spansAboveEntrySpan.has(span)) {
        clientSpansBelowOf.set(span, []);
      }
    }
  }
  return clientSpansBelowOf;
}

function fnv1a32(text: string): number {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) {
    hash = Math.imul(hash ^ byte, 0x01000193);
  }
  return hash >>> 0;
}

// calleeService returns the service name of the synthetic service call of a caller span. The
// attributes are tried on the caller span first and then on each of clientSpansBelow, and
// an attribute with an empty value names nothing.
function calleeService(
  callerSpan: IOtelSpan,
  callerSpanName: string,
  clientSpansBelow: IOtelSpan[],
  compareSpans: TCompareSpans
): string {
  // The spans below are tried the nearest first, and then the earliest first.
  clientSpansBelow.sort((a, b) => a.depth - b.depth || compareSpans(a, b));
  for (const span of [callerSpan, ...clientSpansBelow]) {
    for (const key of CALLEE_SERVICE_ATTRIBUTES) {
      const service = stringValueOf(span.attributes.getValue(key));
      if (service !== '') {
        return service;
      }
    }
  }
  // The name is computed from the caller, so that one call has one name in every trace.
  const hash = fnv1a32(`${receivedServiceOf(callerSpan)}\0${callerSpanName}`);
  return `synthetic-${hash.toString(16).padStart(8, '0')}`;
}

// inDepthFirstOrder returns the service calls with each service call before its child service
// calls, and with the child service calls of one service call, and the service calls without a
// parent, ordered by compareSpans on their timing spans.
function inDepthFirstOrder(
  serviceCalls: ReadonlyArray<TServiceCallWithoutStatistics>,
  compareSpans: TCompareSpans
): TServiceCallWithoutStatistics[] {
  const childIndexesOf: number[][] = serviceCalls.map(() => []);
  const rootIndexes: number[] = [];
  serviceCalls.forEach((serviceCall, index) => {
    const siblingIndexes =
      serviceCall.parentIndex === undefined ? rootIndexes : childIndexesOf[serviceCall.parentIndex];
    siblingIndexes.push(index);
  });
  // The last index of pendingIndexes is the next service call, so siblings are pushed last first.
  const compareLastFirst = (a: number, b: number) =>
    compareSpans(timingSpanOf(serviceCalls[b]), timingSpanOf(serviceCalls[a]));

  const orderedServiceCalls: TServiceCallWithoutStatistics[] = [];
  const orderedIndexOf: number[] = [];
  const pendingIndexes = rootIndexes.sort(compareLastFirst);
  while (pendingIndexes.length > 0) {
    const index = pendingIndexes.pop()!;
    const serviceCall = serviceCalls[index];
    orderedIndexOf[index] = orderedServiceCalls.length;
    orderedServiceCalls.push(
      serviceCall.parentIndex === undefined
        ? serviceCall
        : { ...serviceCall, parentIndex: orderedIndexOf[serviceCall.parentIndex] }
    );
    for (const childIndex of childIndexesOf[index].sort(compareLastFirst)) {
      pendingIndexes.push(childIndex);
    }
  }
  return orderedServiceCalls;
}

// unionDuration returns the time that the intervals cover, with the time that several of
// them cover counted once. It sorts the intervals.
function unionDuration(intervals: IInterval[]): bigint {
  intervals.sort((a, b) => (a.start < b.start ? -1 : Number(a.start > b.start)));
  let coveredDuration = 0n;
  let coveredUntil = 0n;
  for (const { start, end } of intervals) {
    if (end > coveredUntil) {
      coveredDuration += end - (start > coveredUntil ? start : coveredUntil);
      coveredUntil = end;
    }
  }
  return coveredDuration;
}

// withStatistics adds the duration, the self time and the error flag of each service call (RFC
// 0023, section 4.2).
function withStatistics(
  serviceCalls: ReadonlyArray<TServiceCallWithoutStatistics>,
  intervalOf: Map<IOtelSpan, IInterval>
): IServiceCall[] {
  const intervalOfServiceCalls = serviceCalls.map(serviceCall => intervalOf.get(timingSpanOf(serviceCall))!);
  // The parts of the interval of each service call during which it waits for a child service call.
  const waitingIntervalsOf: IInterval[][] = serviceCalls.map(() => []);
  serviceCalls.forEach((serviceCall, index) => {
    // The caller does not wait for a service call that a message started.
    if (serviceCall.parentIndex === undefined || timingSpanOf(serviceCall).kind === SpanKind.CONSUMER) {
      return;
    }
    const interval = intervalOfServiceCalls[index];
    const parentInterval = intervalOfServiceCalls[serviceCall.parentIndex];
    const start = interval.start > parentInterval.start ? interval.start : parentInterval.start;
    const end = interval.end < parentInterval.end ? interval.end : parentInterval.end;
    if (start < end) {
      waitingIntervalsOf[serviceCall.parentIndex].push({ start, end });
    }
  });

  return serviceCalls.map((serviceCall, index) => {
    const timingSpan = timingSpanOf(serviceCall);
    const { callerSpan } = serviceCall;
    const { start, end } = intervalOfServiceCalls[index];
    const duration = end - start;
    return {
      ...serviceCall,
      duration: Number(duration) as Nanoseconds,
      selfTime: Number(duration - unionDuration(waitingIntervalsOf[index])) as Nanoseconds,
      // A CLIENT or PRODUCER caller span records how the call ended for the caller.
      hasError:
        hasErrorStatus(timingSpan) ||
        (callerSpan !== undefined && makesCall(callerSpan) && hasErrorStatus(callerSpan)),
    };
  });
}

// splitIntoServiceCalls is the nodes derivation of RFC 0023: the service calls of a trace, a service call
// before its child service calls, and siblings by start time and then by span ID.
export function splitIntoServiceCalls(trace: IOtelTrace): IServiceCall[] {
  const serviceCalls: TServiceCallWithoutStatistics[] = [];
  const spansOfServiceCalls: IOtelSpan[][] = [];
  const serviceCallIndexOf = new Map<IOtelSpan, number>();
  const intervalOf = readIntervals(trace.spans);
  const compareSpans = spanComparator(intervalOf);
  // trace.spans lists a span after its parent, so the service call of the parent is known.
  for (const span of trace.spans) {
    const parentServiceCallIndex = span.parentSpan && serviceCallIndexOf.get(span.parentSpan);
    if (!isEntrySpan(span)) {
      serviceCallIndexOf.set(span, parentServiceCallIndex!);
      spansOfServiceCalls[parentServiceCallIndex!].push(span);
      continue;
    }
    serviceCallIndexOf.set(span, serviceCalls.length);
    const spans = [span];
    spansOfServiceCalls.push(spans);
    serviceCalls.push({
      entrySpan: span,
      spans,
      parentIndex: parentServiceCallIndex,
      callerSpan: span.parentSpan,
      service: receivedServiceOf(span),
      instance: instanceIdOf(span),
      endpoint: receivedNameOf(span),
      isSynthetic: false,
    });
  }
  for (const spans of spansOfServiceCalls) {
    spans.sort(compareSpans);
  }

  for (const [callerSpan, clientSpansBelow] of syntheticServiceCallCallers(trace)) {
    const callerSpanName = receivedNameOf(callerSpan);
    serviceCalls.push({
      spans: [],
      parentIndex: serviceCallIndexOf.get(callerSpan),
      callerSpan,
      service: calleeService(callerSpan, callerSpanName, clientSpansBelow, compareSpans),
      instance: '',
      endpoint: callerSpanName,
      isSynthetic: true,
    });
  }
  return withStatistics(inDepthFirstOrder(serviceCalls, compareSpans), intervalOf);
}
