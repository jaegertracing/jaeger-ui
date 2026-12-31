// Copyright (c) 2017 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import {
  processTemplate,
  createTestFunction,
  getParameterInAncestor,
  getParameterInTrace,
  getParameterInSpan,
  processLinkPattern,
  computeLinks,
  createGetLinks,
  computeTraceLink,
  computeSpanLink,
  getTraceLinks,
  getSpanLinks,
  processedLinks,
} from './link-patterns';
import { makeAttributes } from './attributes';

// Wraps a partial span fixture's attribute arrays into IAttributes in place,
// mirroring how real spans store attributes.
function wrapSpanAttrs(span) {
  if (Array.isArray(span.attributes)) span.attributes = makeAttributes(span.attributes);
  if (span.resource && Array.isArray(span.resource.attributes)) {
    span.resource.attributes = makeAttributes(span.resource.attributes);
  }
  if (Array.isArray(span.events)) {
    span.events.forEach(event => {
      if (Array.isArray(event.attributes)) event.attributes = makeAttributes(event.attributes);
    });
  }
  return span;
}

describe('processTemplate()', () => {
  it('correctly replaces variables', () => {
    const processedTemplate = processTemplate(
      'this is a test with #{oneVariable}#{anotherVariable} and the same #{oneVariable}',
      a => a
    );
    expect(processedTemplate.parameters).toEqual(['oneVariable', 'anotherVariable']);
    expect(processedTemplate.template({ oneVariable: 'MYFIRSTVAR', anotherVariable: 'SECOND' })).toBe(
      'this is a test with MYFIRSTVARSECOND and the same MYFIRSTVAR'
    );
  });

  it('correctly uses the encoding function', () => {
    const processedTemplate = processTemplate(
      'this is a test with #{oneVariable}#{anotherVariable} and the same #{oneVariable}',
      e => `/${e}\\`
    );
    expect(processedTemplate.parameters).toEqual(['oneVariable', 'anotherVariable']);
    expect(processedTemplate.template({ oneVariable: 'MYFIRSTVAR', anotherVariable: 'SECOND' })).toBe(
      'this is a test with /MYFIRSTVAR\\/SECOND\\ and the same /MYFIRSTVAR\\'
    );
  });

  it('correctly returns the same object when passing an already processed template', () => {
    const alreadyProcessed = {
      parameters: ['b'],
      template: data => `a${data.b}c`,
    };
    const processedTemplate = processTemplate(alreadyProcessed, a => a);
    expect(processedTemplate).toBe(alreadyProcessed);
  });

  it('reports an error when passing an object that does not look like an already processed template', () => {
    expect(() =>
      processTemplate(
        {
          template: data => `a${data.b}c`,
        },
        a => a
      )
    ).toThrow('Invalid template');
    expect(() =>
      processTemplate(
        {
          parameters: ['b'],
        },
        a => a
      )
    ).toThrow('Invalid template');
    expect(() => processTemplate({}, a => a)).toThrow('Invalid template');
  });
});

