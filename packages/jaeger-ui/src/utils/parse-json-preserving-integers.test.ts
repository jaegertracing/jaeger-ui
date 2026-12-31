// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { parseJsonPreservingLargeIntegers } from './parse-json-preserving-integers';

const LARGE_ID = '1187654321098765433';
const ROUNDED_ID = String(JSON.parse(LARGE_ID));

describe('parseJsonPreservingLargeIntegers', () => {
  it('keeps integers above 2^53 - 1 as the original decimal string', () => {
    expect(ROUNDED_ID).not.toBe(LARGE_ID);
    expect(parseJsonPreservingLargeIntegers(`{"message_id":${LARGE_ID}}`)).toEqual({
      message_id: LARGE_ID,
    });
  });

  it('keeps Number.MAX_SAFE_INTEGER as a number', () => {
    const n = Number.MAX_SAFE_INTEGER;
    expect(parseJsonPreservingLargeIntegers(`{"n":${n}}`)).toEqual({ n });
  });

  it('quotes Number.MAX_SAFE_INTEGER + 1', () => {
    const literal = '9007199254740992';
    expect(parseJsonPreservingLargeIntegers(`[${literal}]`)).toEqual([literal]);
  });

  it('keeps large negative integers as strings', () => {
    const literal = '-1187654321098765433';
    expect(parseJsonPreservingLargeIntegers(`{"id":${literal}}`)).toEqual({ id: literal });
  });

  it('does not rewrite integers that appear inside JSON strings', () => {
    const json = `{"id":"${LARGE_ID}"}`;
    expect(parseJsonPreservingLargeIntegers(json)).toEqual({ id: LARGE_ID });
  });

  it('leaves floats and scientific notation as numbers', () => {
    expect(parseJsonPreservingLargeIntegers('{"a":1.5,"b":1e3}')).toEqual({ a: 1.5, b: 1000 });
  });

  it('walks nested objects and arrays', () => {
    const json = `{"body":{"ids":[${LARGE_ID},1]}}`;
    expect(parseJsonPreservingLargeIntegers(json)).toEqual({
      body: { ids: [LARGE_ID, 1] },
    });
  });

  it('throws on invalid JSON, same as JSON.parse', () => {
    expect(() => parseJsonPreservingLargeIntegers('{not json')).toThrow();
  });
});
