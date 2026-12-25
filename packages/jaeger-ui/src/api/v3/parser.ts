// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

/**
 * Converts validated OTLP trace data into the enriched IOtelTrace consumed by
 * the UI. Validation belongs to JaegerClient.fetchTrace; this module only
 * enriches data that has already crossed that boundary.
 */

import { makeAttributes } from '../../model/attributes';
import { deduplicateAttributes, orderAttributes } from '../../model/trace-attributes';
import { getTraceEmoji } from '../../model/trace-display-helpers';
import getConfig from '../../utils/config/get-config';
import { formatDuration } from '../../utils/date';
import {
  AttributeValue,
  IAttributes,
  IEvent,
  IOtelSpan,
  IOtelTrace,
  IResource,
  IScope,
  IStatus,
  SpanKind,
  StatusCode,
  UNKNOWN_SCOPE_NAME,
} from '../../types/otel';
import { Microseconds } from '../../types/units';
import { classifySpan } from '../../utils/genai/detect';
import type { AnyValueWire, KeyValueWire, SpanWire, TracesDataWire } from './schemas';

type MutableOtelSpan = Omit<IOtelSpan, 'childSpans' | 'parentSpan' | 'warnings'> & {
  parentSpan?: MutableOtelSpan;
  childSpans: MutableOtelSpan[];
  warnings: string[];
};

type ConvertedSpanData = {
  spans: MutableOtelSpan[];
  spansWithoutStartTime: Map<MutableOtelSpan, Microseconds>;
  eventsWithoutTimestamp: Map<MutableOtelSpan, IEvent[]>;
  earliestStartTime: Microseconds | undefined;
};

const NANOS_PER_MICROSECOND = 1000n;
const MAX_SAFE_INTEGER = BigInt(Number.MAX_SAFE_INTEGER);

function toSafeMicroseconds(microseconds: bigint, field: string): Microseconds {
  if (microseconds > MAX_SAFE_INTEGER || microseconds < -MAX_SAFE_INTEGER) {
    throw new RangeError(`OTLP ${field} exceeds the safe integer range in microseconds`);
  }
  return Number(microseconds) as Microseconds;
}

function nanoToMicros(nanoseconds: string | undefined): Microseconds {
  if (!nanoseconds) return 0 as Microseconds;
  // The UI model stores whole microseconds as numbers. Reject values outside
  // the safe integer range after discarding submicrosecond precision.
  return toSafeMicroseconds(BigInt(nanoseconds) / NANOS_PER_MICROSECOND, 'timestamp');
}

function durationMicros(
  startNanoseconds: string | undefined,
  endNanoseconds: string | undefined
): Microseconds {
  if (!startNanoseconds || !endNanoseconds) return 0 as Microseconds;
  const duration = BigInt(endNanoseconds) - BigInt(startNanoseconds);
  // Keep the canonical UI invariant endTime = startTime + duration. Truncating
  // duration can place endTime 1 µs before independently truncating the wire end.
  return toSafeMicroseconds((duration > 0n ? duration : 0n) / NANOS_PER_MICROSECOND, 'duration');
}

function toSpanKind(kind: number | undefined): SpanKind {
  switch (kind) {
    case 2:
      return SpanKind.SERVER;
    case 3:
      return SpanKind.CLIENT;
    case 4:
      return SpanKind.PRODUCER;
    case 5:
      return SpanKind.CONSUMER;
    case 1:
      return SpanKind.INTERNAL;
    default:
      return SpanKind.UNSPECIFIED;
  }
}

function toStatus(status: SpanWire['status']): IStatus {
  switch (status?.code) {
    case 2:
      return { code: StatusCode.ERROR, message: status.message };
    case 1:
      return { code: StatusCode.OK, message: status.message };
    default:
      return { code: StatusCode.UNSET, message: status?.message };
  }
}

// An SDK that exceeds its limits on the attributes, events or links of a span drops the excess
// and reports only the count. Each non-zero count of the span becomes a warning, because a
// span that lost data would otherwise look complete in the span detail panel.
function droppedCountWarnings(span: SpanWire): string[] {
  const counts: [string, number | undefined][] = [
    ['attributes', span.droppedAttributesCount],
    ['events', span.droppedEventsCount],
    ['links', span.droppedLinksCount],
  ];
  return counts.filter(([, count]) => count).map(([itemKind, count]) => `Dropped ${itemKind}: ${count}`);
}

