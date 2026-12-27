// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { JsonView, allExpanded, collapseAllNested } from 'react-json-view-lite';

import jsonViewStyles from '../../../../utils/jsonViewStyles';
import { parseJsonPreservingLargeIntegers } from '../../../../utils/parse-json-preserving-integers';

import { AttributeValue } from '../../../../types/otel';

const jsonObjectOrArrayStartRegex = /^(\[|\{)/;

function tryParseJson(value: string) {
  // if the value is a string representing actual json object or array, then use json-markup
  // otherwise just return as is
  try {
    return jsonObjectOrArrayStartRegex.test(value) ? parseJsonPreservingLargeIntegers(value) : value;
  } catch {
    return value;
  }
}

function shouldDisplayAsStringList(key: string) {
  return key.startsWith('http.request.header.') || key.startsWith('http.response.header.');
}

const stringListMarkup = (value: any[]) => (
  <div className="json-markup">
    {value.map((item, i) => (
      <React.Fragment key={i}>
        {i > 0 && ', '}
        {/* A header value is normally a list of strings; anything else would crash as a React child. */}
        <span className="json-markup-string">{typeof item === 'string' ? item : JSON.stringify(item)}</span>
      </React.Fragment>
    ))}
  </div>
);

const scalarMarkup = (value: string | number | boolean) => {
  let className;
  switch (typeof value) {
    case 'boolean': {
      className = 'json-markup-bool';
      break;
    }
    case 'number': {
      className = 'json-markup-number';
      break;
    }
    default: {
      className = 'json-markup-string';
    }
  }
  return (
    <div className="json-markup">
      <span className={className}>{value.toString()}</span>
    </div>
  );
};

// Builds the markup of a value for the value cell of the table, and says whether that markup
// needs a row of its own.
function formatFullValue(key: string, value: any): { node: React.ReactNode; needsOwnRow: boolean } {
  let content;
  let parsed = value;
  let needsOwnRow = false;

  if (typeof value === 'string') {
    parsed = tryParseJson(value);
  }

  if (Array.isArray(parsed) && shouldDisplayAsStringList(key)) {
    content = stringListMarkup(parsed);
  } else if (typeof parsed === 'object') {
    const shouldJsonTreeExpand = Object.keys(parsed).length <= 10;
    content = (
      <JsonView
        data={parsed}
        shouldExpandNode={shouldJsonTreeExpand ? allExpanded : collapseAllNested}
        style={jsonViewStyles}
      />
    );
    // A parsed object or array is drawn as an interactive JsonView tree, which needs real
    // width to be readable. A scalar or a short string list is fine sharing a row with the key.
    needsOwnRow = true;
  } else {
    content = scalarMarkup(parsed);
  }

  return { node: <div className="ub-inline-block">{content}</div>, needsOwnRow };
}

// The summary is displayed on the initial, collapsed render. It must stay
// bounded independently of CSS ellipsis, which only hides a value after React
// has already converted it to text.
const SUMMARY_VALUE_MAX_CHARS = 200;

function formatSummaryValue(value: AttributeValue) {
  if (typeof value === 'string') {
    return value.length > SUMMARY_VALUE_MAX_CHARS ? `${value.length.toLocaleString()} chars` : value;
  }
  if (value instanceof Uint8Array) return `${value.byteLength.toLocaleString()} bytes`;
  if (Array.isArray(value)) {
    // Preview only short scalar arrays. Nested values can be large or lack a
    // string conversion, as with OTLP key-value lists.
    let textLength = 0;
    for (const item of value) {
      if (item !== null && typeof item === 'object') return `${value.length.toLocaleString()} items`;
      textLength += String(item).length + 1;
      if (textLength > SUMMARY_VALUE_MAX_CHARS) return `${value.length.toLocaleString()} items`;
    }
    return String(value);
  }
  if (value !== null && typeof value === 'object') {
    const count = Object.keys(value).length;
    return `${count.toLocaleString()} ${count === 1 ? 'key' : 'keys'}`;
  }
  return String(value);
}

/**
 * ValueRenderMode says where the output of a value renderer goes. In 'full' mode the output
 * goes into the value cell of the table. In 'summary' mode it goes inline into the one-line
 * collapsed summary, so the renderer keeps it short and does not stringify a large value.
 */
type ValueRenderMode = 'full' | 'summary';

/**
 * RenderedValue is what a value renderer returns: the markup of the value, and whether that
 * markup needs a row of its own in the table, below the key, because it is too wide to share
 * a row with the key.
 */
export type RenderedValue = { node: React.ReactNode; needsOwnRow?: boolean };

/**
 * A ValueRenderer renders the value of one attribute, in the table and on the summary line.
 * It receives the value as the attribute holds it. In the table, the links of the attribute
 * go around the markup that it returns, and it is not called for a string of 10,000
 * characters or more until the reader expands that value.
 */
export type ValueRenderer = (
  value: AttributeValue,
  params: { mode: ValueRenderMode; attributeKey: string }
) => RenderedValue;

/**
 * defaultValueRenderer renders a value whose key has no custom renderer. A custom renderer
 * that adds to the default markup wraps this one.
 */
export const defaultValueRenderer: ValueRenderer = (value, { mode, attributeKey }) =>
  mode === 'summary' ? { node: formatSummaryValue(value) } : formatFullValue(attributeKey, value);
