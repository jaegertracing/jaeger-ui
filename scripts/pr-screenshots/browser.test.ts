// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';

import { clipAroundRects } from './browser.ts';

describe('clipAroundRects', () => {
  const viewport = { width: 1440, height: 900 };

  it('holds every rectangle, grown by the margin', () => {
    const rects = [
      { x: 100, y: 200, width: 300, height: 50 },
      { x: 350, y: 120, width: 150, height: 40 },
    ];
    expect(clipAroundRects(rects, 40, viewport)).toEqual({ x: 60, y: 80, width: 480, height: 210 });
  });

  it('widens a rectangle with fractional edges to whole pixels', () => {
    const rects = [{ x: 10.5, y: 20.25, width: 99.75, height: 30.5 }];
    expect(clipAroundRects(rects, 0, viewport)).toEqual({ x: 10, y: 20, width: 101, height: 31 });
  });

  it('cuts the rectangle at the edges of the viewport', () => {
    const rects = [{ x: -20, y: 880, width: 1500, height: 100 }];
    expect(clipAroundRects(rects, 40, viewport)).toEqual({ x: 0, y: 840, width: 1440, height: 60 });
  });
});
