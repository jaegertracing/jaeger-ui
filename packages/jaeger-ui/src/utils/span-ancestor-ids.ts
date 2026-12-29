// Copyright (c) 2019 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import { TNil } from '../types';
import { IOtelSpan } from '../types/otel';

/** spanAncestors returns the ancestors of a span, from its parent to the root of its tree. */
export function spanAncestors(span: IOtelSpan | TNil): IOtelSpan[] {
  const ancestors: IOtelSpan[] = [];
  let ancestor = span?.parentSpan;
  while (ancestor) {
    ancestors.push(ancestor);
    ancestor = ancestor.parentSpan;
  }
  return ancestors;
}

/**
 * Returns an array of ancestor span IDs for an OTEL span, using parentSpan.
 * @param span - The IOtelSpan to get ancestors for
 * @returns Array of ancestor span IDs, from immediate parent to root
 */
export default function spanAncestorIds(span: IOtelSpan | TNil): string[] {
  return spanAncestors(span).map(ancestor => ancestor.spanID);
}
