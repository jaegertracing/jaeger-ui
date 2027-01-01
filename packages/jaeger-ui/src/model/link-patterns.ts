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

type LinkPatternType = 'attributes' | 'resource' | 'events' | 'traces';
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

// Reads one span, without its ancestors: its own fields, then its attributes, then those of its resource.
function getParameterInSingleSpan(name: string, span: IOtelSpan): IAttribute | undefined {
  if (VALID_SPAN_KEYS.includes(name)) {
    let value: any;
    switch (name) {
      case 'spanID':
        value = span.spanID;
        break;
      case 'operationName':
        value = span.name;
        break;
      case 'duration':
        value = span.duration;
        break;
      case 'startTime':
        value = span.startTime;
        break;
      default:
        // If it's a valid span key but no value found, continue to check attributes
        break;
    }
    if (value !== undefined) {
      return { key: name, value };
    }
  }

  return (
    getParameterInAttributes(name, span.attributes) ||
    getParameterInAttributes(name, span.resource.attributes)
  );
}

export function getParameterInAncestor(name: string, span: IOtelSpan): IAttribute | undefined {
  let currentSpan: IOtelSpan | undefined = span;
  while (currentSpan) {
    const result = getParameterInSingleSpan(name, currentSpan);
    if (result) {
      return result;
    }
    currentSpan = currentSpan.parentSpan;
  }

  return undefined;
}

// Returns what follows the scope in a parameter, e.g. `foo` for `parent.foo` and the scope `parent.`.
function stripScope(parameter: string, scope: string): string | undefined {
  return parameter.startsWith(scope) ? parameter.slice(scope.length) : undefined;
}

// Resolves `process.foo`, and `span.process.foo`, in the attributes of a resource. An attribute whose full key
// is `process.foo` takes precedence over `foo`.
function getParameterInProcessScope(
  parameter: string,
  resourceAttributes: IAttributes | undefined
): IAttribute | undefined {
  const fullKey = stripScope(parameter, 'span.') ?? parameter;
  const name = stripScope(fullKey, 'process.');
  return name === undefined
    ? undefined
    : getParameterInAttributes(fullKey, resourceAttributes) ||
        getParameterInAttributes(name, resourceAttributes);
}

// Reads one span named by a scope. Unlike an unqualified name, a scoped one can also be `serviceName`.
function getParameterInScopedSpan(name: string, span: IOtelSpan): IAttribute | undefined {
  return name === 'serviceName'
    ? { key: name, value: span.resource.serviceName }
    : getParameterInSingleSpan(name, span);
}

/**
 * Resolves a template parameter that can start with a scope:
 *
 * - `span.foo` reads the current span only.
 * - `process.foo` reads the resource of the current span only.
 * - `parent.foo` reads the parent span only.
 * - `ancestor.foo` reads the closest ancestor that has `foo`, starting from the parent.
 *
 * `span.` can precede the other scopes, e.g. `span.parent.foo`. A parameter without a scope is looked up
 * in the current span and then in its ancestors.
 *
 * Attribute keys are dotted as well, e.g. `process.pid` or `span.kind`, so a parameter that is the full key
 * of an attribute resolves to that attribute before its first part is read as a scope.
 */
function getParameterInSpanScopes(parameter: string, span: IOtelSpan): IAttribute | undefined {
  const spanScopedName = stripScope(parameter, 'span.');
  const result =
    spanScopedName === undefined
      ? getParameterInAncestor(parameter, span)
      : // `span.` never leaves the current span, not even for an attribute whose key starts with it.
        getParameterInSingleSpan(parameter, span) || getParameterInScopedSpan(spanScopedName, span);
  if (result) {
    return result;
  }

  const name = spanScopedName ?? parameter;
  const parentName = stripScope(name, 'parent.');
  if (parentName !== undefined) {
    return span.parentSpan && getParameterInScopedSpan(parentName, span.parentSpan);
  }

  const ancestorName = stripScope(name, 'ancestor.');
  if (ancestorName !== undefined) {
    let ancestor = span.parentSpan;
    while (ancestor) {
      const ancestorResult = getParameterInScopedSpan(ancestorName, ancestor);
      if (ancestorResult) {
        return ancestorResult;
      }
      ancestor = ancestor.parentSpan;
    }
    return undefined;
  }

  return getParameterInProcessScope(name, span.resource.attributes);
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

// computeLinks generates {url, text} link pairs by applying link patterms
// to the element `itemIndex` of `items` array. The values for template
// variables used in the patterns are looked up first in `items`, then
// in `span.attributes` and `span.resource.attributes`, and then in ancestor spans
// recursively via `span.parentSpan`. A scope in front of the variable, such as `parent.`,
// limits the lookup to that scope, see `getParameterInSpanScopes`.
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

          if (!entry) {
            // do not look in the span or its ancestors for resource attributes because the same object may appear in different places in the hierarchy
            // and the cache in getLinks uses that object as a key
            entry =
              type === 'resource'
                ? getParameterInProcessScope(parameter, items)
                : getParameterInSpanScopes(parameter, span);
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

export default createGetLinks(processedLinks, new WeakMap());
