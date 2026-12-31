// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { makeAttributes } from '../../model/attributes';
import { IOtelSpan, IResource, StatusCode } from '../../types/otel';
import type { Nanoseconds } from '../../types/units';

export function makeOtelResource(serviceName = 'test', overrides: Partial<IResource> = {}): IResource {
  return { attributes: makeAttributes(), serviceName, isServiceNameRepaired: false, ...overrides };
}

export function makeOtelSpan(overrides: Partial<IOtelSpan> = {}): IOtelSpan {
  const zero = 0 as IOtelSpan['startTime'];
  return {
    attributes: makeAttributes(),
    childSpans: [],
    depth: 0,
    duration: zero,
    endTime: zero,
    endTimeUnixNano: 0n as Nanoseconds,
    events: [],
    hasChildren: false,
    inboundLinks: [],
    instrumentationScope: { name: 'test' },
    isNameRepaired: false,
    kind: 'INTERNAL' as IOtelSpan['kind'],
    links: [],
    name: 'test',
    relativeStartTime: zero,
    resource: makeOtelResource(),
    spanID: 'span',
    startTime: zero,
    startTimeUnixNano: 0n as Nanoseconds,
    status: { code: StatusCode.OK },
    traceID: 'trace',
    warnings: null,
    ...overrides,
  };
}
