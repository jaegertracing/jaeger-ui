// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import _get from 'lodash/get';
import _toPath from 'lodash/toPath';

import stringSupplant, { encodedStringSupplant } from '../../utils/stringSupplant';

type TValues = Record<string, string | number | undefined>;

/** A filled response path: the whole substituted text, and the template split into lodash path segments. */
export type TFilledPath = {
  text: string;
  segments: string[];
};

const PARAMETER_REG_EXP = /#\{[^{}]*\}/g;
// A surrogate pair, or a lone surrogate. A formatter such as pad_start can split a pair.
const SURROGATE_REG_EXP = /[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g;
const FIRST_MARKER_CODE = '\uE000'.charCodeAt(0);

// Values are substituted after the split, so the marker only has to be absent from the template.
function pickMarker(template: string): string {
  let code = FIRST_MARKER_CODE;
  while (template.includes(String.fromCharCode(code))) code += 1;
  return String.fromCharCode(code);
}

// encodeURIComponent throws on a lone surrogate, so replace each one with U+FFFD first.
function encodeComponent(value: string | number): string {
  return encodeURIComponent(
    String(value).replace(SURROGATE_REG_EXP, match => (match.length === 2 ? match : '\uFFFD'))
  );
}

/** Fills a decoration URL template, encoding each substituted value as a URI component. */
export function supplantUrl(template: string, values: TValues): string {
  return encodedStringSupplant(template, encodeComponent, values);
}

/**
 * Fills a decoration response path template. The segments are split from the template before
 * values are substituted, so a service or operation name containing `.` or `[` stays one key
 * instead of becoming nested keys.
 */
export function supplantPath(template: string, values: TValues): TFilledPath {
  const marker = pickMarker(template);
  const markerRegExp = new RegExp(`${marker}(\\d+)${marker}`, 'g');
  const parameters: string[] = [];
  const masked = template.replace(
    PARAMETER_REG_EXP,
    parameter => `${marker}${parameters.push(parameter) - 1}${marker}`
  );
  return {
    text: stringSupplant(template, values),
    segments: _toPath(masked).map(segment =>
      segment.replace(markerRegExp, (_, index) => stringSupplant(parameters[Number(index)], values))
    ),
  };
}

/**
 * Reads a filled path from a response. Like lodash `get` with a string path, the whole text wins
 * when it is a key of the response itself.
 */
export function getAtPath(data: unknown, { text, segments }: TFilledPath, defaultValue?: unknown): unknown {
  if (data != null && text in Object(data)) {
    const value = (data as Record<string, unknown>)[text];
    return value === undefined ? defaultValue : value;
  }
  return _get(data, segments, defaultValue);
}
