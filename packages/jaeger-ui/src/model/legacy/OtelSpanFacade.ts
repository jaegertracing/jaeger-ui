// Copyright (c) 2025 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { Span } from './types';
import {
  IOtelSpan,
  IAttribute,
  IAttributes,
  AttributeValue,
  IEvent,
  ILink,
  IStatus,
  StatusCode,
  SpanKind,
  GenAISpanKind,
  IResource,
  IScope,
  UNKNOWN_SCOPE_NAME,
} from '../../types/otel';
import { classifySpan } from '../../utils/genai/detect';
import { makeAttributes } from '../attributes';
import { getParentSpanID, getNonParentReferences } from './span';

// A "field tag" is a tag of a legacy span from which the facade computes a field of the span.
// The facade collects the field tags in one pass, because a lookup per field walks the tags
// of every span of a trace once for each field.
const FIELD_TAG_KEYS: ReadonlySet<string> = new Set([
  'span.kind',
  'error',
  'otel.status_code',
  'otel.status_description',
  'otel.scope.name',
  'otel.scope.version',
  'otel.library.name',
  'otel.library.version',
  'w3c.tracestate',
]);

const isScopeName = (span: IOtelSpan, value: unknown) =>
  value !== UNKNOWN_SCOPE_NAME && value === span.instrumentationScope.name;
// The Scope section shows no version row for an empty version.
const isScopeVersion = (span: IOtelSpan, value: unknown) =>
  !!span.instrumentationScope.version && value === span.instrumentationScope.version;

// Each entry maps a tag that carries an OTLP span or scope field of a legacy span to a function
// that reports whether the facade's field equals the tag's value and the UI shows that field.
// The facade leaves the tag out of the attributes only in that case, because a value that no
// field shows would otherwise appear nowhere.
const FIELD_HOLDS_TAG_VALUE: ReadonlyMap<string, (span: IOtelSpan, value: unknown) => boolean> = new Map([
  [
    'span.kind',
    (span: IOtelSpan, value: unknown) =>
      span.kind !== SpanKind.UNSPECIFIED && String(value).toUpperCase() === span.kind,
  ],
  [
    'otel.status_code',
    (span: IOtelSpan, value: unknown) =>
      span.status.code !== StatusCode.UNSET &&
      typeof value === 'string' &&
      value.toUpperCase() === span.status.code,
  ],
  [
    'otel.status_description',
    (span: IOtelSpan, value: unknown) => value !== '' && value === span.status.message,
  ],
  ['otel.scope.name', isScopeName],
  ['otel.scope.version', isScopeVersion],
  ['otel.library.name', isScopeName],
  ['otel.library.version', isScopeVersion],
  ['w3c.tracestate', (span: IOtelSpan, value: unknown) => value === span.traceState],
]);

// An uploaded legacy trace is not validated, and BigInt() throws on a number that is not an
// integer, so a fractional value is truncated and a missing or non-finite one counts as zero.
function microsToNanos(microseconds: number): bigint {
  return Number.isFinite(microseconds) ? BigInt(Math.trunc(microseconds)) * 1000n : 0n;
}

export default class OtelSpanFacade implements IOtelSpan {
  private legacySpan: Span;
  private _kind: SpanKind;
  private _parentSpanID: string | undefined;
  private _attributes: IAttributes;
  private _genAIKind: GenAISpanKind | undefined;
  private _events: IEvent[];
  private _links: ILink[];
  private _status: IStatus;
  private _instrumentationScope: IScope;
  private _traceState: string | undefined;
  private _resource: IResource;
  private _inboundLinks: ILink[];
  private _childSpans: ReadonlyArray<IOtelSpan> = [];
  private _parentSpan?: IOtelSpan;

  readonly originalSpanID?: string;

  constructor(legacySpan: Span, originalSpanID?: string) {
    this.legacySpan = legacySpan;
    this.originalSpanID = originalSpanID;

    const tags = this.legacySpan.tags ?? [];
    const logs = this.legacySpan.logs ?? [];
    const subsidiarilyReferencedBy = this.legacySpan.subsidiarilyReferencedBy ?? [];

    // Pre-compute expensive fields
    const fieldTags = OtelSpanFacade.collectFieldTags(tags);
    this._kind = SpanKind.UNSPECIFIED;
    if (fieldTags.has('span.kind')) {
      const val = String(fieldTags.get('span.kind')).toUpperCase();
      if (val in SpanKind) {
        this._kind = SpanKind[val as keyof typeof SpanKind];
      }
    }
    this._status = OtelSpanFacade.toOtelStatus(fieldTags);
    this._instrumentationScope = OtelSpanFacade.toOtelScope(fieldTags);
    const traceState = fieldTags.get('w3c.tracestate');
    this._traceState = typeof traceState === 'string' && traceState ? traceState : undefined;

    this._parentSpanID = getParentSpanID(this.legacySpan);

    const attributeTags = tags.filter(tag => !FIELD_HOLDS_TAG_VALUE.get(tag.key)?.(this, tag.value));
    this._attributes = makeAttributes(OtelSpanFacade.toOtelAttributes(attributeTags));
    this._genAIKind = classifySpan({ attributes: this._attributes });

    this._events = logs.map(log => ({
      timestamp: log.timestamp as IEvent['timestamp'],
      name: (log.fields?.find(f => f.key === 'event')?.value as string) || 'log',
      attributes: makeAttributes(OtelSpanFacade.toOtelAttributes(log.fields)),
    }));

    this._links = getNonParentReferences(this.legacySpan).map(ref => ({
      traceID: ref.traceID,
      spanID: ref.spanID,
      attributes: makeAttributes(), // Legacy references don't have attributes
    }));

    const { process, isServiceNameRepaired } = this.legacySpan;
    this._resource = {
      attributes: makeAttributes(process ? OtelSpanFacade.toOtelAttributes(process.tags) : []),
      serviceName: isServiceNameRepaired ? 'unknown-service' : process.serviceName,
      isServiceNameRepaired,
    };

    this._inboundLinks = subsidiarilyReferencedBy.map(ref => ({
      traceID: ref.traceID,
      spanID: ref.spanID,
      attributes: makeAttributes(),
    }));
  }