function timingWarnings(
  startNanoseconds: string | undefined,
  endNanoseconds: string | undefined,
  hasUsableStartTime: boolean,
  hasUsableEndTime: boolean
): string[] {
  if (!hasUsableEndTime) {
    return ['Missing end time; duration shown as 0'];
  }
  if (hasUsableStartTime && startNanoseconds && endNanoseconds) {
    const startNs = BigInt(startNanoseconds);
    const endNs = BigInt(endNanoseconds);
    if (endNs < startNs) {
      const diffNs = startNs - endNs;
      const diffText =
        diffNs < NANOS_PER_MICROSECOND
          ? `${diffNs}ns`
          : formatDuration(toSafeMicroseconds(diffNs / NANOS_PER_MICROSECOND, 'duration'));
      return [`End time is ${diffText} before start time; duration shown as 0`];
    }
  }
  return [];
}

function decodeBase64Bytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function toAttributeValue(value: AnyValueWire): AttributeValue {
  if (value.stringValue !== undefined) return value.stringValue;
  if (value.boolValue !== undefined) return value.boolValue;
  if (value.intValue !== undefined) {
    const integer = BigInt(value.intValue);
    return integer > MAX_SAFE_INTEGER || integer < -MAX_SAFE_INTEGER ? value.intValue : Number(integer);
  }
  if (value.doubleValue !== undefined) return value.doubleValue;
  if (value.bytesValue !== undefined) return decodeBase64Bytes(value.bytesValue);
  if (value.arrayValue !== undefined) return (value.arrayValue.values ?? []).map(toAttributeValue);
  if (value.kvlistValue !== undefined) {
    const result = Object.create(null) as Record<string, AttributeValue>;
    for (const entry of value.kvlistValue.values ?? []) result[entry.key] = toAttributeValue(entry.value);
    return result;
  }

  // refinedAnyValue rejects every other shape at the API boundary.
  throw new Error(`Unsupported OTLP attribute value: ${JSON.stringify(value)}`);
}

function toAttributes(attributes: ReadonlyArray<KeyValueWire> | undefined): IAttributes {
  return makeAttributes(
    (attributes ?? []).map(attribute => ({ key: attribute.key, value: toAttributeValue(attribute.value) }))
  );
}

function toResource(attributes: IAttributes): IResource {
  const serviceName = attributes.getValue('service.name');
  return typeof serviceName === 'string'
    ? { attributes, serviceName, isServiceNameRepaired: false }
    : { attributes, serviceName: 'unknown-service', isServiceNameRepaired: true };
}

/**
 * Removes one parent edge from every parent cycle. Each span has at most one
 * parent, so following the candidate edges detects every cycle in linear time.
 */
function breakParentCycles(spans: MutableOtelSpan[], rootSpans: MutableOtelSpan[]): void {
  const state = new Map<MutableOtelSpan, 0 | 1 | 2>();

  for (const start of spans) {
    if (state.get(start) !== undefined) continue;

    const path: MutableOtelSpan[] = [];
    let current: MutableOtelSpan | undefined = start;
    while (current && state.get(current) === undefined) {
      state.set(current, 1);
      path.push(current);
      current = current.parentSpan;
    }

    if (current && state.get(current) === 1) {
      // Prefer a clock-bearing root so missing starts inherit a real timestamp.
      if (current.startTime <= 0) {
        current = path.slice(path.indexOf(current)).find(span => span.startTime > 0) ?? current;
      }
      const formerParent = current.parentSpan!;
      const childIndex = formerParent.childSpans.indexOf(current);
      if (childIndex >= 0) formerParent.childSpans.splice(childIndex, 1);
      current.parentSpan = undefined;
      current.parentSpanID = undefined;
      current.warnings = [
        ...(current.warnings ?? []),
        `Cyclic parent reference to ${formerParent.spanID} removed`,
      ];
      rootSpans.push(current);
    }

    for (const span of path) state.set(span, 2);
  }
}

