// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import cacheAs from './cacheAs';

describe('cacheAs', () => {
  it('returns the cached reference on subsequent calls with the same key', () => {
    const scope = cacheAs.makeScope();
    const first = { value: 1 };
    const second = { value: 2 };

    expect(scope('item-a', first)).toBe(first);
    expect(scope('item-a', second)).toBe(first);
  });

  it('stores distinct values for different keys', () => {
    const scope = cacheAs.makeScope();
    const first = { value: 1 };
    const second = { value: 2 };

    expect(scope('item-a', first)).toBe(first);
    expect(scope('item-b', second)).toBe(second);
    expect(scope('item-a', { value: 3 })).toBe(first);
    expect(scope('item-b', { value: 4 })).toBe(second);
  });

  it('isolates keys across separate scopes created by makeScope', () => {
    const scopeOne = cacheAs.makeScope();
    const scopeTwo = cacheAs.makeScope();
    const valueOne = { scope: 1 };
    const valueTwo = { scope: 2 };

    expect(scopeOne('shared-key', valueOne)).toBe(valueOne);
    expect(scopeTwo('shared-key', valueTwo)).toBe(valueTwo);
    expect(scopeOne('shared-key', { scope: 3 })).toBe(valueOne);
  });

  it('treats falsy cached values as misses and replaces them on the next call', () => {
    const scope = cacheAs.makeScope();
    const replacement = { value: 'non-empty' };

    expect(scope('falsy-key', 0)).toBe(0);
    expect(scope('falsy-key', replacement)).toBe(replacement);
    expect(scope('falsy-key', { value: 'other' })).toBe(replacement);
  });

  it('supports caching directly on the default scope', () => {
    const key = `default-scope-${Date.now()}`;
    const initial = { ok: true };

    expect(cacheAs(key, initial)).toBe(initial);
    expect(cacheAs(key, { ok: false })).toBe(initial);
  });
});
