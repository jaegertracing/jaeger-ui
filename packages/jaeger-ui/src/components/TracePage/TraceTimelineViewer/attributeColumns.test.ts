// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import defaultConfig from '../../../constants/default-config';
import { useConfig } from '../../../hooks/useConfig';
import { makeAttributes } from '../../../model/attributes';
import { AttributeValue, IResource, SpanKind, StatusCode, UNKNOWN_SCOPE_NAME } from '../../../types/otel';
import { makeOtelSpan } from '../../../utils/test/makeOtelSpan';
import {
  discoverTraceAttributeKeys,
  formatAttributeColumnValue,
  getSpanAttributeColumnValue,
  useAttributeColumnsEnabled,
} from './attributeColumns';

vi.mock('../../../hooks/useConfig', () => ({
  useConfig: vi.fn(() => defaultConfig),
}));

describe('attributeColumns', () => {
  beforeEach(() => {
    vi.mocked(useConfig).mockReturnValue(defaultConfig);
  });

  describe('useAttributeColumnsEnabled', () => {
    it('returns true by default and when traceTimeline is omitted', () => {
      expect(renderHook(() => useAttributeColumnsEnabled()).result.current).toBe(true);

      vi.mocked(useConfig).mockReturnValue({ ...defaultConfig, traceTimeline: undefined });
      expect(renderHook(() => useAttributeColumnsEnabled()).result.current).toBe(true);
    });

    it('returns false when traceTimeline.attributeColumnsEnabled is explicitly false', () => {
      vi.mocked(useConfig).mockReturnValue({
        ...defaultConfig,
        traceTimeline: { ...defaultConfig.traceTimeline, attributeColumnsEnabled: false },
      });
      expect(renderHook(() => useAttributeColumnsEnabled()).result.current).toBe(false);
    });
  });

  describe('formatAttributeColumnValue', () => {
    it('formats primitives including zero, false, and empty string', () => {
      expect(formatAttributeColumnValue('GET')).toBe('GET');
      expect(formatAttributeColumnValue(0)).toBe('0');
      expect(formatAttributeColumnValue(200)).toBe('200');
      expect(formatAttributeColumnValue(false)).toBe('false');
      expect(formatAttributeColumnValue(true)).toBe('true');
      expect(formatAttributeColumnValue('')).toBe('');
      expect(formatAttributeColumnValue(null)).toBe('');
      expect(formatAttributeColumnValue(undefined)).toBe('');
    });

    it('formats arrays, objects, Uint8Array, and unserializable objects safely', () => {
      expect(formatAttributeColumnValue(['a', 1, true])).toBe('["a",1,true]');
      expect(formatAttributeColumnValue({ env: 'prod' })).toBe('{"env":"prod"}');
      expect(formatAttributeColumnValue(new Uint8Array([1, 2, 3]))).toBe('[1,2,3]');

      const circular: Record<string, unknown> = {};
      circular.self = circular;
      expect(formatAttributeColumnValue(circular as AttributeValue)).toBe('[unserializable]');
    });
  });

  describe('getSpanAttributeColumnValue', () => {
    it('resolves span attributes first, then resource attributes, then OTLP span fields', () => {
      const span = makeOtelSpan({
        attributes: makeAttributes([
          { key: 'http.status_code', value: 200 },
          { key: 'retry.count', value: 0 },
          { key: 'cache.hit', value: false },
          { key: 'shared.key', value: 'from-span' },
        ]),
        resource: {
          serviceName: 'checkout',
          isServiceNameRepaired: false,
          attributes: makeAttributes([
            { key: 'service.version', value: '1.4.2' },
            { key: 'shared.key', value: 'from-resource' },
          ]),
        },
        kind: SpanKind.CLIENT,
        status: { code: StatusCode.ERROR, message: 'timeout' },
        instrumentationScope: { name: 'otel-http', version: '0.52.0' },
        traceState: 'vendor=abc',
      });

      expect(getSpanAttributeColumnValue(span, 'http.status_code')).toBe('200');
      expect(getSpanAttributeColumnValue(span, 'retry.count')).toBe('0');
      expect(getSpanAttributeColumnValue(span, 'cache.hit')).toBe('false');
      expect(getSpanAttributeColumnValue(span, 'service.version')).toBe('1.4.2');
      expect(getSpanAttributeColumnValue(span, 'shared.key')).toBe('from-span');

      // OTLP synthetic fields
      expect(getSpanAttributeColumnValue(span, 'span.kind')).toBe('client');
      expect(getSpanAttributeColumnValue(span, 'error')).toBe('true');
      expect(getSpanAttributeColumnValue(span, 'otel.status_code')).toBe('ERROR');
      expect(getSpanAttributeColumnValue(span, 'otel.status_description')).toBe('timeout');
      expect(getSpanAttributeColumnValue(span, 'otel.scope.name')).toBe('otel-http');
      expect(getSpanAttributeColumnValue(span, 'otel.scope.version')).toBe('0.52.0');
      expect(getSpanAttributeColumnValue(span, 'w3c.tracestate')).toBe('vendor=abc');

      expect(getSpanAttributeColumnValue(span, 'missing.attr')).toBeUndefined();
    });

    it('returns undefined for unset OTLP span fields', () => {
      const span = makeOtelSpan({
        kind: SpanKind.UNSPECIFIED,
        status: { code: StatusCode.UNSET },
        instrumentationScope: { name: UNKNOWN_SCOPE_NAME },
        traceState: undefined,
      });

      expect(getSpanAttributeColumnValue(span, 'span.kind')).toBeUndefined();
      expect(getSpanAttributeColumnValue(span, 'error')).toBeUndefined();
      expect(getSpanAttributeColumnValue(span, 'otel.status_code')).toBeUndefined();
      expect(getSpanAttributeColumnValue(span, 'otel.status_description')).toBeUndefined();
      expect(getSpanAttributeColumnValue(span, 'otel.scope.name')).toBeUndefined();
      expect(getSpanAttributeColumnValue(span, 'otel.scope.version')).toBeUndefined();
      expect(getSpanAttributeColumnValue(span, 'w3c.tracestate')).toBeUndefined();
    });

    it('uses O(1) getValue() without calling entries() on span or resource attributes', () => {
      const spanAttrs = makeAttributes([{ key: 'customer.id', value: 'c-42' }]);
      const resourceAttrs = makeAttributes([{ key: 'host.name', value: 'node-1' }]);
      const spanEntriesSpy = vi.spyOn(spanAttrs, 'entries');
      const resEntriesSpy = vi.spyOn(resourceAttrs, 'entries');

      const span = makeOtelSpan({
        attributes: spanAttrs,
        resource: { serviceName: 'svc', isServiceNameRepaired: false, attributes: resourceAttrs },
      });

      expect(getSpanAttributeColumnValue(span, 'customer.id')).toBe('c-42');
      expect(getSpanAttributeColumnValue(span, 'host.name')).toBe('node-1');
      expect(spanEntriesSpy).not.toHaveBeenCalled();
      expect(resEntriesSpy).not.toHaveBeenCalled();
    });
  });

  describe('discoverTraceAttributeKeys', () => {
    it('returns an empty array for an empty span list', () => {
      expect(discoverTraceAttributeKeys([])).toEqual([]);
    });

    it('counts unique spans per key without double-counting overlapping span, resource, and OTLP fields', () => {
      const sharedResource: IResource = {
        serviceName: 'frontend',
        isServiceNameRepaired: false,
        attributes: makeAttributes([
          { key: 'service.version', value: '2.0.0' },
          { key: 'overlap.key', value: 'res-val' },
        ]),
      };

      const spans = [
        makeOtelSpan({
          spanID: 's1',
          resource: sharedResource,
          kind: SpanKind.SERVER,
          status: { code: StatusCode.OK },
          instrumentationScope: { name: UNKNOWN_SCOPE_NAME },
          attributes: makeAttributes([
            { key: 'http.method', value: 'GET' },
            { key: 'overlap.key', value: 'span-override' },
            { key: 'span.kind', value: 'custom-kind' },
          ]),
        }),
        makeOtelSpan({
          spanID: 's2',
          resource: sharedResource,
          kind: SpanKind.CLIENT,
          status: { code: StatusCode.ERROR },
          instrumentationScope: { name: UNKNOWN_SCOPE_NAME },
          attributes: makeAttributes([
            { key: 'http.method', value: 'POST' },
            { key: 'customer.id', value: '99' },
          ]),
        }),
      ];

      const discovered = discoverTraceAttributeKeys(spans);
      const byKey = new Map(discovered.map(item => [item.key, item.spanCount]));

      expect(byKey.get('service.version')).toBe(2);
      expect(byKey.get('overlap.key')).toBe(2);
      expect(byKey.get('http.method')).toBe(2);
      expect(byKey.get('span.kind')).toBe(2);
      expect(byKey.get('otel.status_code')).toBe(2);
      expect(byKey.get('customer.id')).toBe(1);
      expect(byKey.get('error')).toBe(1);

      // Sorted by spanCount descending, then alphabetically
      const count2Keys = discovered.filter(d => d.spanCount === 2).map(d => d.key);
      expect(count2Keys).toEqual([
        'http.method',
        'otel.status_code',
        'overlap.key',
        'service.version',
        'span.kind',
      ]);
    });

    it('prioritizes topTagPrefixes first, then spanCount descending, then alphabetical order', () => {
      const spans = [
        makeOtelSpan({
          spanID: 's1',
          kind: SpanKind.UNSPECIFIED,
          status: { code: StatusCode.UNSET },
          instrumentationScope: { name: UNKNOWN_SCOPE_NAME },
          attributes: makeAttributes([
            { key: 'zzz.common', value: '1' },
            { key: 'http.route', value: '/pay' },
            { key: 'db.system', value: 'postgres' },
          ]),
        }),
        makeOtelSpan({
          spanID: 's2',
          kind: SpanKind.UNSPECIFIED,
          status: { code: StatusCode.UNSET },
          instrumentationScope: { name: UNKNOWN_SCOPE_NAME },
          attributes: makeAttributes([{ key: 'zzz.common', value: '2' }]),
        }),
      ];

      const prefixes = ['http.', 'db.'];
      const discovered = discoverTraceAttributeKeys(spans, prefixes);
      expect(discovered.map(d => d.key)).toEqual(['http.route', 'db.system', 'zzz.common']);

      // Memoized reference on repeat call with identical arguments
      expect(discoverTraceAttributeKeys(spans, prefixes)).toBe(discovered);
    });

    it('handles a 15,000-span trace efficiently by grouping shared resources', () => {
      const resourceKeysSpy = vi.fn(() => ['service.name', 'host.name']);
      const sharedResource: IResource = {
        serviceName: 'high-volume-svc',
        isServiceNameRepaired: false,
        attributes: {
          getValue: (k: string) =>
            k === 'service.name' ? 'high-volume-svc' : k === 'host.name' ? 'host-1' : undefined,
          has: (k: string) => k === 'service.name' || k === 'host.name',
          keys: resourceKeysSpy,
          entries: () => [],
          size: 2,
        },
      };

      const sharedAttrs = makeAttributes([{ key: 'rpc.method', value: 'Check' }]);
      const spans = Array.from({ length: 15_000 }, (_, i) =>
        makeOtelSpan({
          spanID: `s-${i}`,
          resource: sharedResource,
          attributes: sharedAttrs,
        })
      );

      const discovered = discoverTraceAttributeKeys(spans);
      const byKey = new Map(discovered.map(item => [item.key, item.spanCount]));

      expect(byKey.get('service.name')).toBe(15_000);
      expect(byKey.get('host.name')).toBe(15_000);
      expect(byKey.get('rpc.method')).toBe(15_000);
      // Resource keys() was called only once for the shared IResource across all 15,000 spans
      expect(resourceKeysSpy).toHaveBeenCalledTimes(1);
    });
  });
});
