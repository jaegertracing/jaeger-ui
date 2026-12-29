// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useState } from 'react';
import { useLocation } from 'react-router-dom';

import { DEFAULT_TRACE_GRAPH_OPTIONS, type TTraceGraphOptions } from './options';
import { useSavedTraceGraphOptionsStore } from './store.options';
import { resolveSetting } from '../resolveSetting';
import { parseTraceGraphOptionsFromUrl, stringifyTraceGraphOptions } from '../url/graphOptions';
import { useUrlParamsWriter } from '../url/useUrlParamsWriter';

// The option names are the keys of the defaults, so that adding an option needs no change in the hook.
const OPTION_NAMES = Object.keys(DEFAULT_TRACE_GRAPH_OPTIONS) as Array<keyof TTraceGraphOptions>;

function areOptionsEqual(left: TTraceGraphOptions, right: TTraceGraphOptions): boolean {
  return OPTION_NAMES.every(name => left[name] === right[name]);
}

export type TSetTraceGraphOption = <K extends keyof TTraceGraphOptions>(
  name: K,
  value: TTraceGraphOptions[K]
) => void;

// Each option comes from the URL, else from `heuristics`, else from the saved options or their defaults (RFC
// 0007). saveUrlOptions saves only the options that the URL sets, so that a heuristic value does not become
// the user's default.
export function useTraceGraphOptions(heuristics: Partial<TTraceGraphOptions>): {
  options: TTraceGraphOptions;
  setOption: TSetTraceGraphOption;
  // Whether the URL sets an option to a value other than its saved value, or other than its default when
  // no value is saved.
  urlOverridesUserDefaults: boolean;
  saveUrlOptions: () => void;
} {
  const location = useLocation();
  const writeUrlParams = useUrlParamsWriter(location);
  const savedOptions = useSavedTraceGraphOptionsStore();
  const urlOptions = parseTraceGraphOptionsFromUrl(location.search);

  const resolveOption = <K extends keyof TTraceGraphOptions>(name: K) =>
    resolveSetting<TTraceGraphOptions[K]>(
      urlOptions[name],
      heuristics[name],
      savedOptions[name] ?? DEFAULT_TRACE_GRAPH_OPTIONS[name]
    );
  const resolutions = Object.fromEntries(OPTION_NAMES.map(name => [name, resolveOption(name)])) as {
    [K in keyof TTraceGraphOptions]: ReturnType<typeof resolveOption<K>>;
  };
  const values = Object.fromEntries(
    OPTION_NAMES.map(name => [name, resolutions[name].value])
  ) as TTraceGraphOptions;
  // Keep the previous object while no option changes, so that callers can compare options by reference.
  const [previousOptions, setPreviousOptions] = useState(values);
  const options = areOptionsEqual(previousOptions, values) ? previousOptions : values;
  if (options !== previousOptions) {
    setPreviousOptions(options);
  }

  const setOption: TSetTraceGraphOption = useCallback(
    (name, value) => writeUrlParams(stringifyTraceGraphOptions({ [name]: value })),
    [writeUrlParams]
  );

  const urlOverridesUserDefaults = Object.values(resolutions).some(
    option => option.source === 'url' && option.isOverridden
  );
  const saveUrlOptions = () => {
    // setState() writes every option of the store, so without this call it would overwrite the options that
    // another tab saved after this page loaded.
    useSavedTraceGraphOptionsStore.persist.rehydrate();
    useSavedTraceGraphOptionsStore.setState(urlOptions);
  };

  return { options, setOption, urlOverridesUserDefaults, saveUrlOptions };
}
