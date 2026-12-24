// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useMemo } from 'react';
import { useLocation } from 'react-router-dom';

import { DEFAULT_TRACE_GRAPH_OPTIONS, type TTraceGraphOptions } from './options';
import { useSavedTraceGraphOptionsStore } from './store.options';
import { resolveSetting } from '../useLayoutSettings';
import { parseTraceGraphOptionsFromUrl, stringifyTraceGraphOptions } from '../url/graphOptions';
import { useUrlParamsWriter } from '../url/useUrlParamsWriter';

export type TSetTraceGraphOption = <K extends keyof TTraceGraphOptions>(
  name: K,
  value: TTraceGraphOptions[K]
) => void;

// The value of each option comes from the URL, else from `heuristics`, else from the saved options (RFC
// 0007). setOption writes the value to the URL, also when it equals the default, and saves nothing.
// saveUrlOptions saves every option that the URL sets, and no value that comes from `heuristics`: one
// action for all options would otherwise save the heuristic level for a user who changed another option.
export function useTraceGraphOptions(heuristics: Partial<TTraceGraphOptions>): {
  options: TTraceGraphOptions;
  setOption: TSetTraceGraphOption;
  // Whether the URL sets an option to a value other than its saved value, or other than its default when
  // no value is saved.
  urlOverridesSavedOptions: boolean;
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
  const resolvedOptions = {
    detailLevel: resolveOption('detailLevel'),
    splitByInstance: resolveOption('splitByInstance'),
    colorBy: resolveOption('colorBy'),
    spacing: resolveOption('spacing'),
  };
  const detailLevel = resolvedOptions.detailLevel.value;
  const splitByInstance = resolvedOptions.splitByInstance.value;
  const colorBy = resolvedOptions.colorBy.value;
  const spacing = resolvedOptions.spacing.value;
  const options = useMemo(
    () => ({ detailLevel, splitByInstance, colorBy, spacing }),
    [detailLevel, splitByInstance, colorBy, spacing]
  );

  const setOption: TSetTraceGraphOption = useCallback(
    (name, value) => writeUrlParams(stringifyTraceGraphOptions({ [name]: value })),
    [writeUrlParams]
  );

  const urlOverridesSavedOptions = Object.values(resolvedOptions).some(
    option => option.source === 'url' && option.isOverridden
  );
  const saveUrlOptions = () => useSavedTraceGraphOptionsStore.setState(urlOptions);

  return { options, setOption, urlOverridesSavedOptions, saveUrlOptions };
}
