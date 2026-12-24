// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { useCallback } from 'react';
import { useNavigate, type Location } from 'react-router-dom';

// The returned function sets the given parameters in the URL of the page. It keeps the other parameters,
// the hash and the router state, and it adds no entry to the browser history.
export function useUrlParamsWriter(location: Location): (params: Record<string, string>) => void {
  const navigate = useNavigate();
  return useCallback(
    (params: Record<string, string>) => {
      const searchParams = new URLSearchParams(location.search ?? '');
      Object.entries(params).forEach(([name, value]) => searchParams.set(name, value));
      navigate(
        { pathname: location.pathname, search: `?${searchParams.toString()}`, hash: location.hash },
        { replace: true, state: location.state }
      );
    },
    [location.pathname, location.search, location.hash, location.state, navigate]
  );
}
