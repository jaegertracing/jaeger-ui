// Copyright (c) 2021 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import queryString from 'query-string';

import { ROUTE_PATH, matches, getUrl, getUrlState } from './url';

describe('Monitor/url', () => {
  it('matches', () => {
    expect(matches('/monitor')).toBe(true);
    expect(matches('/monitor?var=123')).toBe(false);
    expect(matches('/bla')).toBe(false);
  });

  it('getUrl', () => {
    expect(getUrl()).toBe(ROUTE_PATH);
    expect(getUrl({ service: 'myservice', spanKind: 'client', timeframe: 3600000 })).toBe(
      `${ROUTE_PATH}?service=myservice&spanKind=client&timeframe=3600000`
    );
  });

  it('getUrl preserves unrelated query params', () => {
    const url = getUrl(
      { service: 'myservice', spanKind: 'server', timeframe: 3600000 },
      '?uiEmbed=v0&foo=bar'
    );
    const query = queryString.parse(url.split('?')[1]);
    expect(query).toEqual({
      uiEmbed: 'v0',
      foo: 'bar',
      service: 'myservice',
      spanKind: 'server',
      timeframe: '3600000',
    });
  });

  describe('dimension filters', () => {
    const params = { service: 'myservice', spanKind: 'server', timeframe: 3600000 };
    const filterParams = url => new URLSearchParams(url.split('?')[1]).getAll('filter');

    it('writes one filter param per dimension', () => {
      const url = getUrl({ ...params, filters: { 'deployment.environment': 'prod', cluster: 'a:b' } });

      expect(filterParams(url)).toEqual(['deployment.environment:prod', 'cluster:a:b']);
    });

    it('replaces the filter params of the current URL', () => {
      const url = getUrl({ ...params, filters: { env: 'prod' } }, '?filter=env:dev&filter=old:x');

      expect(filterParams(url)).toEqual(['env:prod']);
    });

    it('removes the filter params when no filter is selected', () => {
      const url = getUrl({ ...params, filters: {} }, '?filter=env:dev');

      expect(filterParams(url)).toEqual([]);
    });

    it('keeps the current filter params when filters are not given', () => {
      const url = getUrl(params, '?filter=env:dev&filter=cluster:a');

      expect(filterParams(url)).toEqual(['env:dev', 'cluster:a']);
    });

    it('round-trips through getUrlState', () => {
      const filters = { 'deployment.environment': 'prod', url: 'http://x?a=1&b=2 + #' };
      const url = getUrl({ ...params, filters });

      expect(getUrlState(url.slice(url.indexOf('?'))).filters).toEqual(filters);
    });

    it('splits at the first colon and keeps the first value of a repeated name', () => {
      expect(getUrlState('?filter=env:a:b&filter=env:c').filters).toEqual({ env: 'a:b' });
    });

    it.each(['?filter', '?filter=', '?filter=env', '?filter=:prod', '?filter=env:'])(
      'reports an empty selection for %s',
      search => {
        expect(getUrlState(search)).toEqual({ filters: {} });
      }
    );

    it('treats a name that collides with Object internals as a plain key', () => {
      const { filters } = getUrlState('?filter=__proto__:x');

      expect(Object.keys(filters)).toEqual(['__proto__']);
      expect(Object.getPrototypeOf(filters)).toBe(Object.prototype);
    });
  });

  describe('getUrlState', () => {
    it('parses valid service, spanKind and timeframe', () => {
      expect(getUrlState('?service=myservice&spanKind=client&timeframe=3600000')).toEqual({
        service: 'myservice',
        spanKind: 'client',
        timeframe: 3600000,
      });
    });

    it('returns an empty object when no params are present', () => {
      expect(getUrlState('')).toEqual({});
    });

    it('omits an invalid spanKind', () => {
      expect(getUrlState('?spanKind=bogus')).toEqual({});
    });

    it('omits a timeframe that is not a recognized option', () => {
      expect(getUrlState('?timeframe=12345')).toEqual({});
      expect(getUrlState('?timeframe=notanumber')).toEqual({});
    });

    it('omits a timeframe with trailing non-numeric characters', () => {
      expect(getUrlState('?timeframe=3600000junk')).toEqual({});
    });

    it('ignores unrelated params such as uiEmbed', () => {
      expect(getUrlState('?service=myservice&uiEmbed=v0')).toEqual({ service: 'myservice' });
    });

    it('uses the first value when a param is repeated', () => {
      expect(getUrlState('?service=first&service=second')).toEqual({ service: 'first' });
    });
  });
});
