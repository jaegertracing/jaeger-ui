// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { getAtPath, supplantPath, supplantUrl } from './template';

describe('supplantUrl', () => {
  it('encodes substituted values as URI components', () => {
    expect(
      supplantUrl('/operations?service=#{service}&operation=#{operation}', {
        service: 'frontend',
        operation: 'GET /dispatch?driver=1&x=y',
      })
    ).toBe('/operations?service=frontend&operation=GET%20%2Fdispatch%3Fdriver%3D1%26x%3Dy');
  });

  it('encodes a value substituted into the path of the URL', () => {
    expect(supplantUrl('/services/#{service}/summary', { service: 'api/v2' })).toBe(
      '/services/api%2Fv2/summary'
    );
  });

  it('encodes a lone surrogate left by a formatter instead of throwing', () => {
    expect(supplantUrl('/summary?service=#{service|pad_start 2 \uD83D\uDE00}', { service: 'x' })).toBe(
      '/summary?service=%EF%BF%BDx'
    );
  });

  it('encodes lone surrogates in a value and keeps surrogate pairs', () => {
    expect(supplantUrl('/s?x=#{service}', { service: 'a\uD800b\uDC00c\uD83D\uDE00' })).toBe(
      '/s?x=a%EF%BF%BDb%EF%BF%BDc%F0%9F%98%80'
    );
  });

  it('leaves the template itself unencoded', () => {
    expect(supplantUrl('http://host/summary?a=1&b=#{service}', { service: 'svc' })).toBe(
      'http://host/summary?a=1&b=svc'
    );
  });
});

describe('supplantPath', () => {
  it('keeps a substituted name containing dots as one key', () => {
    const path = supplantPath('services.#{service}', { service: 'payment.svc' });
    expect(path.segments).toEqual(['services', 'payment.svc']);
    expect(getAtPath({ services: { 'payment.svc': 42 } }, path)).toBe(42);
  });

  it('keeps names containing dots, slashes and brackets as one key each', () => {
    expect(
      supplantPath('operations.#{service}.#{operation}.p99', {
        service: 'checkout.default',
        operation: 'grpc.health.v1.Health/Check[0]',
      }).segments
    ).toEqual(['operations', 'checkout.default', 'grpc.health.v1.Health/Check[0]', 'p99']);
  });

  it('splits the template the same way lodash does', () => {
    expect(supplantPath('data[0].services["#{service}"].value', { service: 'a.b' }).segments).toEqual([
      'data',
      '0',
      'services',
      'a.b',
      'value',
    ]);
  });

  it('substitutes a parameter that is only part of a segment', () => {
    expect(supplantPath('services.svc-#{service}-latency', { service: 'a.b' }).segments).toEqual([
      'services',
      'svc-a.b-latency',
    ]);
  });

  it('substitutes an empty string for a missing value', () => {
    expect(supplantPath('operations.#{operation}', {}).segments).toEqual(['operations', '']);
  });

  it('returns the plain path when there are no parameters', () => {
    expect(supplantPath('test.detail.path', { service: 'svc' }).segments).toEqual(['test', 'detail', 'path']);
  });

  it('fills the whole text the same way as the segments', () => {
    expect(supplantPath('services.#{service}', { service: 'payment.svc' }).text).toBe('services.payment.svc');
  });

  it('keeps private-use characters in the template as text', () => {
    // On a fixed marker, the literal text here reads as the first parameter's slot.
    expect(supplantPath('services.\uE0000\uE000.#{service}', { service: 'a.b' }).segments).toEqual([
      'services',
      '\uE0000\uE000',
      'a.b',
    ]);
  });

  it('keeps private-use characters in substituted values as text', () => {
    expect(supplantPath('services.#{service}', { service: '\uE0000\uE000' }).segments).toEqual([
      'services',
      '\uE0000\uE000',
    ]);
  });
});

describe('getAtPath', () => {
  const path = supplantPath('latency.#{service}', { service: 'p99' });

  it('reads a key named by the whole path, like lodash', () => {
    expect(getAtPath({ 'latency.p99': 42 }, path)).toBe(42);
  });

  it('reads nested keys when the whole path is not a key', () => {
    expect(getAtPath({ latency: { p99: 42 } }, path)).toBe(42);
  });

  it('prefers the whole path when both shapes are present, like lodash', () => {
    expect(getAtPath({ 'latency.p99': 42, latency: { p99: 7 } }, path)).toBe(42);
  });

  it('returns the default value when nothing is found', () => {
    expect(getAtPath({ latency: {} }, path, 'missing')).toBe('missing');
    expect(getAtPath({ 'latency.p99': undefined }, path, 'missing')).toBe('missing');
    expect(getAtPath(undefined, path, 'missing')).toBe('missing');
  });
});
