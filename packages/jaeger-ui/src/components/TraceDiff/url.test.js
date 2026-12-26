// Copyright (c) 2019 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as ReactRouterDom from 'react-router-dom';

import { ROUTE_PATH, matches, getUrl } from './url';

vi.mock('react-router-dom', () => ({
  matchPath: vi.fn(),
}));

describe('TraceDiff/url', () => {
  describe('matches', () => {
    const path = 'path argument';

    beforeEach(() => {
      ReactRouterDom.matchPath.mockReset();
    });

    it('calls matchPath with ROUTE_PATH and pathname', () => {
      matches(path);
      expect(ReactRouterDom.matchPath).toHaveBeenLastCalledWith(ROUTE_PATH, path);
    });

    it('returns false when matchPath returns null', () => {
      ReactRouterDom.matchPath.mockReturnValueOnce(null);
      expect(matches('/trace/abc...def')).toBe(false);
    });

    it('returns false when path matches /trace/:id but is not a compare URL (no ...)', () => {
      ReactRouterDom.matchPath.mockReturnValueOnce({ params: { id: 'abc123' } });
      expect(matches('/trace/abc123')).toBe(false);
    });

    it('returns true when matchPath matches and path is a compare URL (contains ...)', () => {
      ReactRouterDom.matchPath.mockReturnValueOnce({ params: { id: 'a...b' } });
      expect(matches('/trace/a...b')).toBe(true);
    });
  });

  describe('getUrl', () => {
    it('handles an empty state', () => {
      expect(getUrl({})).toBe('/trace/...');
    });

    it('handles a single traceId', () => {
      const cohort = ['first'];
      expect(getUrl({ cohort })).toBe(`/trace/${cohort[0]}...?cohort=${cohort[0]}`);
    });

    it('handles multiple traceIds', () => {
      const cohort = ['first', 'second', 'third'];
      const result = getUrl({ cohort });
      expect(result).toMatch(`${cohort[0]}...${cohort[1]}`);
      cohort.forEach(cohortEntry => {
        expect(result).toMatch(`cohort=${cohortEntry}`);
      });
    });

    it('percent-encodes traceIds containing special characters in the path segment', () => {
      const a = 'ABEiM0RVZneImaq7zN3u/w==';
      const b = 'abc+def/ghijklmnop==';
      const result = getUrl({ a, b, cohort: [a, b] });
      const [pathname, search] = result.split('?');
      expect(pathname).toBe(`/trace/${encodeURIComponent(a)}...${encodeURIComponent(b)}`);
      expect(search).toContain(`cohort=${encodeURIComponent(a)}`);
      expect(search).toContain(`cohort=${encodeURIComponent(b)}`);
    });

    it('percent-encodes a single traceId containing / in the path segment', () => {
      const a = 'ABEiM0RVZneImaq7zN3u/w==';
      expect(getUrl({ cohort: [a] })).toBe(
        `/trace/${encodeURIComponent(a)}...?cohort=${encodeURIComponent(a)}`
      );
    });
  });
});
