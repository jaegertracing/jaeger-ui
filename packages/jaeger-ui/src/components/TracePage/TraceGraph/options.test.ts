// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { EGraphDirection, layoutDirectionOf } from './options';

describe('layoutDirectionOf', () => {
  it.each([
    [EGraphDirection.Auto, false, EGraphDirection.LeftToRight],
    [EGraphDirection.Auto, true, EGraphDirection.TopDown],
    [EGraphDirection.LeftToRight, false, EGraphDirection.LeftToRight],
    [EGraphDirection.LeftToRight, true, EGraphDirection.LeftToRight],
    [EGraphDirection.TopDown, false, EGraphDirection.TopDown],
    [EGraphDirection.TopDown, true, EGraphDirection.TopDown],
  ])('for the direction %s and a combined graph: %s, returns %s', (direction, isCombinedGraph, expected) => {
    expect(layoutDirectionOf(direction, isCombinedGraph)).toBe(expected);
  });
});