/**
 * Converts validated OTLP wire spans into the UI span model. Graph-derived
 * fields are initialized here and populated later by enrichTrace.
 */
function convertSpans(data: TracesDataWire): ConvertedSpanData {
  const spans: MutableOtelSpan[] = [];
  const spansWithoutStartTime = new Map<MutableOtelSpan, Microseconds>();
  const eventsWithoutTimestamp = new Map<MutableOtelSpan, IEvent[]>();
  const spanIdCounts = new Map<string, number>();
  const { topTagPrefixes } = getConfig();
  let traceID: string | undefined;
  let earliestStartTime: Microseconds | undefined;

  for (const resourceSpans of data.resourceSpans ?? []) {
    const resource = toResource(toAttributes(resourceSpans.resource?.attributes));

    for (const scopeSpans of resourceSpans.scopeSpans ?? []) {
      const scope: IScope = {
        name: scopeSpans.scope?.name || UNKNOWN_SCOPE_NAME,
        version: scopeSpans.scope?.version,
        attributes: scopeSpans.scope?.attributes ? toAttributes(scopeSpans.scope.attributes) : undefined,
      };

      for (const span of scopeSpans.spans ?? []) {
        const spanTraceID = span.traceId.toLowerCase();
        if (traceID !== undefined && spanTraceID !== traceID) {
          throw new Error(`Expected one trace ID, received ${traceID} and ${spanTraceID}`);
        }
        traceID ??= spanTraceID;
        const startTime = nanoToMicros(span.startTimeUnixNano);
        const hasUsableStartTime = startTime > 0;
        const wireEndTime = nanoToMicros(span.endTimeUnixNano);
        const hasUsableEndTime = wireEndTime > 0;
        if (hasUsableStartTime && (earliestStartTime === undefined || startTime < earliestStartTime)) {
          earliestStartTime = startTime;
        }
        const duration = durationMicros(span.startTimeUnixNano ?? '0', span.endTimeUnixNano);
        const endTime = toSafeMicroseconds(BigInt(startTime) + BigInt(duration), 'end timestamp');
        const eventTimesToRepair: IEvent[] = [];
        const events = (span.events ?? []).map(event => {
          const timestamp = nanoToMicros(event.timeUnixNano);
          const hasUsableTimestamp = timestamp > 0;
          const convertedEvent: IEvent = {
            timestamp: hasUsableTimestamp ? timestamp : startTime,
            name: event.name || 'log',
            attributes: toAttributes(event.attributes),
          };
          if (!hasUsableStartTime && !hasUsableTimestamp) eventTimesToRepair.push(convertedEvent);
          return convertedEvent;
        });
        if (hasUsableStartTime) events.sort((left, right) => left.timestamp - right.timestamp);
        const decodedAttributes = (span.attributes ?? []).map(attribute => ({
          key: attribute.key,
          value: toAttributeValue(attribute.value),
        }));
        // Like the backend's v1 conversion, move the reserved warnings attribute
        // into span.warnings so the UI doesn't show the messages twice.
        const backendWarnings = decodedAttributes.find(({ key }) => key === '@jaeger@warnings')?.value;
        const attributesInfo = deduplicateAttributes(
          decodedAttributes.filter(({ key }) => key !== '@jaeger@warnings')
        );
        const attributes = makeAttributes(orderAttributes(attributesInfo.attributes, topTagPrefixes));
        const wireSpanID = span.spanId.toLowerCase();
        const duplicateCount = spanIdCounts.get(wireSpanID) ?? 0;
        spanIdCounts.set(wireSpanID, duplicateCount + 1);

        // Keep the first wire ID unchanged so parent and link references resolve
        // to it, and give later duplicates stable internal IDs for UI lookups.
        const spanID = duplicateCount === 0 ? wireSpanID : `${wireSpanID}_${duplicateCount}`;
        const convertedSpan: MutableOtelSpan = {
          traceID: spanTraceID,
          spanID,
          parentSpanID: span.parentSpanId?.toLowerCase() || undefined,
          name: span.name || 'no-name',
          isNameRepaired: !span.name,
          kind: toSpanKind(span.kind),
          traceState: span.traceState || undefined,
          flags: span.flags || undefined,
          startTime,
          endTime,
          duration,
          startTimeUnixNano: BigInt(span.startTimeUnixNano || 0),
          endTimeUnixNano: BigInt(span.endTimeUnixNano || 0),
          attributes,
          events,
          links: (span.links ?? []).map(link => ({
            traceID: link.traceId.toLowerCase(),
            spanID: link.spanId.toLowerCase(),
            attributes: toAttributes(link.attributes),
          })),
          status: toStatus(span.status),
          resource,
          instrumentationScope: scope,
          genAIKind: classifySpan({ attributes }),
          // Initialized here and populated during graph enrichment.
          parentSpan: undefined,
          depth: 0,
          hasChildren: false,
          childSpans: [],
          relativeStartTime: 0 as Microseconds,
          inboundLinks: [],
          warnings: [
            // Storage without slice-typed attributes can return a single string,
            // which the backend's GetWarnings also reads as one warning.
            ...(Array.isArray(backendWarnings)
              ? backendWarnings.filter((warning): warning is string => typeof warning === 'string')
              : typeof backendWarnings === 'string'
                ? [backendWarnings]
                : []),
            ...attributesInfo.warnings,
            ...droppedCountWarnings(span),
            ...timingWarnings(
              span.startTimeUnixNano,
              span.endTimeUnixNano,
              hasUsableStartTime,
              hasUsableEndTime
            ),
          ],
        };
        spans.push(convertedSpan);
        if (!hasUsableStartTime) {
          spansWithoutStartTime.set(convertedSpan, wireEndTime);
        }
        if (eventTimesToRepair.length > 0) eventsWithoutTimestamp.set(convertedSpan, eventTimesToRepair);
      }
    }
  }

  return { spans, spansWithoutStartTime, eventsWithoutTimestamp, earliestStartTime };
}

