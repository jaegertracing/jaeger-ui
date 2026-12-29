// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { useCallback } from 'react';
import { useNavigate, type Location } from 'react-router-dom';

// On a large trace the user can change a second setting before the page renders the first change. A query
// built from the rendered location alone would then drop the first change, so this map holds the last query
// written from each location. Every navigation renders a new location object, so no query reaches another page.
const writtenSearchByLocation = new WeakMap<Location, string>();

// The returned function sets the given parameters in the URL of the page. It keeps the other parameters,
// the hash and the router state, and it adds no entry to the browser history.
export function useUrlParamsWriter(location: Location): (params: Record<string, string>) => void {
  const navigate = useNavigate();
  return useCallback(
    (params: Record<string, string>) => {
      const searchParams = new URLSearchParams(
        writtenSearchByLocation.get(location) ?? location.search ?? ''
      );
      Object.entries(params).forEach(([name, value]) => searchParams.set(name, value));
      const search = `?${searchParams.toString()}`;
      writtenSearchByLocation.set(location, search);
      navigate(
        { pathname: location.pathname, search, hash: location.hash },
        { replace: true, state: location.state }
      );
    },
    [location, navigate]
  );
}
