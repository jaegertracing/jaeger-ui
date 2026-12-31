// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { nodeFill } from './nodeFill';
import { EColorBy } from './options';

describe('nodeFill', () => {
  it('fills by service with the palette token of the service', () => {
    expect(nodeFill(EColorBy.Service, 'frontend', 50, 50, 'red')).toMatch(
      /^color-mix\(in srgb, var\(--span-color-\d+\) 80%, transparent\)$/
    );
    expect(nodeFill(EColorBy.Service, 'frontend', 50, 50, 'red')).toBe(
      nodeFill(EColorBy.Service, 'frontend', 1, 2, 'red')
    );
  });

  it.each([
    [5, 25],
    [20, 100],
    [60, 100],
    [0, 0],
  ])('fills by time: %d%% of the trace is %d%% of the time color', (percentOfTrace, share) => {
    expect(nodeFill(EColorBy.Time, 'frontend', percentOfTrace, 50, 'red')).toBe(
      `color-mix(in srgb, red ${share}%, transparent)`
    );
  });

  it.each([
    [48, 48],
    [100, 100],
    [130, 100],
    [-5, 0],
  ])('fills by self time: %d%% of the node is %d%% of the time color', (percentSelfTime, share) => {
    expect(nodeFill(EColorBy.SelfTime, 'frontend', 50, percentSelfTime, 'red')).toBe(
      `color-mix(in srgb, red ${share}%, transparent)`
    );
  });
});
