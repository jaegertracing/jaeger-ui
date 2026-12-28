// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import cacheAs from './cacheAs';

describe('cacheAs', () => {
  it('caches and returns the first truthy value for a key in a scope', () => {
    const scope = cacheAs.makeScope();
    const first = { label: 'first' };
    const second = { label: 'second' };

    expect(scope('node-renderer', first)).toBe(first);
    expect(scope('node-renderer', second)).toBe(first);
  });

  it('stores distinct keys independently within the same scope', () => {
    const scope = cacheAs.makeScope();
    const a = { id: 'a' };
    const b = { id: 'b' };

    expect(scope('key-a', a)).toBe(a);
    expect(scope('key-b', b)).toBe(b);
    expect(scope('key-a', { id: 'other' })).toBe(a);
    expect(scope('key-b', { id: 'other' })).toBe(b);
  });

  it('replaces falsy cached values on subsequent calls', () => {
    const scope = cacheAs.makeScope();
    const fallback = { valid: true };

    expect(scope('falsy-zero', 0)).toBe(0);
    expect(scope('falsy-zero', fallback)).toBe(fallback);
    expect(scope('falsy-zero', { valid: false })).toBe(fallback);

    expect(scope('falsy-empty', '')).toBe('');
    expect(scope('falsy-empty', 'populated')).toBe('populated');
  });

  it('isolates scopes created by makeScope from each other and the default scope', () => {
    const scopeA = cacheAs.makeScope();
    const scopeB = cacheAs.makeScope();
    const valDefault = { from: 'default' };
    const valA = { from: 'scopeA' };
    const valB = { from: 'scopeB' };

    expect(cacheAs('isolated-scope-test-key', valDefault)).toBe(valDefault);
    expect(scopeA('isolated-scope-test-key', valA)).toBe(valA);
    expect(scopeB('isolated-scope-test-key', valB)).toBe(valB);

    expect(cacheAs('isolated-scope-test-key', { from: 'ignored' })).toBe(valDefault);
    expect(scopeA('isolated-scope-test-key', { from: 'ignored' })).toBe(valA);
    expect(scopeB('isolated-scope-test-key', { from: 'ignored' })).toBe(valB);
  });
});
