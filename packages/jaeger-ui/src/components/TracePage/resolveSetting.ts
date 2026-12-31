// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

export type ResolvedSetting<T> = {
  value: T;
  source: 'url' | 'heuristic' | 'localstorage';
  isOverridden: boolean;
};

export function resolveSetting<T>(
  url: T | null | undefined,
  heuristic: T | null | undefined,
  savedDefault: T
): ResolvedSetting<T> {
  const value = url ?? heuristic ?? savedDefault;
  return {
    value,
    source: url != null ? 'url' : heuristic != null ? 'heuristic' : 'localstorage',
    isOverridden: value !== savedDefault,
  };
}
