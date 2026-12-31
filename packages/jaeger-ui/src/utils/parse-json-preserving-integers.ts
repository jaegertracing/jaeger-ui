// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

const MAX_SAFE_INTEGER = BigInt(Number.MAX_SAFE_INTEGER);

/**
 * Parse JSON without rounding integers outside Number.MAX_SAFE_INTEGER.
 * Those values are returned as decimal strings, matching toAttributeValue in
 * api/v3/parser.ts for plain int attributes.
 *
 * JSON.parse converts every number to IEEE-754, so a reviver cannot recover
 * digits that have already been lost. Integers that would overflow are quoted
 * first, then parsed as strings.
 */
export function parseJsonPreservingLargeIntegers(text: string): unknown {
  return JSON.parse(quoteUnsafeIntegers(text));
}

function quoteUnsafeIntegers(text: string): string {
  let result = '';
  let i = 0;
  const n = text.length;

  while (i < n) {
    const ch = text[i];
    if (ch === '"') {
      const start = i;
      i += 1;
      while (i < n) {
        if (text[i] === '\\') {
          i += 2;
          continue;
        }
        if (text[i] === '"') {
          i += 1;
          break;
        }
        i += 1;
      }
      result += text.slice(start, i);
      continue;
    }

    if (ch === '-' || (ch >= '0' && ch <= '9')) {
      const start = i;
      if (ch === '-') i += 1;
      while (i < n && text[i] >= '0' && text[i] <= '9') i += 1;
      const intPart = text.slice(start, i);
      const isFloat = i < n && (text[i] === '.' || text[i] === 'e' || text[i] === 'E');
      if (isFloat) {
        if (text[i] === '.') {
          i += 1;
          while (i < n && text[i] >= '0' && text[i] <= '9') i += 1;
        }
        if (i < n && (text[i] === 'e' || text[i] === 'E')) {
          i += 1;
          if (i < n && (text[i] === '+' || text[i] === '-')) i += 1;
          while (i < n && text[i] >= '0' && text[i] <= '9') i += 1;
        }
        result += text.slice(start, i);
        continue;
      }
      result += isUnsafeIntegerLiteral(intPart) ? `"${intPart}"` : intPart;
      continue;
    }

    result += ch;
    i += 1;
  }

  return result;
}

function isUnsafeIntegerLiteral(literal: string): boolean {
  if (literal === '' || literal === '-') return false;
  try {
    const value = BigInt(literal);
    return value > MAX_SAFE_INTEGER || value < -MAX_SAFE_INTEGER;
  } catch {
    return false;
  }
}
