// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { JsonView, allExpanded, collapseAllNested } from 'react-json-view-lite';

import jsonViewStyles from '../../../../utils/jsonViewStyles';

import { AttributeValue } from '../../../../types/otel';

const jsonObjectOrArrayStartRegex = /^(\[|\{)/;

function tryParseJson(value: string) {
  // if the value is a string representing actual json object or array, then use json-markup
  // otherwise just return as is
  try {
    return jsonObjectOrArrayStartRegex.test(value) ? JSON.parse(value) : value;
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

// isJsonTree distinguishes a parsed object/array (rendered as an interactive JsonView
// tree, which needs real width to be readable) from every other value shape (a scalar
// or a short string list, both fine sharing a row with the key). Callers use it to give
// JSON content its own full-width row instead of squeezing a tree into the narrow
// key:value column layout.
export function formatValue(key: string, value: any): { node: React.ReactNode; isJsonTree: boolean } {
  let content;
  let parsed = value;
  let isJsonTree = false;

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
    isJsonTree = true;
  } else {
    content = scalarMarkup(parsed);
  }

  return { node: <div className="ub-inline-block">{content}</div>, isJsonTree };
}

// The summary is displayed on the initial, collapsed render. It must stay
// bounded independently of CSS ellipsis, which only hides a value after React
// has already converted it to text.
const SUMMARY_VALUE_MAX_CHARS = 200;

export function formatSummaryValue(value: AttributeValue) {
  if (typeof value === 'string') {
    return value.length > SUMMARY_VALUE_MAX_CHARS ? `${value.length.toLocaleString()} chars` : value;
  }
  if (value instanceof Uint8Array) return `${value.byteLength.toLocaleString()} bytes`;
  if (Array.isArray(value)) {
    // The loop stops as soon as the joined text would exceed the bound, so a
    // large array is never stringified.
    let textLength = 0;
    for (const item of value) {
      textLength += String(item).length + 1;
      if (textLength > SUMMARY_VALUE_MAX_CHARS) return `${value.length.toLocaleString()} items`;
    }
    return String(value);
  }
  return String(value);
}

/**
 * ValueRenderMode says where the output of a value renderer goes. In 'full' mode the output
 * replaces the value cell of the table. In 'summary' mode it goes inline into the one-line
 * collapsed summary, so the renderer keeps it short and does not stringify a large value.
 */
type ValueRenderMode = 'full' | 'summary';

/**
 * ValueRenderersByKey maps an attribute key to a function that renders the value of that
 * attribute. The function receives the value as the attribute holds it and owns its whole
 * formatting: a value whose key has a renderer gets no default markup, links, expand
 * control or shortening.
 */
export type ValueRenderersByKey = ReadonlyMap<
  string,
  (value: AttributeValue, mode: ValueRenderMode) => React.ReactNode
>;
