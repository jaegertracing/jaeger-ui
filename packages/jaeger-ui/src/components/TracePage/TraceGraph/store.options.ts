// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import storage from '../../../utils/storage';
import { pickValidOptions, type TTraceGraphOptions } from './options';

function readSavedOptions(value: unknown): Partial<TTraceGraphOptions> {
  if (!value || typeof value !== 'object') return {};
  return pickValidOptions(value as Record<keyof TTraceGraphOptions, unknown>);
}

// The options that the user saved, as kept in localStorage. An option is absent until the user saves it,
// so that a later change of its default reaches a user who never saved it.
export const useSavedTraceGraphOptionsStore = create<Partial<TTraceGraphOptions>>()(
  persist(() => ({}), {
    name: 'jaeger.trace-graph.options',
    version: 1,
    storage: createJSONStorage(() => storage),
    merge: persistedOptions => readSavedOptions(persistedOptions),
  })
);
