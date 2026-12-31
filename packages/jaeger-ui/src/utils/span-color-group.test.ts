// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { makeAttributes } from '../model/attributes';
import { AttributeValue, IOtelSpan } from '../types/otel';
import { getSpanColorGroupFn } from './span-color-group';

function spanOf(serviceName: string, attributes: Record<string, AttributeValue> = {}) {
  const entries = Object.entries(attributes).map(([key, value]) => ({ key, value }));
  return { resource: { serviceName, attributes: makeAttributes(entries) } } as Pick<IOtelSpan, 'resource'>;
}

describe('getSpanColorGroupFn', () => {
  const instanceA = spanOf('foo', { 'service.instance.id': 'A' });
  const instanceB = spanOf('foo', { 'service.instance.id': 'B' });

  it('colors by service.name when no preset is configured', () => {
    const colorGroupOf = getSpanColorGroupFn(undefined);
    expect(colorGroupOf(instanceA)).toBe('foo');
    expect(colorGroupOf(instanceB)).toBe('foo');
  });

  it('colors by service.name with the service-name preset', () => {
    const colorGroupOf = getSpanColorGroupFn('service-name');
    expect(colorGroupOf(instanceA)).toBe(colorGroupOf(instanceB));
  });

  describe('otel-service-instance', () => {
    const colorGroupOf = getSpanColorGroupFn('otel-service-instance');

    it('gives two instances of one service different keys', () => {
      expect(colorGroupOf(instanceA)).not.toBe(colorGroupOf(instanceB));
      expect(colorGroupOf(instanceA)).toBe(colorGroupOf(spanOf('foo', { 'service.instance.id': 'A' })));
    });

    it('gives one instance id in two namespaces different keys', () => {
      const prod = spanOf('foo', { 'service.namespace': 'prod', 'service.instance.id': 'A' });
      const staging = spanOf('foo', { 'service.namespace': 'staging', 'service.instance.id': 'A' });
      expect(colorGroupOf(prod)).not.toBe(colorGroupOf(staging));
    });

    it('keeps the service.name key when the resource has neither attribute', () => {
      expect(colorGroupOf(spanOf('foo'))).toBe('foo');
    });

    it('does not let a separator in a value make two instances share a key', () => {
      const a = spanOf('a', { 'service.namespace': 'b:c' });
      const b = spanOf('a:b', { 'service.namespace': 'c' });
      expect(colorGroupOf(a)).not.toBe(colorGroupOf(b));
    });

    it('accepts a non-string instance id', () => {
      expect(colorGroupOf(spanOf('foo', { 'service.instance.id': 1 }))).not.toBe(
        colorGroupOf(spanOf('foo', { 'service.instance.id': 2 }))
      );
    });

    it('treats map and array values as absent instead of throwing', () => {
      // The v3 parser keeps an OTLP kvlist value as a null-prototype object, which String() cannot convert.
      const map = Object.assign(Object.create(null), { id: 'A' });
      expect(colorGroupOf(spanOf('foo', { 'service.instance.id': map }))).toBe('foo');
      expect(colorGroupOf(spanOf('foo', { 'service.namespace': ['x'], 'service.instance.id': 'A' }))).toBe(
        colorGroupOf(instanceA)
      );
    });
  });

  it('returns the same function while the preset does not change', () => {
    expect(getSpanColorGroupFn('otel-service-instance')).toBe(getSpanColorGroupFn('otel-service-instance'));
  });

  it('warns once and falls back to service.name for an unknown preset', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const colorGroupOf = getSpanColorGroupFn('no-such-preset');
    colorGroupOf(instanceA);
    colorGroupOf(instanceB);
    expect(colorGroupOf(instanceA)).toBe('foo');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('no-such-preset');
    expect(warn.mock.calls[0][0]).toContain('traceTimeline.defaultSpanColorGroup');
    warn.mockRestore();
  });
});