  // Returns the value of each field tag of the span, by tag key. A repeated tag keeps its
  // first value.
  private static collectFieldTags(tags: ReadonlyArray<{ key: string; value: any }>): Map<string, unknown> {
    const fieldTags = new Map<string, unknown>();
    for (const tag of tags) {
      if (FIELD_TAG_KEYS.has(tag.key) && !fieldTags.has(tag.key)) fieldTags.set(tag.key, tag.value);
    }
    return fieldTags;
  }

  // Legacy Jaeger doesn't have explicit instrumentation scope,
  // but we can look for it in tags if it was mapped there by exporters.
  // otel.library.* are the older names of the otel.scope.* tags, and each is read only
  // when its otel.scope.* tag is absent or empty.
  private static toOtelScope(fieldTags: ReadonlyMap<string, unknown>): IScope {
    const tagValue = (key: string) => fieldTags.get(key) as string | undefined;
    const name = tagValue('otel.scope.name') || tagValue('otel.library.name') || UNKNOWN_SCOPE_NAME;
    const version = tagValue('otel.scope.version') || tagValue('otel.library.version');
    return { name, version };
  }

  // A legacy span holds an OTLP status as the otel.status_code and otel.status_description
  // tags, and has no otel.status_code tag when the status is unset. A truthy error tag gives
  // the status ERROR whatever otel.status_code says.
  private static toOtelStatus(fieldTags: ReadonlyMap<string, unknown>): IStatus {
    const statusCodeTag = fieldTags.get('otel.status_code');
    const statusCode = typeof statusCodeTag === 'string' ? statusCodeTag.toUpperCase() : undefined;
    const description = fieldTags.get('otel.status_description');
    const message = typeof description === 'string' ? description : undefined;
    if (fieldTags.get('error') || statusCode === 'ERROR') return { code: StatusCode.ERROR, message };
    if (statusCode === 'OK') return { code: StatusCode.OK, message };
    return { code: StatusCode.UNSET, message };
  }

  private static toOtelAttributes(tags?: ReadonlyArray<{ key: string; value: any }>): IAttribute[] {
    if (!tags) return [];
    return tags
      .filter(kv => kv && kv.value !== null && kv.value !== undefined)
      .map(kv => ({
        key: kv.key,
        value: kv.value as AttributeValue,
      }));
  }

  get traceID(): string {
    return this.legacySpan.traceID;
  }

  get spanID(): string {
    return this.legacySpan.spanID;
  }

  get parentSpanID(): string | undefined {
    return this._parentSpanID;
  }

  get name(): string {
    return this.legacySpan.operationName || 'no-name';
  }

  get isNameRepaired(): boolean {
    return !this.legacySpan.operationName;
  }

  get kind(): SpanKind {
    return this._kind;
  }

  get traceState(): string | undefined {
    return this._traceState;
  }

  get genAIKind(): GenAISpanKind | undefined {
    return this._genAIKind;
  }

  get startTime(): IOtelSpan['startTime'] {
    return this.legacySpan.startTime as IOtelSpan['startTime'];
  }

  get endTime(): IOtelSpan['endTime'] {
    return (this.legacySpan.startTime + this.legacySpan.duration) as IOtelSpan['endTime'];
  }

  get duration(): IOtelSpan['duration'] {
    return this.legacySpan.duration as IOtelSpan['duration'];
  }

  get startTimeUnixNano(): bigint {
    return this.legacySpan.isStartTimeRepaired ? 0n : microsToNanos(this.legacySpan.startTime);
  }

  // A legacy span has no end time of its own, so the received end time is the received start
  // time plus the duration.
  get endTimeUnixNano(): bigint {
    return this.startTimeUnixNano + microsToNanos(this.legacySpan.duration);
  }

  get attributes(): IAttributes {
    return this._attributes;
  }

  get events(): IEvent[] {
    return this._events;
  }

  get links(): ILink[] {
    return this._links;
  }

  get status(): IStatus {
    return this._status;
  }

  get resource(): IResource {
    return this._resource;
  }

  get parentSpan(): IOtelSpan | undefined {
    return this._parentSpan;
  }

  set parentSpan(value: IOtelSpan | undefined) {
    this._parentSpan = value;
  }

  get instrumentationScope(): IScope {
    return this._instrumentationScope;
  }

  get depth(): number {
    return this.legacySpan.depth;
  }

  get hasChildren(): boolean {
    return this._childSpans.length > 0;
  }

  get childSpans(): ReadonlyArray<IOtelSpan> {
    return this._childSpans;
  }

  set childSpans(value: ReadonlyArray<IOtelSpan>) {
    this._childSpans = value;
  }

  get relativeStartTime(): IOtelSpan['relativeStartTime'] {
    return this.legacySpan.relativeStartTime as IOtelSpan['relativeStartTime'];
  }

  get inboundLinks(): ILink[] {
    return this._inboundLinks;
  }

  // Legacy Jaeger-specific properties for UI compatibility
  get warnings(): ReadonlyArray<string> | null {
    return this.legacySpan.warnings;
  }
}
