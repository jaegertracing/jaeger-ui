// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { spanKindWire, statusCodeWire, wireOTLPToTrace } from '../../../model/test/materializer-otlp';
import type { IOtelTrace } from '../../../types/otel';

type TSpanSpec = {
  id: string;
  parent?: string;
  // Absent for a span whose resource names no service.
  service?: string;
  instance?: string;
  name: string;
  kind: keyof typeof spanKindWire;
  // Milliseconds from the start of the trace.
  start: number;
  end: number;
  attributes?: Record<string, string>;
  // True for a span with the status ERROR.
  hasError?: boolean;
};

const TRACE_ID = '4f5f97da5b4bd9a0ebeddfc55c8f3afe';
const TRACE_START_NANOS = 1767225600000000000n;

function toWireAttributes(attributes: Record<string, string | undefined>) {
  return Object.entries(attributes)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => ({ key, value: { stringValue: value } }));
}

// traceOfSpans gives each span a resource of its own, so that two spans of one service can report
// different instances.
export function traceOfSpans(spans: TSpanSpec[]): IOtelTrace {
  return wireOTLPToTrace({
    resourceSpans: spans.map(span => ({
      resource: {
        attributes: toWireAttributes({ 'service.name': span.service, 'service.instance.id': span.instance }),
      },
      scopeSpans: [
        {
          spans: [
            {
              traceId: TRACE_ID,
              spanId: span.id.padStart(16, '0'),
              parentSpanId: span.parent?.padStart(16, '0'),
              name: span.name,
              kind: spanKindWire[span.kind],
              startTimeUnixNano: String(TRACE_START_NANOS + BigInt(span.start) * 1000000n),
              endTimeUnixNano: String(TRACE_START_NANOS + BigInt(span.end) * 1000000n),
              attributes: toWireAttributes(span.attributes ?? {}),
              status: span.hasError ? { code: statusCodeWire.error } : {},
            },
          ],
        },
      ],
    })),
  });
}

// A trace of 100ms in which `frontend` calls:
// - `cart` three times: on two instances at one endpoint, and at another endpoint without an instance ID;
// - a database and a message queue that report no spans;
// - `worker` once by a message and once by a synchronous call;
// - `mailer` by a message only.
export function loadLevelsTestTrace(): IOtelTrace {
  return traceOfSpans([
    { id: 'f1', service: 'frontend', name: 'GET /', kind: 'server', start: 0, end: 100 },
    {
      id: 'c1',
      parent: 'f1',
      service: 'cart',
      instance: 'i-1',
      name: 'GET /cart',
      kind: 'server',
      start: 10,
      end: 30,
    },
    {
      id: 'c2',
      parent: 'f1',
      service: 'cart',
      instance: 'i-2',
      name: 'GET /cart',
      kind: 'server',
      start: 40,
      end: 50,
    },
    { id: 'c3', parent: 'f1', service: 'cart', name: 'POST /cart', kind: 'server', start: 60, end: 70 },
    {
      id: 'f2',
      parent: 'f1',
      service: 'frontend',
      name: 'SELECT',
      kind: 'client',
      start: 72,
      end: 80,
      attributes: { 'db.system': 'postgresql' },
    },
    {
      id: 'f3',
      parent: 'f1',
      service: 'frontend',
      name: 'publish',
      kind: 'producer',
      start: 82,
      end: 84,
      attributes: { 'messaging.destination.name': 'orders' },
    },
    { id: 'f4', parent: 'f1', service: 'frontend', name: 'send', kind: 'producer', start: 85, end: 86 },
    { id: 'a1', parent: 'f4', service: 'worker', name: 'process', kind: 'consumer', start: 87, end: 89 },
    { id: 'f5', parent: 'f1', service: 'frontend', name: 'call', kind: 'client', start: 90, end: 94 },
    { id: 'a2', parent: 'f5', service: 'worker', name: 'handle', kind: 'server', start: 91, end: 93 },
    { id: 'f6', parent: 'f1', service: 'frontend', name: 'notify', kind: 'producer', start: 95, end: 96 },
    { id: 'b1', parent: 'f6', service: 'mailer', name: 'mail', kind: 'consumer', start: 97, end: 99 },
  ]);
}
