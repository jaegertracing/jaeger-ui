// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { useTraceTimelineStore } from './store';
import { IOtelTrace } from '../../../types/otel';
import updateUiFind from '../../../utils/update-ui-find';

/**
 * useFocusSpan returns the function that takes the timeline to one span of the trace: it puts the
 * span ID in the search of the URL, expands the ancestors of the span, opens its detail and
 * scrolls to it.
 *
 * The returned function keeps its identity between renders, because the row renderers of the
 * timeline depend on it and a new function would draw every row again on each change of the URL.
 */
export default function useFocusSpan(trace: IOtelTrace): (spanID: string) => void {
  const location = useLocation();
  const navigate = useNavigate();
  const focusUiFindMatches = useTraceTimelineStore(s => s.focusUiFindMatches);
  const detailPanelMode = useTraceTimelineStore(s => s.detailPanelMode);

  const focusInputsRef = useRef({ trace, location, navigate, focusUiFindMatches, detailPanelMode });
  useLayoutEffect(() => {
    focusInputsRef.current = { trace, location, navigate, focusUiFindMatches, detailPanelMode };
  });

  return useCallback((spanID: string) => {
    const focusInputs = focusInputsRef.current;
    updateUiFind({ location: focusInputs.location, navigate: focusInputs.navigate, uiFind: spanID });
    focusInputs.focusUiFindMatches(focusInputs.trace, spanID, focusInputs.detailPanelMode === 'sidepanel');
  }, []);
}