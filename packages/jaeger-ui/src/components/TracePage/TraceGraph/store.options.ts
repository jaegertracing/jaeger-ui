// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import storage from '../../../utils/storage';
import { collectTraceGraphOptions, type TTraceGraphOptions } from './options';
import { TRACE_GRAPH_OPTION_URL_CODECS } from '../url/graphOptions';

// Storage is untrusted input, so only an option with a valid value is copied. A stored value is valid
// when writing it as a URL value and parsing that URL value gives the stored value again.
function readSavedOptions(value: unknown): Partial<TTraceGraphOptions> {
  if (!value || typeof value !== 'object') return {};
  const storedOptions = value as TTraceGraphOptions;
  return collectTraceGraphOptions(name => {
    const codec = TRACE_GRAPH_OPTION_URL_CODECS[name];
    const storedValue = storedOptions[name];
    return codec.parse(codec.stringify(storedValue)) === storedValue ? storedValue : undefined;
  });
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
