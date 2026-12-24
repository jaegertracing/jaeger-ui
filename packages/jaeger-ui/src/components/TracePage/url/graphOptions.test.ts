// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { parseTraceGraphOptionsFromUrl, stringifyTraceGraphOptions } from './graphOptions';
import { EColorBy, EDetailLevel } from '../TraceGraph/options';

describe('parseTraceGraphOptionsFromUrl', () => {
  it.each([
    ['', {}],
    ['?uiFind=cart&timeline=off', {}],
    ['?graphDetail=service', { detailLevel: EDetailLevel.Service }],
    ['?graphDetail=endpoint', { detailLevel: EDetailLevel.Endpoint }],
    ['graphDetail=span', { detailLevel: EDetailLevel.Span }],
    ['?graphSplitByInstance=on', { splitByInstance: true }],
    ['?graphSplitByInstance=off', { splitByInstance: false }],
    ['?graphColor=service', { colorBy: EColorBy.Service }],
    ['?graphColor=time', { colorBy: EColorBy.Time }],
    ['?graphColor=selftime', { colorBy: EColorBy.SelfTime }],
    [
      '?graphDetail=endpoint&graphSplitByInstance=on&graphColor=time&uiFind=cart',
      { detailLevel: EDetailLevel.Endpoint, splitByInstance: true, colorBy: EColorBy.Time },
    ],
    // A value that is not known leaves its option out.
    ['?graphDetail=operation&graphSplitByInstance=true&graphColor=red', {}],
    ['?graphDetail=Service&graphColor=selfTime', {}],
    ['?graphDetail=&graphSplitByInstance&graphColor=', {}],
    // A repeated parameter has its first value.
    ['?graphDetail=span&graphDetail=service', { detailLevel: EDetailLevel.Span }],
    ['?graphColor=red&graphColor=time', {}],
  ])('parses %j', (search, expected) => {
    expect(parseTraceGraphOptionsFromUrl(search)).toEqual(expected);
  });
});

describe('stringifyTraceGraphOptions', () => {
  it.each([
    [{}, {}],
    [{ detailLevel: EDetailLevel.Service }, { graphDetail: 'service' }],
    [{ detailLevel: EDetailLevel.Span }, { graphDetail: 'span' }],
    [{ splitByInstance: true }, { graphSplitByInstance: 'on' }],
    [{ splitByInstance: false }, { graphSplitByInstance: 'off' }],
    [{ colorBy: EColorBy.SelfTime }, { graphColor: 'selftime' }],
    [
      { detailLevel: EDetailLevel.Endpoint, splitByInstance: false, colorBy: EColorBy.Service },
      { graphDetail: 'endpoint', graphSplitByInstance: 'off', graphColor: 'service' },
    ],
  ])('writes %j', (options, expected) => {
    expect(stringifyTraceGraphOptions(options)).toEqual(expected);
  });
});
