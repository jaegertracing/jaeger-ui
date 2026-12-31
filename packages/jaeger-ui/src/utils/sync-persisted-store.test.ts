// Copyright (c) 2027 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import storage from './storage';
import syncPersistedStore from './sync-persisted-store';

type Prefs = { color?: string; size?: number };

const KEY = 'test.prefs';

function createPrefsStore() {
  const store = create<Prefs>()(
    persist(() => ({}), {
      name: KEY,
      version: 1,
      storage: createJSONStorage(() => storage),
      skipHydration: true,
      migrate: persisted => persisted as Prefs,
      merge: (persisted, current) => (persisted as Prefs | undefined) ?? current,
    })
  );
  const onLoad = vi.fn();
  const onRefresh = vi.fn();
  syncPersistedStore(store, { onLoad, onRefresh });
  void store.persist.rehydrate();
  return { store, onLoad, onRefresh };
}

const saveInAnotherTab = (state: Prefs, version = 1) =>
  localStorage.setItem(KEY, JSON.stringify({ state, version }));
const readStored = () => JSON.parse(localStorage.getItem(KEY)!);
const dispatchStorage = (key: string | null) => window.dispatchEvent(new StorageEvent('storage', { key }));

describe('syncPersistedStore', () => {
  let addListener: MockInstance<typeof window.addEventListener>;

  beforeEach(() => {
    localStorage.clear();
    addListener = vi.spyOn(window, 'addEventListener');
  });

  afterEach(() => {
    addListener.mock.calls.forEach(([type, listener]) => window.removeEventListener(type, listener));
    vi.restoreAllMocks();
  });

  it('keeps what another tab saved when a stale tab saves a different field', () => {
    const { store } = createPrefsStore();
    saveInAnotherTab({ color: 'red', size: 1 });

    store.setState({ size: 2 });

    expect(readStored().state).toEqual({ color: 'red', size: 2 });
    expect(store.getState()).toEqual({ color: 'red', size: 2 });
  });

  it('saves a value that the stale tab already held but another tab has changed', () => {
    const { store } = createPrefsStore();
    store.setState({ color: 'blue' });
    saveInAnotherTab({ color: 'red' });

    store.setState({ color: 'blue' });

    expect(readStored().state).toEqual({ color: 'blue' });
  });

  it('gives an updater function the latest saved preferences', () => {
    const { store } = createPrefsStore();
    saveInAnotherTab({ size: 5 });

    store.setState(prefs => ({ size: (prefs.size ?? 0) + 1 }));

    expect(readStored().state).toEqual({ size: 6 });
  });

  it('replaces the whole state when asked to', () => {
    const { store } = createPrefsStore();
    saveInAnotherTab({ color: 'red' });

    store.setState({ size: 2 }, true);

    expect(readStored().state).toEqual({ size: 2 });
  });

  it.each([
    ['a storage event', () => dispatchStorage(KEY)],
    ['window focus', () => window.dispatchEvent(new Event('focus'))],
  ])('refreshes on %s and reports the previous preferences', (_, trigger) => {
    const { store, onLoad, onRefresh } = createPrefsStore();
    store.setState({ size: 1 });
    onLoad.mockClear();
    onRefresh.mockClear();
    saveInAnotherTab({ size: 3 });

    trigger();

    expect(store.getState()).toEqual({ size: 3 });
    expect(onRefresh).toHaveBeenCalledExactlyOnceWith({ size: 3 }, { size: 1 });
    expect(onLoad).not.toHaveBeenCalled();
  });

  it('ignores storage events of other keys', () => {
    const { store } = createPrefsStore();
    saveInAnotherTab({ size: 3 });

    dispatchStorage('another.key');

    expect(store.getState()).toEqual({});
  });

  it('reports a direct rehydration as a load', () => {
    const { store, onLoad, onRefresh } = createPrefsStore();
    window.dispatchEvent(new Event('focus'));
    onLoad.mockClear();
    onRefresh.mockClear();

    void store.persist.rehydrate();

    expect(onLoad).toHaveBeenCalledOnce();
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('keeps the preferences in memory when storage is empty', () => {
    const { store } = createPrefsStore();
    store.setState({ size: 1 });
    localStorage.clear();

    window.dispatchEvent(new Event('focus'));

    expect(store.getState()).toEqual({ size: 1 });
  });

  it('does not migrate preferences of a newer release back on a refresh', () => {
    const { store } = createPrefsStore();
    saveInAnotherTab({ size: 3 }, 2);
    const stored = localStorage.getItem(KEY);

    dispatchStorage(KEY);

    expect(localStorage.getItem(KEY)).toBe(stored);
    expect(store.getState()).toEqual({ size: 3 });
  });

  it('never writes over preferences of a newer release and keeps local choices in memory', () => {
    saveInAnotherTab({ size: 3 }, 2);
    const stored = localStorage.getItem(KEY);
    const { store } = createPrefsStore();
    expect(localStorage.getItem(KEY)).toBe(stored);

    store.setState({ color: 'red' });
    window.dispatchEvent(new Event('focus'));

    expect(localStorage.getItem(KEY)).toBe(stored);
    expect(store.getState()).toEqual({ size: 3, color: 'red' });
  });

  it('keeps an earlier choice in memory when storage is full', () => {
    const { store } = createPrefsStore();
    store.setState({ color: 'blue' });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });

    store.setState({ color: 'red' });
    store.setState({ size: 2 });
    window.dispatchEvent(new Event('focus'));

    expect(store.getState()).toEqual({ color: 'red', size: 2 });
  });

  it('reads a change that another tab made while the store was hydrating', () => {
    const { store } = createPrefsStore();
    saveInAnotherTab({ color: 'red' });
    const unsubscribe = store.subscribe(() => saveInAnotherTab({ color: 'green' }));
    dispatchStorage(KEY);
    unsubscribe();
    expect(store.getState()).toEqual({ color: 'red' });

    dispatchStorage(KEY);

    expect(store.getState()).toEqual({ color: 'green' });
  });

  it('reads the preferences of another tab after a replacement could not be saved', () => {
    const { store } = createPrefsStore();
    saveInAnotherTab({ color: 'red' });
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    store.setState({ size: 2 }, true);
    setItem.mockRestore();

    dispatchStorage(KEY);

    expect(store.getState()).toEqual({ color: 'red' });
  });

  it('reads preferences that are saved again after the storage was cleared', () => {
    const { store } = createPrefsStore();
    store.setState({ color: 'red' });
    const stored = localStorage.getItem(KEY)!;
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    store.setState({ color: 'blue' });
    setItem.mockRestore();
    localStorage.clear();
    dispatchStorage(null);
    expect(store.getState()).toEqual({ color: 'blue' });

    localStorage.setItem(KEY, stored);
    dispatchStorage(KEY);

    expect(store.getState()).toEqual({ color: 'red' });
  });

  it('reports a refresh in full when a subscriber saves during it', () => {
    const { store, onRefresh } = createPrefsStore();
    onRefresh.mockClear();
    store.subscribe(prefs => {
      if (prefs.color === 'red' && prefs.size === undefined) store.setState({ size: 2 });
    });
    saveInAnotherTab({ color: 'red' });

    dispatchStorage(KEY);

    expect(readStored().state).toEqual({ color: 'red', size: 2 });
    expect(onRefresh).toHaveBeenCalledExactlyOnceWith({ color: 'red', size: 2 }, {});
  });

  it('leaves a store that has no storage as it is', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store = create<Prefs>()(
      persist(() => ({}), {
        name: KEY,
        storage: createJSONStorage(() => {
          throw new Error('SecurityError');
        }),
      })
    );

    syncPersistedStore(store)();
    store.setState({ size: 1 });

    expect(store.getState()).toEqual({ size: 1 });
  });

  it('works without callbacks', () => {
    const store = create<Prefs>()(persist(() => ({}), { name: KEY }));
    syncPersistedStore(store);
    saveInAnotherTab({ size: 3 }, 0);

    dispatchStorage(KEY);
    void store.persist.rehydrate();

    expect(store.getState()).toEqual({ size: 3 });
  });
});