describe('createTestFunction()', () => {
  it('accepts a string', () => {
    const testFn = createTestFunction('myValue');
    expect(testFn('myValue')).toBe(true);
    expect(testFn('myFirstValue')).toBe(false);
    expect(testFn('mySecondValue')).toBe(false);
    expect(testFn('otherValue')).toBe(false);
  });

  it('accepts an array', () => {
    const testFn = createTestFunction(['myFirstValue', 'mySecondValue']);
    expect(testFn('myValue')).toBe(false);
    expect(testFn('myFirstValue')).toBe(true);
    expect(testFn('mySecondValue')).toBe(true);
    expect(testFn('otherValue')).toBe(false);
  });

  it('accepts a regular expression', () => {
    const testFn = createTestFunction(/^my.*Value$/);
    expect(testFn('myValue')).toBe(true);
    expect(testFn('myFirstValue')).toBe(true);
    expect(testFn('mySecondValue')).toBe(true);
    expect(testFn('otherValue')).toBe(false);
  });

  it('accepts a function', () => {
    const mockCallback = jest.fn();
    mockCallback
      .mockReturnValueOnce(true)
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true)
      .mockReturnValue(false);
    const testFn = createTestFunction(mockCallback);
    expect(testFn('myValue')).toBe(true);
    expect(mockCallback).toHaveBeenCalledTimes(1);
    expect(mockCallback).toHaveBeenCalledWith('myValue');
    expect(testFn('myFirstValue')).toBe(false);
    expect(mockCallback).toHaveBeenCalledTimes(2);
    expect(mockCallback).toHaveBeenCalledWith('myFirstValue');
    expect(testFn('mySecondValue')).toBe(true);
    expect(mockCallback).toHaveBeenCalledTimes(3);
    expect(mockCallback).toHaveBeenCalledWith('mySecondValue');
    expect(testFn('otherValue')).toBe(false);
    expect(mockCallback).toHaveBeenCalledTimes(4);
    expect(mockCallback).toHaveBeenCalledWith('otherValue');
  });

  it('accepts undefined', () => {
    const testFn = createTestFunction();
    expect(testFn('myValue')).toBe(true);
    expect(testFn('myFirstValue')).toBe(true);
    expect(testFn('mySecondValue')).toBe(true);
    expect(testFn('otherValue')).toBe(true);
  });

  it('rejects unknown values', () => {
    expect(() => createTestFunction({})).toThrow(/Invalid value/);
    expect(() => createTestFunction(true)).toThrow(/Invalid value/);
    expect(() => createTestFunction(false)).toThrow(/Invalid value/);
    expect(() => createTestFunction(0)).toThrow(/Invalid value/);
    expect(() => createTestFunction(5)).toThrow(/Invalid value/);
  });
});

