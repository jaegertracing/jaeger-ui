// Copyright (c) 2017 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import {
  processTemplate,
  createTestFunction,
  getParameterInAncestor,
  getParameterInTrace,
  processLinkPattern,
  computeLinks,
  createGetLinks,
  computeTraceLink,
  getTraceLinks,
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

describe('computeLinks() with scoped parameters', () => {
  const trace = { traceID: 'trc1', traceName: 'theTrace', startTime: 1000, endTime: 3000, duration: 2000 };
  let grandparent;
  let parent;
  let span;

  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    grandparent = wrapSpanAttrs({
      spanID: 'grandparent-id',
      name: 'grandparent-op',
      startTime: 1000,
      duration: 2000,
      resource: {
        serviceName: 'grandparent-svc',
        attributes: [{ key: 'region', value: 'grandparent-region' }],
      },
      attributes: [
        { key: 'shared', value: 'grandparent-shared' },
        { key: 'onlyGrandparent', value: 'grandparent-value' },
      ],
    });
    parent = wrapSpanAttrs({
      spanID: 'parent-id',
      name: 'parent-op',
      startTime: 1100,
      duration: 900,
      parentSpan: grandparent,
      resource: { serviceName: 'parent-svc', attributes: [{ key: 'host', value: 'parent-host' }] },
      attributes: [
        { key: 'shared', value: 'parent-shared' },
        { key: 'onlyParent', value: 'parent-value' },
      ],
    });
    span = wrapSpanAttrs({
      spanID: 'span-id',
      name: 'span-op',
      startTime: 1200,
      duration: 300,
      parentSpan: parent,
      resource: {
        serviceName: 'span-svc',
        attributes: [
          { key: 'zone', value: 'span-zone' },
          { key: 'shared', value: 'process-shared' },
        ],
      },
      attributes: [
        { key: 'shared', value: 'span-shared' },
        { key: 'zero', value: 0 },
      ],
      events: [{ attributes: [{ key: 'shared', value: 'event-shared' }] }],
    });
  });

  afterEach(() => {
    console.warn.mockRestore();
  });

  // Returns the value that `#{parameter}` resolves to in a pattern applied to the first of `items`, or
  // undefined when the parameter is missing and the link is therefore skipped.
  function resolve(parameter, items = span.events[0].attributes, ofSpan = span) {
    const pattern = processLinkPattern({ url: 'http://example.com', text: `#{${parameter}}` });
    return computeLinks([pattern], ofSpan, items, 0, trace)[0]?.text;
  }

  it.each([
    // span. reads the current span only, and skips the event that the pattern is applied to
    ['span.shared', 'span-shared'],
    ['span.zone', 'span-zone'],
    ['span.zero', '0'],
    ['span.spanID', 'span-id'],
    ['span.operationName', 'span-op'],
    ['span.serviceName', 'span-svc'],
    ['span.startTime', '1200'],
    ['span.duration', '300'],
    ['span.onlyParent', undefined],
    // process. reads the resource of the current span only
    ['process.shared', 'process-shared'],
    ['process.zone', 'span-zone'],
    ['process.zero', undefined],
    ['process.host', undefined],
    // parent. reads the parent span only
    ['parent.shared', 'parent-shared'],
    ['parent.host', 'parent-host'],
    ['parent.spanID', 'parent-id'],
    ['parent.serviceName', 'parent-svc'],
    ['parent.zone', undefined],
    ['parent.onlyGrandparent', undefined],
    // ancestor. walks up from the parent
    ['ancestor.shared', 'parent-shared'],
    ['ancestor.onlyGrandparent', 'grandparent-value'],
    ['ancestor.region', 'grandparent-region'],
    ['ancestor.serviceName', 'parent-svc'],
    ['ancestor.zone', undefined],
    // span. is optional in front of the other scopes
    ['span.process.shared', 'process-shared'],
    ['span.parent.shared', 'parent-shared'],
    ['span.ancestor.onlyGrandparent', 'grandparent-value'],
    // trace. does not change
    ['trace.traceID', 'trc1'],
  ])('resolves #{%s} to %s', (parameter, expected) => {
    expect(resolve(parameter)).toBe(expected);
  });

  it.each([
    ['shared', 'event-shared'],
    ['zone', 'span-zone'],
    ['onlyParent', 'parent-value'],
    ['onlyGrandparent', 'grandparent-value'],
    ['operationName', 'span-op'],
    ['serviceName', undefined],
  ])('keeps the lookup of the unqualified #{%s}', (parameter, expected) => {
    expect(resolve(parameter)).toBe(expected);
  });

  it.each(['parent.shared', 'parent.serviceName', 'ancestor.shared', 'ancestor.serviceName'])(
    'skips the link when #{%s} is used on a root span',
    parameter => {
      expect(resolve(parameter, grandparent.attributes, grandparent)).toBeUndefined();
    }
  );

  describe('when the parameter is also the full key of an attribute', () => {
    it('prefers the process.pid attribute to the pid of the process', () => {
      span.resource.attributes = makeAttributes([
        { key: 'pid', value: 'scoped' },
        { key: 'process.pid', value: 'literal' },
      ]);
      expect(resolve('process.pid')).toBe('literal');
      expect(resolve('span.process.pid')).toBe('literal');
      expect(resolve('process.pid', span.resource.attributes)).toBe('literal');
      expect(resolve('span.process.pid', span.resource.attributes)).toBe('literal');
    });

    it('still finds the process.pid attribute of an ancestor, as before scopes existed', () => {
      parent.resource.attributes = makeAttributes([{ key: 'process.pid', value: 'parent-pid' }]);
      expect(resolve('process.pid')).toBe('parent-pid');
    });

    it('prefers the span.kind attribute of the current span to its kind attribute', () => {
      span.attributes = makeAttributes([
        { key: 'kind', value: 'scoped' },
        { key: 'span.kind', value: 'literal' },
      ]);
      expect(resolve('span.kind')).toBe('literal');
    });

    it('does not take the span.kind attribute of an ancestor', () => {
      parent.attributes = makeAttributes([{ key: 'span.kind', value: 'server' }]);
      expect(resolve('span.kind')).toBeUndefined();
    });

    it.each(['parent.id', 'ancestor.id'])('prefers the %s attribute to the scope', key => {
      span.attributes = makeAttributes([{ key, value: 'literal' }]);
      parent.attributes = makeAttributes([{ key: 'id', value: 'scoped' }]);
      expect(resolve(key)).toBe('literal');
    });
  });

  // Spans can share a resource, and createGetLinks() caches the links of an attribute by its object, so the
  // links of a resource attribute must not depend on the span.
  describe('in patterns for resource attributes', () => {
    it.each([
      ['process.zone', 'span-zone'],
      ['span.process.zone', 'span-zone'],
      ['trace.traceID', 'trc1'],
      ['span.spanID', undefined],
      ['span.zone', undefined],
      ['parent.shared', undefined],
      ['ancestor.shared', undefined],
    ])('resolves #{%s} to %s', (parameter, expected) => {
      expect(resolve(parameter, span.resource.attributes)).toBe(expected);
    });
  });

  it('encodes a scoped value in the url', () => {
    parent.attributes = makeAttributes([{ key: 'path', value: 'a/b c' }]);
    const pattern = processLinkPattern({ url: 'http://example.com/#{parent.path}', text: '#{parent.path}' });
    expect(computeLinks([pattern], span, span.attributes, 0, trace)).toEqual([
      { url: 'http://example.com/a%2Fb%20c', text: 'a/b c' },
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
});
