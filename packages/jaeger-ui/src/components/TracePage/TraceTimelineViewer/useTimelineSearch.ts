// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useMemo } from 'react';
import memoizeOne from 'memoize-one';

import filterSpans from '../../../utils/filter-spans';
import { withoutFilteredOutSpans } from '../spanFilter';
import { TOnSearchResults } from '../types';
import { TNil } from '../../../types';
import { IOtelSpan } from '../../../types/otel';

const NO_SEARCH = { textMatches: null, searchMatchIDs: null };

/**
 * The timeline's search: the search matches without the spans that the filter removes, so that the
 * count and the next and previous buttons cover only spans that can have a row; a filtered-out span
 * never has one. The matches are reported through `onSearchResults` and returned for the rows to highlight. The result
 * is memoized so that the row renderers keep one Set identity across renders.
 */
export default function useTimelineSearch(
  uiFind: string | TNil,
  spans: ReadonlyArray<IOtelSpan>,
  filteredOutSpanIDs: ReadonlySet<string>,
  onSearchResults: TOnSearchResults,
  focusedSpanIDs?: ReadonlySet<string>
): Set<string> | TNil {
  // A filter change keeps the text matches, so only the filtered-out spans are taken out again.
  const filterSpansMemo = useMemo(() => memoizeOne(filterSpans), []);
  const search = useMemo(() => {
    if (!uiFind) return NO_SEARCH;
    const textMatches = filterSpansMemo(uiFind, spans);
    const searchMatchIDs = withoutFilteredOutSpans(textMatches, filteredOutSpanIDs);
    return { textMatches, searchMatchIDs };
  }, [uiFind, spans, filteredOutSpanIDs, filterSpansMemo]);

  // Scope both header counts to the focus, keeping the full filtered set for Hide and Keep.
  const { focusedMatches, filteredOutSearchMatchCount } = useMemo(() => {
    const { textMatches, searchMatchIDs } = search;
    if (!focusedSpanIDs || !textMatches || !searchMatchIDs) {
      return {
        focusedMatches: searchMatchIDs,
        filteredOutSearchMatchCount: (textMatches?.size ?? 0) - (searchMatchIDs?.size ?? 0),
      };
    }
    const visible = new Set<string>();
    let hidden = 0;
    for (const id of textMatches) {
      if (!focusedSpanIDs.has(id)) continue;
      if (searchMatchIDs.has(id)) visible.add(id);
      else hidden++;
    }
    return { focusedMatches: visible, filteredOutSearchMatchCount: hidden };
  }, [search, focusedSpanIDs]);

  useEffect(() => {
    const { searchMatchIDs } = search;
    if (focusedMatches === searchMatchIDs) {
      onSearchResults(searchMatchIDs, filteredOutSearchMatchCount);
    } else {
      onSearchResults(focusedMatches, filteredOutSearchMatchCount, searchMatchIDs);
    }
  }, [search, focusedMatches, filteredOutSearchMatchCount, onSearchResults]);

  return focusedMatches;
}
