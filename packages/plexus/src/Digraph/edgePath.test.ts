// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { getPathMidpoint, makePathD } from './edgePath';

// The midpoint is found on straight pieces that approximate each cubic, so a curved path is off by a
// small fraction of its length. Every path in these tests is about 100 units long.
const TOLERANCE = 0.5;

describe('makePathD', () => {
  it('writes the first point as a move and the rest as one curve command', () => {
    expect(
      makePathD([
        [0, 0],
        [10, 0],
        [20, 5],
        [30, 5],
      ])
    ).toBe('M 0 0 C 10 0 20 5 30 5');
  });
});

describe('getPathMidpoint', () => {
  it('returns the point at t = 0.5 of a symmetric cubic', () => {
    const [x, y] = getPathMidpoint([
      [0, 0],
      [0, 40],
      [80, 40],
      [80, 0],
    ]);
    expect(Math.abs(x - 40)).toBeLessThan(TOLERANCE);
    expect(Math.abs(y - 30)).toBeLessThan(TOLERANCE);
  });

  it('returns the point at half the length of a cubic whose control points are uneven', () => {
    // The cubic is the straight line from (0,0) to (100,0), and its point at t = 0.5 is (12.5,0).
    const [x, y] = getPathMidpoint([
      [0, 0],
      [0, 0],
      [0, 0],
      [100, 0],
    ]);
    expect(Math.abs(x - 50)).toBeLessThan(TOLERANCE);
    expect(Math.abs(y - 0)).toBeLessThan(TOLERANCE);
  });

  it('measures the length across the segments of a path with several cubics', () => {
    // A straight segment of 30 units followed by one of 70 units. The joint of the two segments is
    // (30,0), and the point at half of the 100 units is 20 units into the second segment.
    const [x, y] = getPathMidpoint([
      [0, 0],
      [10, 0],
      [20, 0],
      [30, 0],
      [30, 20],
      [30, 50],
      [30, 70],
    ]);
    expect(Math.abs(x - 30)).toBeLessThan(TOLERANCE);
    expect(Math.abs(y - 20)).toBeLessThan(TOLERANCE);
  });

  it('returns the far point of a self-loop, outside the node', () => {
    // The loop leaves and enters the right side of a node whose right edge is at x = 0.
    const nodeRight = 0;
    const [x, y] = getPathMidpoint([
      [nodeRight, -10],
      [20, -10],
      [40, -5],
      [40, 0],
      [40, 5],
      [20, 10],
      [nodeRight, 10],
    ]);
    expect(Math.abs(x - 40)).toBeLessThan(TOLERANCE);
    expect(Math.abs(y - 0)).toBeLessThan(TOLERANCE);
    expect(x).toBeGreaterThan(nodeRight);
  });

  it('returns the start of a path that has no length', () => {
    expect(
      getPathMidpoint([
        [7, 9],
        [7, 9],
        [7, 9],
        [7, 9],
      ])
    ).toEqual([7, 9]);
  });
});