describe('getParameterInAncestor()', () => {
  const spans = [
    {
      depth: 0,
      resource: {
        attributes: [
          { key: 'a', value: 'a7' },
          { key: 'b', value: 'b7' },
          { key: 'c', value: 'c7' },
          { key: 'd', value: 'd7' },
          { key: 'e', value: 'e7' },
          { key: 'f', value: 'f7' },
          { key: 'g', value: 'g7' },
          { key: 'h', value: 'h7' },
        ],
      },
      attributes: [
        { key: 'a', value: 'a6' },
        { key: 'b', value: 'b6' },
        { key: 'c', value: 'c6' },
        { key: 'd', value: 'd6' },
        { key: 'e', value: 'e6' },
        { key: 'f', value: 'f6' },
        { key: 'g', value: 'g6' },
      ],
    },
    {
      depth: 1,
      resource: {
        attributes: [
          { key: 'a', value: 'a5' },
          { key: 'b', value: 'b5' },
          { key: 'c', value: 'c5' },
          { key: 'd', value: 'd5' },
          { key: 'e', value: 'e5' },
          { key: 'f', value: 'f5' },
        ],
      },
      attributes: [
        { key: 'a', value: 'a4' },
        { key: 'b', value: 'b4' },
        { key: 'c', value: 'c4' },
        { key: 'd', value: 'd4' },
        { key: 'e', value: 'e4' },
      ],
    },
    {
      depth: 1,
      resource: {
        attributes: [
          { key: 'a', value: 'a3' },
          { key: 'b', value: 'b3' },
          { key: 'c', value: 'c3' },
          { key: 'd', value: 'd3' },
        ],
      },
      attributes: [
        { key: 'a', value: 'a2' },
        { key: 'b', value: 'b2' },
        { key: 'c', value: 'c2' },
      ],
    },
    {
      depth: 2,
      resource: {
        attributes: [
          { key: 'a', value: 'a1' },
          { key: 'b', value: 'b1' },
        ],
      },
      attributes: [{ key: 'a', value: 'a0' }],
    },
  ];
  spans[1].parentSpan = spans[0];
  spans[2].parentSpan = spans[0];
  spans[3].parentSpan = spans[2];
  spans.forEach(wrapSpanAttrs);

  it('uses current span attributes', () => {
    expect(getParameterInAncestor('a', spans[3])).toEqual({ key: 'a', value: 'a0' });
    expect(getParameterInAncestor('a', spans[2])).toEqual({ key: 'a', value: 'a2' });
    expect(getParameterInAncestor('a', spans[1])).toEqual({ key: 'a', value: 'a4' });
    expect(getParameterInAncestor('a', spans[0])).toEqual({ key: 'a', value: 'a6' });
  });

  it('uses current span resource attributes', () => {
    expect(getParameterInAncestor('b', spans[3])).toEqual({ key: 'b', value: 'b1' });
    expect(getParameterInAncestor('d', spans[2])).toEqual({ key: 'd', value: 'd3' });
    expect(getParameterInAncestor('f', spans[1])).toEqual({ key: 'f', value: 'f5' });
    expect(getParameterInAncestor('h', spans[0])).toEqual({ key: 'h', value: 'h7' });
  });

  it('uses parent span attributes', () => {
    expect(getParameterInAncestor('c', spans[3])).toEqual({ key: 'c', value: 'c2' });
    expect(getParameterInAncestor('e', spans[2])).toEqual({ key: 'e', value: 'e6' });
    expect(getParameterInAncestor('f', spans[2])).toEqual({ key: 'f', value: 'f6' });
    expect(getParameterInAncestor('g', spans[2])).toEqual({ key: 'g', value: 'g6' });
    expect(getParameterInAncestor('g', spans[1])).toEqual({ key: 'g', value: 'g6' });
  });

  it('uses parent span resource attributes', () => {
    expect(getParameterInAncestor('d', spans[3])).toEqual({ key: 'd', value: 'd3' });
    expect(getParameterInAncestor('h', spans[2])).toEqual({ key: 'h', value: 'h7' });
    expect(getParameterInAncestor('h', spans[1])).toEqual({ key: 'h', value: 'h7' });
  });

  it('uses grand-parent span attributes', () => {
    expect(getParameterInAncestor('e', spans[3])).toEqual({ key: 'e', value: 'e6' });
    expect(getParameterInAncestor('f', spans[3])).toEqual({ key: 'f', value: 'f6' });
    expect(getParameterInAncestor('g', spans[3])).toEqual({ key: 'g', value: 'g6' });
  });

  it('uses grand-parent resource attributes', () => {
    expect(getParameterInAncestor('h', spans[3])).toEqual({ key: 'h', value: 'h7' });
  });

  it('returns undefined when the entry cannot be found', () => {
    expect(getParameterInAncestor('i', spans[3])).toBeUndefined();
  });

  it('does not break if some attributes are not defined', () => {
    const spansWithUndefinedAttrs = [
      {
        depth: 0,
        resource: {},
      },
    ];
    expect(getParameterInAncestor('a', spansWithUndefinedAttrs[0])).toBeUndefined();
  });
});

describe('getParameterInTrace()', () => {
  const trace = {
    resource: { attributes: [] },
    traceName: 'theTrace',
    traceID: 'trc1',
    spans: [],
    startTime: 1000,
    endTime: 3000,
    duration: 2000,
    services: [],
  };

  it('returns an entry that is present', () => {
    expect(getParameterInTrace('startTime', trace)).toEqual({
      key: 'startTime',
      value: trace.startTime,
    });
  });

  it('returns undefined when the entry cannot be found', () => {
    expect(getParameterInTrace('someThingElse', trace)).toBeUndefined();
  });
});

