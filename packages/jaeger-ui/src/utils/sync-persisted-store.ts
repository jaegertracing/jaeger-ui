// Copyright (c) 2027 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import type { Mutate, StoreApi } from 'zustand';

import storage from './storage';

type PersistedStore<T, TSaved> = Mutate<StoreApi<T>, [['zustand/persist', TSaved]]>;

type SyncCallbacks<T> = {
  // The store was loaded, by its first hydration or by a direct call of `persist.rehydrate()`.
  onLoad?: (saved: T) => void;
  // The store was read again because another tab has changed the stored preferences.
  onRefresh?: (saved: T, previous: T) => void;
};

// Keeps a persisted preference store in step with the other tabs that save to the same key.
//
// The persist middleware writes the whole state of the store, so a tab that loaded its preferences
// earlier would overwrite what another tab has saved since. Here each `setState` that merges first reads
// the latest stored preferences and then changes only the fields that it was given. A `setState` with
// `replace: true` skips that read and replaces the whole state. The store also reads the preferences
// again when another tab changes them and when the window gets the focus.
//
// Call it before the store hydrates. The store must keep its preferences in localStorage as JSON, migrate them
// synchronously, and be written through `store.setState`, because the `set` that a store creator
// receives bypasses the merge. localStorage has no transactions, so two tabs that write at the same
// instant can still overwrite each other.
//
// Returns the refresh, for a writer that computes its value from other preferences.
export default function syncPersistedStore<T, TSaved>(
  store: PersistedStore<T, TSaved>,
  { onLoad, onRefresh }: SyncCallbacks<T> = {}
): () => void {
  // The middleware leaves out `persist` when the browser gives it no storage.
  const { name, storage: persistStorage } = store.persist?.getOptions() ?? {};
  if (!name || !persistStorage) return () => {};

  let refreshingFrom: { state: T } | null = null;
  // The stored text that this tab last read or successfully wrote. A write that fails leaves it as it
  // was, so the choice that could not be saved stays in memory until another tab changes the text.
  let lastStoredText: string | null = null;

  store.persist.setOptions({
    storage: {
      ...persistStorage,
      getItem: key => {
        lastStoredText = storage.getItem(key);
        return persistStorage.getItem(key);
      },
      // Preferences that a newer release stored are never replaced. Migrating them back would lose fields,
      // and this tab and a tab of that release would rewrite each other's value without end.
      setItem: (key, value) => {
        const stored = storage.getJSON<{ version?: number } | null>(key);
        if ((stored?.version ?? 0) > (value.version ?? 0)) return;
        persistStorage.setItem(key, value);
        const serializedValue = JSON.stringify(value);
        if (storage.getItem(key) === serializedValue) lastStoredText = serializedValue;
      },
    },
  });

  store.persist.onFinishHydration(saved => {
    if (refreshingFrom) {
      onRefresh?.(saved, refreshingFrom.state);
    } else {
      onLoad?.(saved);
    }
  });

  const refresh = () => {
    // A subscriber that saves during a refresh works on the state that was just read.
    if (refreshingFrom || storage.getItem(name) === lastStoredText) return;
    refreshingFrom = { state: store.getState() };
    try {
      void store.persist.rehydrate();
    } finally {
      refreshingFrom = null;
    }
  };

  const save = store.setState;
  store.setState = ((partial: T | Partial<T>, replace?: boolean) => {
    if (replace) {
      save(partial as T, true);
    } else {
      refresh();
      save(partial);
    }
  }) as typeof store.setState;

  window.addEventListener('storage', event => {
    // The key is null when the whole storage was cleared.
    if (event.key === name || event.key === null) refresh();
  });
  window.addEventListener('focus', refresh);

  return refresh;
}
