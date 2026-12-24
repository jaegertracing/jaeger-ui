// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { colorOfToken, nodeFill } from './nodeFill';
import { EColorBy } from './options';

const errorColorAtOpacity = colorOfToken('--feedback-error');

describe('nodeFill', () => {
  it('fills by service with the palette token of the service', () => {
    expect(nodeFill(EColorBy.Service, 'frontend', 50, 50, errorColorAtOpacity)).toMatch(
      /^color-mix\(in srgb, var\(--span-color-\d+\) 80%, transparent\)$/
    );
    expect(nodeFill(EColorBy.Service, 'frontend', 50, 50, errorColorAtOpacity)).toBe(
      nodeFill(EColorBy.Service, 'frontend', 1, 2, errorColorAtOpacity)
    );
  });

  it.each([
    [5, 25],
    [20, 100],
    [60, 100],
    [0, 0],
  ])('fills by time: %d%% of the trace is %d%% of the error token', (percentOfTrace, share) => {
    expect(nodeFill(EColorBy.Time, 'frontend', percentOfTrace, 50, errorColorAtOpacity)).toBe(
      `color-mix(in srgb, var(--feedback-error) ${share}%, transparent)`
    );
  });

  it.each([
    [48, 48],
    [100, 100],
    [130, 100],
    [-5, 0],
  ])('fills by self time: %d%% of the node is %d%% of the error token', (percentSelfTime, share) => {
    expect(nodeFill(EColorBy.SelfTime, 'frontend', 50, percentSelfTime, errorColorAtOpacity)).toBe(
      `color-mix(in srgb, var(--feedback-error) ${share}%, transparent)`
    );
  });

  it('fills by time and by self time with the color of the caller', () => {
    const redAtOpacity = (opacity: number) => `rgba(255, 0, 0, ${opacity})`;

    expect(nodeFill(EColorBy.Time, 'frontend', 5, 50, redAtOpacity)).toBe('rgba(255, 0, 0, 0.25)');
    expect(nodeFill(EColorBy.SelfTime, 'frontend', 5, 50, redAtOpacity)).toBe('rgba(255, 0, 0, 0.5)');
  });
});