describe('computeTraceLink()', () => {
  const linkPatterns = [
    {
      type: 'traces',
      url: 'http://example.com/?traceID=#{traceID}',
      text: 'first link (#{traceID})',
    },
    {
      type: 'traces',
      url: 'http://example.com/?traceID#{traceID}&myKey=#{myKey}',
      text: 'second link will not render because myKey is not in the trace',
    },
    {
      type: 'traces',
      url: 'http://example.com/?traceID=#{traceID}&traceName=#{traceName}&startTime=#{startTime}&endTime=#{endTime}&duration=#{duration}',
      text: 'third link (#{traceID}, #{traceName}, #{startTime}, #{endTime}, #{duration})',
    },
    {
      type: 'traces',
      url: 'http://example.com/?startTime=#{startTime | epoch_micros_to_date_iso}&endTime=#{endTime | epoch_micros_to_date_iso}',
      text: 'third link (#{startTime | epoch_micros_to_date_iso}, #{endTime | epoch_micros_to_date_iso})',
    },
  ].map(processLinkPattern);

  const trace = {
    resource: { attributes: [] },
    traceName: 'theTrace',
    traceID: 'trc1',
    spans: [],
    startTime: 1000,
    endTime: 3000000000000,
    duration: 2000,
    services: [],
  };

  it('correctly computes trace scoped links', () => {
    expect(computeTraceLink(linkPatterns, trace)).toEqual([
      {
        url: 'http://example.com/?traceID=trc1',
        text: 'first link (trc1)',
      },
      {
        url: 'http://example.com/?traceID=trc1&traceName=theTrace&startTime=1000&endTime=3000000000000&duration=2000',
        text: 'third link (trc1, theTrace, 1000, 3000000000000, 2000)',
      },
      {
        text: 'third link (1970-01-01T00:00:00.001Z, 1970-02-04T17:20:00.000Z)',
        url: 'http://example.com/?startTime=1970-01-01T00%3A00%3A00.001Z&endTime=1970-02-04T17%3A20%3A00.000Z',
      },
    ]);
  });

  it('applies formatters once per placeholder without double-formatting zero results', () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const patterns = [
      {
        type: 'traces',
        url: 'http://example.com/?dur=#{duration | add -100}&from=#{startTime | add -500}&to=#{startTime | add 500}',
        text: 'dur #{duration | add -100}',
      },
    ].map(processLinkPattern);

    expect(computeTraceLink(patterns, { ...trace, duration: 100, startTime: 1000 })).toEqual([
      {
        url: 'http://example.com/?dur=0&from=500&to=1500',
        text: 'dur 0',
      },
    ]);
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});

describe('getParameterInSpan()', () => {
  const span = {
    traceID: 'trc1',
    spanID: 'spn1',
    name: 'GET /api/orders',
    duration: 2500,
    startTime: 3000000000000,
  };

  it('returns span-scoped values', () => {
    expect(getParameterInSpan('traceID', span)).toEqual({ key: 'traceID', value: 'trc1' });
    expect(getParameterInSpan('spanID', span)).toEqual({ key: 'spanID', value: 'spn1' });
    expect(getParameterInSpan('operationName', span)).toEqual({
      key: 'operationName',
      value: 'GET /api/orders',
    });
    expect(getParameterInSpan('duration', span)).toEqual({ key: 'duration', value: 2500 });
    expect(getParameterInSpan('startTime', span)).toEqual({ key: 'startTime', value: 3000000000000 });
  });

  it('preserves numeric zero values for duration and startTime', () => {
    const zeroSpan = { ...span, duration: 0, startTime: 0 };
    expect(getParameterInSpan('duration', zeroSpan)).toEqual({ key: 'duration', value: 0 });
    expect(getParameterInSpan('startTime', zeroSpan)).toEqual({ key: 'startTime', value: 0 });
  });

  it('returns undefined when parameter is missing, null, empty ID, or unsupported', () => {
    expect(getParameterInSpan('unknown', span)).toBeUndefined();
    expect(getParameterInSpan('traceName', span)).toBeUndefined();
    expect(getParameterInSpan('operationName', { ...span, name: undefined })).toBeUndefined();
    expect(getParameterInSpan('duration', { ...span, duration: null })).toBeUndefined();
    expect(getParameterInSpan('traceID', { ...span, traceID: '' })).toBeUndefined();
    expect(getParameterInSpan('spanID', { ...span, spanID: '' })).toBeUndefined();
  });
});

describe('computeSpanLink()', () => {
  const span = {
    traceID: 'trc1',
    spanID: 'spn1',
    name: 'GET /api/orders',
    duration: 2500,
    startTime: 3000000000000,
  };

  it('correctly computes span-scoped links with all supported parameters', () => {
    const linkPatterns = [
      {
        type: 'spans',
        url: 'http://example.com/?traceID=#{traceID}&spanID=#{spanID}&op=#{operationName}&dur=#{duration}&start=#{startTime}',
        text: 'span link (#{operationName})',
      },
      {
        type: 'spans',
        url: 'http://example.com/?missing=#{missing}',
        text: 'missing parameter should not render',
      },
      {
        type: 'traces',
        url: 'http://example.com/?traceID=#{traceID}',
        text: 'trace link should not render at span level',
      },
      {
        key: 'http.status_code',
        url: 'http://example.com/?span=#{spanID}',
        text: 'untyped tag link should not render at span level',
      },
    ].map(processLinkPattern);

    expect(computeSpanLink(linkPatterns, span)).toEqual([
      {
        url: 'http://example.com/?traceID=trc1&spanID=spn1&op=GET%20%2Fapi%2Forders&dur=2500&start=3000000000000',
        text: 'span link (GET /api/orders)',
      },
    ]);
  });

  it('applies formatters once per placeholder without console errors', () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const linkPatterns = [
      {
        type: 'spans',
        url: 'http://example.com/?startTime=#{startTime | epoch_micros_to_date_iso}',
        text: 'formatted span start',
      },
      {
        type: 'spans',
        url: 'http://example.com/?from=#{startTime | add -1000}&to=#{startTime | add 1000}&span=#{spanID | pad_start 8 0}',
        text: 'window #{duration | add 500}',
      },
    ].map(processLinkPattern);

    expect(computeSpanLink(linkPatterns, span)).toEqual([
      {
        url: 'http://example.com/?startTime=1970-02-04T17%3A20%3A00.000Z',
        text: 'formatted span start',
      },
      {
        url: 'http://example.com/?from=2999999999000&to=3000000001000&span=0000spn1',
        text: 'window 3000',
      },
    ]);
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('formats numeric zero duration and startTime correctly', () => {
    const linkPatterns = [
      {
        type: 'spans',
        url: 'http://example.com/?start=#{startTime | epoch_micros_to_date_iso}&dur=#{duration | add 100}',
        text: 'zero span',
      },
    ].map(processLinkPattern);

    expect(computeSpanLink(linkPatterns, { ...span, startTime: 0, duration: 0 })).toEqual([
      {
        url: 'http://example.com/?start=1970-01-01T00%3A00%3A00.000Z&dur=100',
        text: 'zero span',
      },
    ]);
  });

  it('skips links when a required span parameter is missing or the URL is empty or unsafe', () => {
    const linkPatterns = [
      {
        type: 'spans',
        url: 'http://example.com/?op=#{operationName}',
        text: 'missing op',
      },
      {
        type: 'spans',
        url: '',
        text: 'empty url',
      },
      {
        type: 'spans',
        url: 'javascript:alert(#{spanID})',
        text: 'unsafe javascript url',
      },
      {
        type: 'spans',
        url: 'data:text/html,#{spanID}',
        text: 'unsafe data url',
      },
    ].map(processLinkPattern);

    expect(computeSpanLink(linkPatterns, { ...span, name: undefined })).toEqual([]);
  });

  it('skips patterns whose template evaluation throws URIError on lone surrogates while keeping valid links', () => {
    const linkPatterns = [
      {
        type: 'spans',
        url: 'http://example.com/?op=#{operationName}',
        text: 'broken op link',
      },
      {
        type: 'spans',
        url: 'http://example.com/?traceID=#{traceID}&spanID=#{spanID}',
        text: 'valid span link',
      },
    ].map(processLinkPattern);

    expect(computeSpanLink(linkPatterns, { ...span, name: '\ud800' })).toEqual([
      {
        url: 'http://example.com/?traceID=trc1&spanID=spn1',
        text: 'valid span link',
      },
    ]);
  });
});

describe('computeLinks()', () => {
  const linkPatterns = [
    {
      type: 'attributes',
      key: 'myKey',
      url: 'http://example.com/?myKey=#{myKey}',
      text: 'first link (#{myKey})',
    },
    {
      key: 'myOtherKey',
      url: 'http://example.com/?myKey=#{myOtherKey}&myKey=#{myKey}',
      text: 'second link (#{myOtherKey})',
    },
    {
      type: 'events',
      key: 'myThirdKey',
      url: 'http://example.com/?myKey1=#{myKey}&myKey=#{myThirdKey}&traceID=#{trace.traceID}&startTime=#{trace.startTime}',
      text: 'third link (#{myThirdKey}) for traceID - #{trace.traceID}',
    },
  ].map(processLinkPattern);

  const spans = [
    { depth: 0, resource: {}, attributes: [{ key: 'myKey', value: 'valueOfMyKey' }] },
    {
      depth: 1,
      resource: {},
      events: [
        {
          attributes: [
            { key: 'myOtherKey', value: 'valueOfMy+Other+Key' },
            { key: 'myThirdKey', value: 'valueOfThirdMyKey' },
          ],
        },
      ],
    },
  ];
  spans[1].parentSpan = spans[0];
  spans.forEach(wrapSpanAttrs);

  const trace = {
    resource: { attributes: [] },
    traceName: 'theTrace',
    traceID: 'trc1',
    spans: [],
    startTime: 1000,
    endTime: 3000,
    duration: 2000,
    services: [],
  };

  it('correctly computes links', () => {
    expect(computeLinks(linkPatterns, spans[0], spans[0].attributes, 0)).toEqual([
      {
        url: 'http://example.com/?myKey=valueOfMyKey',
        text: 'first link (valueOfMyKey)',
      },
    ]);
    expect(computeLinks(linkPatterns, spans[1], spans[1].events[0].attributes, 0)).toEqual([
      {
        url: 'http://example.com/?myKey=valueOfMy%2BOther%2BKey&myKey=valueOfMyKey',
        text: 'second link (valueOfMy+Other+Key)',
      },
    ]);
    expect(computeLinks(linkPatterns, spans[1], spans[1].events[0].attributes, 1, trace)).toEqual([
      {
        url: 'http://example.com/?myKey1=valueOfMyKey&myKey=valueOfThirdMyKey&traceID=trc1&startTime=1000',
        text: 'third link (valueOfThirdMyKey) for traceID - trc1',
      },
    ]);
  });

  it('correctly computes links for legacy patterns', () => {
    const legacyPatterns = [
      {
        type: 'tags',
        key: 'myKey',
        url: 'http://example.com/?myKey=#{myKey}',
        text: 'legacy tag link (#{myKey})',
      },
      {
        type: 'process',
        key: 'procKey',
        url: 'http://example.com/?procKey=#{procKey}',
        text: 'legacy process link (#{procKey})',
      },
      {
        type: 'logs',
        key: 'logKey',
        url: 'http://example.com/?logKey=#{logKey}',
        text: 'legacy log link (#{logKey})',
      },
    ].map(processLinkPattern);

    const span = wrapSpanAttrs({
      depth: 0,
      resource: { attributes: [{ key: 'procKey', value: 'procVal' }] },
      attributes: [{ key: 'myKey', value: 'myVal' }],
      events: [{ attributes: [{ key: 'logKey', value: 'logVal' }] }],
    });

    expect(computeLinks(legacyPatterns, span, span.attributes, 0)).toEqual([
      {
        url: 'http://example.com/?myKey=myVal',
        text: 'legacy tag link (myVal)',
      },
    ]);
    expect(computeLinks(legacyPatterns, span, span.resource.attributes, 0)).toEqual([
      {
        url: 'http://example.com/?procKey=procVal',
        text: 'legacy process link (procVal)',
      },
    ]);
    expect(computeLinks(legacyPatterns, span, span.events[0].attributes, 0)).toEqual([
      {
        url: 'http://example.com/?logKey=logVal',
        text: 'legacy log link (logVal)',
      },
    ]);
  });
});

describe('getLinks()', () => {
  const linkPatterns = [
    {
      key: 'mySpecialKey',
      url: 'http://example.com/?mySpecialKey=#{mySpecialKey}',
      text: 'special key link (#{mySpecialKey})',
    },
  ].map(processLinkPattern);
  const template = jest.spyOn(linkPatterns[0].url, 'template');

  const span = wrapSpanAttrs({
    depth: 0,
    resource: {},
    attributes: [{ key: 'mySpecialKey', value: 'valueOfMyKey' }],
  });

  let cache;

  beforeEach(() => {
    cache = new WeakMap();
    template.mockClear();
  });

  it('does not access the cache if there is no link pattern', () => {
    cache.get = jest.fn();
    const getLinks = createGetLinks([], cache);
    expect(getLinks(span, span.attributes, 0)).toEqual([]);
    expect(cache.get).not.toHaveBeenCalled();
  });

  it('returns the result from the cache', () => {
    const result = [];
    cache.set(span.attributes.entries()[0], result);
    const getLinks = createGetLinks(linkPatterns, cache);
    expect(getLinks(span, span.attributes, 0)).toBe(result);
    expect(template).not.toHaveBeenCalled();
  });

  it('adds the result to the cache', () => {
    const getLinks = createGetLinks(linkPatterns, cache);
    const result = getLinks(span, span.attributes, 0);
    expect(template).toHaveBeenCalledTimes(1);
    expect(result).toEqual([
      {
        url: 'http://example.com/?mySpecialKey=valueOfMyKey',
        text: 'special key link (valueOfMyKey)',
      },
    ]);
    expect(cache.get(span.attributes.entries()[0])).toBe(result);
  });

  it('returns trace links when valid trace is passed', () => {
    const trace = {
      resource: { attributes: [] },
      traceName: 'theTrace',
      traceID: 'trc1',
      spans: [],
      startTime: 1000,
      endTime: 2000,
      duration: 1000,
      services: [],
    };
    expect(getTraceLinks(trace)).toBeInstanceOf(Array);
  });

  it('returns span links when valid span is passed', () => {
    const origLinkPatterns = [...processedLinks];
    processedLinks.splice(0, processedLinks.length);
    try {
      const span = {
        traceID: 'trc1',
        spanID: 'spn1',
        name: 'GET /orders',
        duration: 1000,
        startTime: 1000,
      };
      expect(getSpanLinks(span)).toEqual([]);

      processedLinks.push(
        processLinkPattern({
          type: 'spans',
          url: 'https://logs.example.com/?traceID=#{traceID}&spanID=#{spanID}',
          text: 'Span logs',
        })
      );
      expect(getSpanLinks(span)).toEqual([
        {
          url: 'https://logs.example.com/?traceID=trc1&spanID=spn1',
          text: 'Span logs',
        },
      ]);
    } finally {
      processedLinks.splice(0, processedLinks.length, ...origLinkPatterns);
    }
  });
});
