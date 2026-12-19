// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import DenseTrace from './DenseTrace';
import { makeAttributes } from '../attributes';
import { makeOtelSpan } from '../../utils/test/makeOtelSpan';
import { IOtelTrace, SpanKind } from '../../types/otel';

function makeTrace(service: string, parentOperation: string): IOtelTrace {
  const spans = [
    makeOtelSpan({
      spanID: 'a',
      kind: SpanKind.CLIENT,
      name: parentOperation,
      resource: { attributes: makeAttributes(), serviceName: 'frontend' },
    }),
    makeOtelSpan({
      spanID: 'b',
      parentSpanID: 'a',
      kind: SpanKind.SERVER,
      name: 'GET',
      resource: { attributes: makeAttributes(), serviceName: service },
      attributes: makeAttributes([{ key: 'http.method', value: 'GET' }]),
    }),
  ];
  return { spans } as unknown as IOtelTrace;
}

describe('denseTransforms fixHttpOperation', () => {
  const services = [
    'orders',
    'orders.api',
    'orders(v2)',
    'orders[eu]',
    'a$b',
    'c++-orders',
    'svc*',
    'svc?',
    'svc|x',
    'svc{1}',
    'svc\\x',
  ];

  it.each(services)('strips the literal service prefix %s from the parent operation', svc => {
    const dense = new DenseTrace(makeTrace(svc, `${svc}::/orders`));
    expect(dense.denseSpansMap.get('b')!.operation).toBe('GET /orders');
  });

  it('does not throw when the service name is not a valid regular expression', () => {
    expect(() => new DenseTrace(makeTrace('c++-orders', 'c++-orders::/orders'))).not.toThrow();
  });

  it('strips only the literal service prefix when no "::" separator follows it', () => {
    const dense = new DenseTrace(makeTrace('orders(v2)', 'orders(v2)/orders'));
    expect(dense.denseSpansMap.get('b')!.operation).toBe('GET /orders');
  });
});
