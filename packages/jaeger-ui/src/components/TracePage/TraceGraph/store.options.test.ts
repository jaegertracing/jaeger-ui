// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { EColorBy, EDetailLevel, EGraphDirection, EGraphSpacing } from './options';
import { useSavedTraceGraphOptionsStore } from './store.options';

const STORAGE_KEY = 'jaeger.trace-graph.options';

async function loadFromStorage(state: unknown) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ state, version: 1 }));
  await useSavedTraceGraphOptionsStore.persist.rehydrate();
  return useSavedTraceGraphOptionsStore.getState();
}

describe('useSavedTraceGraphOptionsStore', () => {
  beforeEach(() => {
    localStorage.clear();
    useSavedTraceGraphOptionsStore.setState({}, true);
  });

  it('has no option until the user chooses one', async () => {
    localStorage.clear();
    await useSavedTraceGraphOptionsStore.persist.rehydrate();

    expect(useSavedTraceGraphOptionsStore.getState()).toEqual({});
  });

  it('writes a chosen option to localStorage', () => {
    useSavedTraceGraphOptionsStore.setState({ colorBy: EColorBy.Time });

    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).state).toEqual({ colorBy: 'time' });
  });

  it('loads the options that have valid values', async () => {
    const saved = {
      detailLevel: 'endpoint',
      splitByInstance: true,
      colorBy: 'selftime',
      spacing: 'comfortable',
    };

    expect(await loadFromStorage(saved)).toEqual({
      detailLevel: EDetailLevel.Endpoint,
      splitByInstance: true,
      colorBy: EColorBy.SelfTime,
      spacing: EGraphSpacing.Comfortable,
    });
  });

  it.each([
    [{ detailLevel: 'operation', splitByInstance: 'on', colorBy: 'red', spacing: 'dense' }, {}],
    [{ spacing: 'Compact' }, {}],
    [{ spacing: 0.12, colorBy: 'time' }, { colorBy: EColorBy.Time }],
    [{ detailLevel: 'span', splitByInstance: 1, colorBy: null }, { detailLevel: EDetailLevel.Span }],
    [{ colorBy: 'time', setOption: 'x', other: true }, { colorBy: EColorBy.Time }],
    ['service', {}],
    [null, {}],
  ])('ignores the invalid values of %j', async (saved, expected) => {
    expect(await loadFromStorage(saved)).toEqual(expected);
  });

  it.each([
    [{ showCallOrder: true }, { showCallOrder: true }],
    [{ showCallOrder: false }, { showCallOrder: false }],
    [{ showCallOrder: 'on' }, {}],
  ])('loads the call order option of %j as %j', async (saved, expected) => {
    expect(await loadFromStorage(saved)).toEqual(expected);
  });

  it.each([
    [{ direction: 'top-down' }, { direction: EGraphDirection.TopDown }],
    [{ direction: 'auto' }, { direction: EGraphDirection.Auto }],
    [{ direction: 'TB' }, {}],
  ])('loads the direction of %j as %j', async (saved, expected) => {
    expect(await loadFromStorage(saved)).toEqual(expected);
  });
});
