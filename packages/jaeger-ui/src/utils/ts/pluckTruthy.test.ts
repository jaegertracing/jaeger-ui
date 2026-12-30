// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import pluckTruthy from './pluckTruthy';

describe('pluckTruthy', () => {
  it('keeps truthy strings and removes null, undefined, false, empty string, and zero', () => {
    const values = ['first', null, 'second', undefined, false, '', 0, 'third'] as const;

    expect(pluckTruthy<string>(values)).toEqual(['first', 'second', 'third']);
  });

  it('keeps truthy numbers and removes zero', () => {
    expect(pluckTruthy<number>([0, 1, 2, 0, -3, 0])).toEqual([1, 2, -3]);
  });

  it('keeps truthy objects by reference and preserves their order', () => {
    const first = { id: 'first' };
    const second = { id: 'second' };

    const result = pluckTruthy([first, null, second, undefined, false]);

    expect(result).toEqual([first, second]);
    expect(result[0]).toBe(first);
    expect(result[1]).toBe(second);
  });

  it('returns a new array without mutating the input', () => {
    const values = ['a', 'b'];

    const result = pluckTruthy(values);

    expect(result).toEqual(['a', 'b']);
    expect(result).not.toBe(values);
    expect(values).toEqual(['a', 'b']);
  });

  it('returns an empty array for an empty input', () => {
    expect(pluckTruthy([])).toEqual([]);
  });

  it('returns an empty array when every value is falsy', () => {
    expect(pluckTruthy([null, undefined, false, '', 0])).toEqual([]);
  });
});
