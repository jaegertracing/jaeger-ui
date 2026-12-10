// Copyright (c) 2017 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import _uniq from 'lodash/uniq';
import memoize from 'lru-memoize';

import getConfig from '../utils/config/get-config';
import { encodedStringSupplant, getParamNames } from '../utils/stringSupplant';
import { getParameterAndFormatter } from '../utils/link-formatting';
import { TNil } from '../types';
import { Hyperlink } from '../types/hyperlink';
import { IOtelSpan, IOtelTrace, IAttribute, IAttributes } from '../types/otel';

type ProcessedTemplate = {
  parameters: string[];
  template: (template: { [key: string]: any }) => string;
};

const ENABLE_LEGACY_LINK_PATTERNS = true;

type LinkPatternType = 'attributes' | 'resource' | 'events' | 'traces' | 'spans';
type LegacyLinkPatternType = 'tags' | 'process' | 'logs';

const VALID_TRACE_KEYS = ['traceID', 'traceName', 'duration', 'startTime', 'endTime'];

const VALID_SPAN_KEYS = ['spanID', 'operationName', 'duration', 'startTime'];

type ProcessedLinkPattern = {
  object: any;
  type: (link: LinkPatternType | LegacyLinkPatternType) => boolean;
  key: (link: string) => boolean;
  value: (value: any) => boolean;
  url: ProcessedTemplate;
  text: ProcessedTemplate;
  parameters: string[];
};

export function processTemplate(template: any, encodeFn: (unencoded: any) => string): ProcessedTemplate {
  if (typeof template !== 'string') {
    if (template && Array.isArray(template.parameters) && typeof template.template === 'function') {
      return template;
    }

    throw new Error('Invalid template');
  }
  return {
    parameters: getParamNames(template),
    template: encodedStringSupplant.bind(null, template, encodeFn),
  };
}

export function createTestFunction(entry: any): (arg: any) => boolean {
  if (typeof entry === 'string') {
    return (arg: any) => arg === entry;
  }
  if (Array.isArray(entry)) {
    return (arg: any) => entry.indexOf(arg) > -1;
  }
  if (entry instanceof RegExp) {
    return (arg: any) => entry.test(arg);
  }
  if (typeof entry === 'function') {
    return entry;
  }
  if (entry == null) {
    return () => true;
  }
  throw new Error(`Invalid value: ${entry}`);
}

const identity = (a: any): typeof a => a;

export function processLinkPattern(pattern: any): ProcessedLinkPattern | TNil {
  try {
    const url = processTemplate(pattern.url, encodeURIComponent);
    const text = processTemplate(pattern.text, identity);
    return {
      object: pattern,
      type: createTestFunction(pattern.type),
      key: createTestFunction(pattern.key),
      value: createTestFunction(pattern.value),
      url,
      text,
      parameters: _uniq(url.parameters.concat(text.parameters)),
    };
  } catch (error) {
    console.error(`Ignoring invalid link pattern: ${error}`, pattern);
    return null;
  }
}

function getParameterInAttributes(name: string, attributes: IAttributes | undefined): IAttribute | undefined {
  const value = attributes?.getValue(name);
  return value === undefined ? undefined : { key: name, value };
}

function getSpanFieldValue(name: string, span: IOtelSpan): string | number | undefined {
  switch (name) {
    case 'spanID':
      return span.spanID;
    case 'operationName':
      return span.name;
    case 'duration':
      return span.duration;
    case 'startTime':
      return span.startTime;
    default:
      return undefined;
  }
}

export function getParameterInAncestor(name: string, span: IOtelSpan): IAttribute | undefined {
  let currentSpan: IOtelSpan | undefined = span;
  while (currentSpan) {
    if (VALID_SPAN_KEYS.includes(name)) {
      const value = getSpanFieldValue(name, currentSpan);
      if (value !== undefined) {
        return { key: name, value };
      }
    }

    const result =
      getParameterInAttributes(name, currentSpan.attributes) ||
      getParameterInAttributes(name, currentSpan.resource.attributes);
    if (result) {
      return result;
    }
    currentSpan = currentSpan.parentSpan;
  }

  return undefined;
}

export function getParameterInTrace(
  name: string,
  trace: IOtelTrace
): { key: string; value: any } | undefined {
  if (VALID_TRACE_KEYS.includes(name)) {
    let value: any;
    switch (name) {
      case 'traceID':
        value = trace.traceID;
        break;
      case 'traceName':
        value = trace.traceName;
        break;
      case 'duration':
        value = trace.duration;
        break;
      case 'startTime':
        value = trace.startTime;
        break;
      case 'endTime':
        value = trace.endTime;
        break;
      default:
        return undefined;
    }
    return { key: name, value };
  }

  return undefined;
}

function callTemplate(template: ProcessedTemplate, data: any): string {
  return template.template(data);
}

export function computeTraceLink(linkPatterns: ProcessedLinkPattern[], trace: IOtelTrace): Hyperlink[] {
  const result: Hyperlink[] = [];

  linkPatterns
    .filter(pattern => pattern.type('traces'))
    .forEach(pattern => {
      const parameterValues: Record<string, any> = {};
      const allParameters = pattern.parameters.every(parameter => {
        const { parameterName, formatFunction } = getParameterAndFormatter(parameter);
        const traceKV = getParameterInTrace(parameterName, trace);

        if (traceKV) {
          // At this point is safe to access to trace object using parameter variable because
          // we validated parameter against validKeys, this implies that parameter a keyof IOtelTrace.
          parameterValues[parameterName] = formatFunction ? formatFunction(traceKV.value) : traceKV.value;

          return true;
        }
        return false;
      });

      if (allParameters) {
        result.push({
          url: callTemplate(pattern.url, parameterValues),
          text: callTemplate(pattern.text, parameterValues),
        });
      }
    });

  return result;
}

function isSafeLinkUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) {
    return false;
  }
  // Remove ASCII control characters (0x00-0x1F, 0x7F) and whitespace before checking URL scheme.
  let normalized = '';
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code > 32 && code !== 127) {
      normalized += trimmed[i].toLowerCase();
    }
  }
  return (
    !normalized.startsWith('javascript:') &&
    !normalized.startsWith('vbscript:') &&
    !normalized.startsWith('data:')
  );
}

/**
 * Resolves a span-scoped link template parameter (`traceID`, `spanID`, `operationName`, `duration`, or `startTime`).
 */
export function getParameterInSpan(
  name: string,
  span: IOtelSpan
): { key: string; value: string | number } | undefined {
  const value = name === 'traceID' ? span.traceID : getSpanFieldValue(name, span);
  if (value == null) {
    return undefined;
  }
  if ((name === 'traceID' || name === 'spanID') && value === '') {
    return undefined;
  }
  return { key: name, value };
}

/**
 * Computes hyperlinks for `type: 'spans'` link patterns against a single span.
 */
export function computeSpanLink(linkPatterns: ProcessedLinkPattern[], span: IOtelSpan): Hyperlink[] {
  const result: Hyperlink[] = [];

  linkPatterns
    .filter(pattern => pattern.object?.type != null && pattern.type('spans'))
    .forEach(pattern => {
      const parameterValues: Record<string, string | number> = {};
      const allParameters = pattern.parameters.every(parameter => {
        const { parameterName } = getParameterAndFormatter(parameter);
        const spanKV = getParameterInSpan(parameterName, span);

        if (!spanKV) {
          return false;
        }

        // Store the raw value; encodedStringSupplant() applies formatters once per placeholder.
        parameterValues[parameterName] = spanKV.value;
        return true;
      });

      if (allParameters) {
        const url = callTemplate(pattern.url, parameterValues);
        if (isSafeLinkUrl(url)) {
          result.push({
            url,
            text: callTemplate(pattern.text, parameterValues),
          });
        }
      }
    });

  return result;
}

// computeLinks generates {url, text} link pairs by applying link patterms
// to the element `itemIndex` of `items` array. The values for template
// variables used in the patterns are looked up first in `items`, then
// in `span.attributes` and `span.resource.attributes`, and then in ancestor spans
// recursively via `span.parentSpan`.
export function computeLinks(
  linkPatterns: ProcessedLinkPattern[],
  span: IOtelSpan,
  items: IAttributes,
  itemIndex: number,
  trace: IOtelTrace
): Hyperlink[] {
  const item = items.entries()[itemIndex];
  let type: LinkPatternType = 'events';
  let legacyType: LegacyLinkPatternType = 'logs';

  if (span.resource.attributes === items) {
    type = 'resource';
    legacyType = 'process';
  } else if (span.attributes === items) {
    type = 'attributes';
    legacyType = 'tags';
  }

  const result: Hyperlink[] = [];
  linkPatterns.forEach(pattern => {
    let typeMatches = pattern.type(type);
    if (!typeMatches && ENABLE_LEGACY_LINK_PATTERNS) {
      typeMatches = pattern.type(legacyType);
    }

    if (typeMatches && pattern.key(item.key) && pattern.value(item.value)) {
      const parameterValues: Record<string, any> = {};
      const allParameters = pattern.parameters.every(parameter => {
        let entry;

        if (parameter.startsWith('trace.')) {
          entry = getParameterInTrace(parameter.split('trace.')[1], trace);
        } else {
          entry = getParameterInAttributes(parameter, items);

          if (!entry && type !== 'resource') {
            // do not look in ancestors for resource attributes because the same object may appear in different places in the hierarchy
            // and the cache in getLinks uses that object as a key
            entry = getParameterInAncestor(parameter, span);
          }
        }

        if (entry) {
          parameterValues[parameter] = entry.value;
          return true;
        }

        console.warn(
          `Skipping link pattern, missing parameter ${parameter} for key ${item.key} in ${type}.`,
          pattern.object
        );
        return false;
      });
      if (allParameters) {
        result.push({
          url: callTemplate(pattern.url, parameterValues),
          text: callTemplate(pattern.text, parameterValues),
        });
      }
    }
  });
  return result;
}

export function createGetLinks(
  linkPatterns: ProcessedLinkPattern[],
  cache: WeakMap<IAttribute, Hyperlink[]>
): (span: IOtelSpan, items: IAttributes, itemIndex: number, trace: IOtelTrace) => Hyperlink[] {
  return (span: IOtelSpan, items: IAttributes, itemIndex: number, trace: IOtelTrace) => {
    if (linkPatterns.length === 0) {
      return [];
    }
    const item = items.entries()[itemIndex];
    let result = cache.get(item);
    if (!result) {
      result = computeLinks(linkPatterns, span, items, itemIndex, trace);
      cache.set(item, result);
    }
    return result;
  };
}

export const processedLinks: ProcessedLinkPattern[] = (getConfig().linkPatterns || [])
  .map(processLinkPattern)
  .filter((link): link is ProcessedLinkPattern => Boolean(link));

export const getTraceLinks: (trace: IOtelTrace) => Hyperlink[] = memoize(10)((trace: IOtelTrace) => {
  return computeTraceLink(processedLinks, trace);
});

const memoizedGetSpanLinks = memoize(100)((span: IOtelSpan) => {
  return computeSpanLink(processedLinks, span);
});

export const getSpanLinks = (span: IOtelSpan): Hyperlink[] => {
  if (processedLinks.length === 0) {
    return [];
  }
  return memoizedGetSpanLinks(span);
};

export default createGetLinks(processedLinks, new WeakMap());
