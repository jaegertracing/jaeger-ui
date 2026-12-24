// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import storage from '../../../utils/storage';
import { EColorBy, EDetailLevel, EGraphSpacing, enumValueOf, type TTraceGraphOptions } from './options';

// Storage is untrusted input, so only an option with a valid value is copied.
function readSavedOptions(value: unknown): Partial<TTraceGraphOptions> {
  if (!value || typeof value !== 'object') return {};
  const storedOptions = value as Record<keyof TTraceGraphOptions, unknown>;
  const options: Partial<TTraceGraphOptions> = {};
  const detailLevel = enumValueOf(EDetailLevel, storedOptions.detailLevel);
  const colorBy = enumValueOf(EColorBy, storedOptions.colorBy);
  const spacing = enumValueOf(EGraphSpacing, storedOptions.spacing);
  if (detailLevel !== undefined) options.detailLevel = detailLevel;
  if (typeof storedOptions.splitByInstance === 'boolean') {
    options.splitByInstance = storedOptions.splitByInstance;
  }
  if (colorBy !== undefined) options.colorBy = colorBy;
  if (spacing !== undefined) options.spacing = spacing;
  return options;
}

// The options that the user saved, as kept in localStorage. An option is absent until the user saves it,
// so that a later change of its default reaches a user who never saved it.
export const useSavedTraceGraphOptionsStore = create<Partial<TTraceGraphOptions>>()(
  persist(() => ({}), {
    name: 'jaeger.trace-graph.options',
    version: 1,
    storage: createJSONStorage(() => storage),
    merge: persisted => readSavedOptions(persisted),
  })
);
