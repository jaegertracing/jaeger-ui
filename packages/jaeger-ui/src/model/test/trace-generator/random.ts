// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

/**
 * Returns a function that gives the next number of a sequence in [0, 1). The sequence depends
 * on the seed only, so a generated trace is the same on every run and on every machine, which
 * `Math.random` cannot promise.
 */
export function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  // The mulberry32 algorithm, which Tommy Ettinger placed in the public domain. Its 32 bits of
  // state are enough for test data.
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixedState = Math.imul(state ^ (state >>> 15), state | 1);
    mixedState ^= mixedState + Math.imul(mixedState ^ (mixedState >>> 7), mixedState | 61);
    return ((mixedState ^ (mixedState >>> 14)) >>> 0) / 0x100000000;
  };
}