/**
 * Returns the earliest explicitly reported start below a root. Descendants
 * with missing starts still carry zero here, so they are ignored.
 */
function earliestDescendantStartTime(span: MutableOtelSpan): Microseconds | undefined {
  let earliest: Microseconds | undefined;
  const stack = [...span.childSpans];
  while (stack.length > 0) {
    const descendant = stack.pop()!;
    if (descendant.startTime > 0 && (earliest === undefined || descendant.startTime < earliest)) {
      earliest = descendant.startTime;
    }
    for (const child of descendant.childSpans) stack.push(child);
  }
  return earliest;
}

function repairMissingStartTime(
  span: MutableOtelSpan,
  parent: MutableOtelSpan | undefined,
  spanData: ConvertedSpanData
): void {
  if (!spanData.spansWithoutStartTime.has(span)) return;

  // A root has no parent to inherit from. A descendant starts no earlier than
  // its root, so the earliest descendant start is an upper bound on the root's
  // actual start. If no descendant reports a usable start, use the earliest
  // start in the trace, and the epoch only when the trace has none.
  const descendantStart = parent === undefined ? earliestDescendantStartTime(span) : undefined;
  let startTime: Microseconds;
  let startSource: string;
  if (parent !== undefined) {
    startTime = parent.startTime;
    startSource = 'the parent span';
  } else if (descendantStart !== undefined) {
    startTime = descendantStart;
    startSource = 'the earliest child span';
  } else if (spanData.earliestStartTime !== undefined) {
    startTime = spanData.earliestStartTime;
    startSource = 'the trace start';
  } else {
    startTime = 0 as Microseconds;
    startSource = 'the Unix epoch';
  }
  const wireEndTime = spanData.spansWithoutStartTime.get(span)!;
  // OTLP ends are absolute. An end before the inherited or derived start cannot
  // provide a usable duration, so clamp it instead of retaining an epoch-based interval.
  const duration = Math.max(0, wireEndTime - startTime);
  span.startTime = startTime;
  span.duration = duration as Microseconds;
  span.endTime = toSafeMicroseconds(BigInt(startTime) + BigInt(duration), 'repaired end timestamp');
  span.warnings.push(`Missing start time; start taken from ${startSource}`);
  if (wireEndTime > 0 && wireEndTime < startTime) {
    span.warnings.push(
      `End time is ${formatDuration((startTime - wireEndTime) as Microseconds)} before start time; duration shown as 0`
    );
  }

  for (const event of spanData.eventsWithoutTimestamp.get(span) ?? []) event.timestamp = startTime;
  span.events.sort((left, right) => left.timestamp - right.timestamp);
}

