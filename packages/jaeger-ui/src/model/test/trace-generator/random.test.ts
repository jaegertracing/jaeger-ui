// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import { createRandom } from './random.ts';

const take = (random: () => number, count: number) => Array.from({ length: count }, () => random());

describe('createRandom', () => {
  it('gives the same sequence for the same seed and another sequence for another seed', () => {
    expect(take(createRandom(7), 5)).toEqual(take(createRandom(7), 5));
    expect(take(createRandom(7), 5)).not.toEqual(take(createRandom(8), 5));
  });

  it('gives numbers from 0 up to, and not including, 1 that are not all the same', () => {
    const numbers = take(createRandom(1), 1000);
    expect(numbers.every(number => number >= 0 && number < 1)).toBe(true);
    expect(new Set(numbers).size).toBeGreaterThan(990);
  });
});
