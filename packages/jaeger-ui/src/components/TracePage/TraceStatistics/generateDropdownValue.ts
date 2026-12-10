// Copyright (c) 2020 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import _uniq from 'lodash/uniq';
import { IOtelTrace } from '../../../types/otel';

import { getServiceName, getOperationName, getSpanKindName, isSpanFieldGrouping } from './tableValues';

/** The groupings by a span field, in the order of the dropdowns. */
function getSpanFieldGroupings(useOtelTerms: boolean): string[] {
  return [getServiceName(), getOperationName(useOtelTerms), getSpanKindName()];
}

/**
 * Used to get the values if attribute is picked from the first dropdown.
 */
function getValueAttributeIsPicked(
  trace: IOtelTrace,
  attributeKeyFromFirstDropdown: string,
  useOtelTerms: boolean
) {
  const allSpans = trace.spans;
  const attributeKeys = new Set<string>();

  for (let j = 0; j < allSpans.length; j++) {
    if (allSpans[j].attributes.has(attributeKeyFromFirstDropdown)) {
      allSpans[j].attributes.keys().forEach(key => attributeKeys.add(key));
    }
  }

  attributeKeys.delete(attributeKeyFromFirstDropdown);

  return [...getSpanFieldGroupings(useOtelTerms), ...attributeKeys];
}

/**
 * Used to get the values if no attribute is picked from the first dropdown.
 */
function getValueNoAttributeIsPicked(trace: IOtelTrace, nameSelectorTitle: string, useOtelTerms: boolean) {
  const allSpans = trace.spans;
  const availableAttributes = getSpanFieldGroupings(useOtelTerms).filter(
    grouping => grouping !== nameSelectorTitle
  );
  for (let i = 0; i < allSpans.length; i++) {
    availableAttributes.push(...allSpans[i].attributes.keys());
  }
  return _uniq(availableAttributes);
}

export function generateDropdownValue(trace: IOtelTrace, useOtelTerms: boolean) {
  const allSpans = trace.spans;
  const attributeKeys = _uniq(allSpans.flatMap(o => o.attributes.keys()));
  const values = [...getSpanFieldGroupings(useOtelTerms), ...attributeKeys];
  return values;
}

export function generateSecondDropdownValue(
  trace: IOtelTrace,
  dropdownTitle1: string,
  useOtelTerms: boolean
) {
  let values;

  if (!isSpanFieldGrouping(dropdownTitle1, useOtelTerms)) {
    values = getValueAttributeIsPicked(trace, dropdownTitle1, useOtelTerms);
  } else {
    values = getValueNoAttributeIsPicked(trace, dropdownTitle1, useOtelTerms);
  }
  return values;
}