function enrichTrace(spanData: ConvertedSpanData): IOtelTrace {
  const { spans: convertedSpans } = spanData;
  const traceID = convertedSpans[0].traceID;
  const spanMap = new Map(convertedSpans.map(span => [span.spanID, span]));
  const rootSpans: MutableOtelSpan[] = [];
  const serviceCounts = Object.create(null) as Record<string, number>;

  let orphanSpanCount = 0;
  let isGenAITrace = false;

  for (const span of convertedSpans) {
    const parent = span.parentSpanID ? spanMap.get(span.parentSpanID) : undefined;
    if (!parent && span.parentSpanID) orphanSpanCount++;
    if (parent) {
      span.parentSpan = parent;
      parent.childSpans.push(span);
    } else {
      rootSpans.push(span);
    }
    for (const link of span.links) {
      const target = spanMap.get(link.spanID);
      if (!target || target.traceID !== link.traceID) continue;
      link.span = target;
      target.inboundLinks.push({
        traceID: span.traceID,
        spanID: span.spanID,
        attributes: link.attributes,
        span,
      });
    }
  }

  breakParentCycles(convertedSpans, rootSpans);
  // Repair roots only after every parent edge is final, including edges removed
  // by cycle breaking, so each root can see its complete descendant tree.
  for (const root of rootSpans) repairMissingStartTime(root, undefined, spanData);
  rootSpans.sort((left, right) => left.startTime - right.startTime);
  const headerSpan = rootSpans[0];
  let traceStartTime = Number.POSITIVE_INFINITY;
  let traceEndTime = Number.NEGATIVE_INFINITY;
  const spans: MutableOtelSpan[] = [];
  const stack: Array<{ span: MutableOtelSpan; depth: number }> = [];
  for (let index = rootSpans.length - 1; index >= 0; index--) {
    stack.push({ span: rootSpans[index], depth: 0 });
  }

  while (stack.length > 0) {
    const { span, depth } = stack.pop()!;
    serviceCounts[span.resource.serviceName] = (serviceCounts[span.resource.serviceName] ?? 0) + 1;
    isGenAITrace ||= span.genAIKind !== undefined;
    span.depth = depth;
    traceStartTime = Math.min(traceStartTime, span.startTime);
    traceEndTime = Math.max(traceEndTime, span.endTime);
    for (const child of span.childSpans) repairMissingStartTime(child, span, spanData);
    span.childSpans.sort((left, right) => left.startTime - right.startTime);
    span.hasChildren = span.childSpans.length > 0;
    spans.push(span);

    for (let index = span.childSpans.length - 1; index >= 0; index--) {
      stack.push({ span: span.childSpans[index], depth: depth + 1 });
    }
  }

  for (const span of spans) span.relativeStartTime = (span.startTime - traceStartTime) as Microseconds;

  const traceName = `${headerSpan.resource.serviceName}: ${headerSpan.name}`;
  const tracePageTitle = `${headerSpan.name} (${headerSpan.resource.serviceName})`;
  const services = Object.keys(serviceCounts).map(name => ({ name, numberOfSpans: serviceCounts[name] }));

  return {
    traceID,
    spans,
    duration: Math.max(0, traceEndTime - traceStartTime) as Microseconds,
    startTime: traceStartTime as Microseconds,
    endTime: traceEndTime as Microseconds,
    traceName,
    tracePageTitle,
    traceEmoji: getTraceEmoji(spans),
    services,
    spanMap,
    rootSpans,
    orphanSpanCount,
    isGenAITrace,
    hasErrors(): boolean {
      return spans.some(span => span.status.code === StatusCode.ERROR);
    },
  };
}

/**
 * Transforms validated OTLP `TracesData` into an enriched trace. Returns null when
 * the payload contains no spans.
 */
export function transformOtelTrace(data: TracesDataWire): IOtelTrace | null {
  const spanData = convertSpans(data);
  return spanData.spans.length > 0 ? enrichTrace(spanData) : null;
}
