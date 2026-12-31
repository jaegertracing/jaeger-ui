// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { EColorBy, EDetailLevel, EGraphDirection, EGraphSpacing } from './options';
import { useSavedTraceGraphOptionsStore } from './store.options';

async function loadFromStorage(state: unknown) {
  // A load that fails keeps the options as they are, so they start with a value that is not in storage.
  useSavedTraceGraphOptionsStore.setState({ detailLevel: EDetailLevel.Span }, true);
  localStorage.setItem('jaeger.trace-graph.options', JSON.stringify({ state, version: 1 }));
  await useSavedTraceGraphOptionsStore.persist.rehydrate();
  return useSavedTraceGraphOptionsStore.getState();
}

describe('useSavedTraceGraphOptionsStore', () => {
  it('has no option until the user saves one', () => {
    expect(useSavedTraceGraphOptionsStore.getInitialState()).toEqual({});
  });

  it('reads the saved options when the store is created', async () => {
    localStorage.setItem(
      'jaeger.trace-graph.options',
      JSON.stringify({ state: { colorBy: 'time' }, version: 1 })
    );
    // A fresh module creates another store.
    vi.resetModules();
    const { useSavedTraceGraphOptionsStore: createdStore } = await import('./store.options');

    expect(createdStore.getState()).toEqual({ colorBy: EColorBy.Time });
  });

  it('loads the options that have valid values', async () => {
    const saved = {
      detailLevel: 'endpoint',
      splitByInstance: true,
      colorBy: 'selftime',
      showCallOrder: true,
      direction: 'top-down',
      spacing: 'comfortable',
    };

    expect(await loadFromStorage(saved)).toEqual({
      detailLevel: EDetailLevel.Endpoint,
      splitByInstance: true,
      colorBy: EColorBy.SelfTime,
      showCallOrder: true,
      direction: EGraphDirection.TopDown,
      spacing: EGraphSpacing.Comfortable,
    });
  });

  it.each([
    [{ detailLevel: 'operation', splitByInstance: 'on', colorBy: 'red', spacing: 'dense' }, {}],
    [{ showCallOrder: 'on', direction: 'TB' }, {}],
    [{ colorBy: 'time', other: true }, { colorBy: EColorBy.Time }],
    ['service', {}],
    [null, {}],
  ])('ignores the invalid values of %j', async (saved, expected) => {
    expect(await loadFromStorage(saved)).toEqual(expected);
  });
});
