// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { parseTraceGraphOptionsFromUrl, stringifyTraceGraphOptions } from './graphOptions';
import { EColorBy, EDetailLevel, EGraphDirection, EGraphSpacing } from '../TraceGraph/options';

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
    ['?graphCallOrder=on', { showCallOrder: true }],
    ['?graphCallOrder=off', { showCallOrder: false }],
    ['?graphCallOrder=true', {}],
    ['?graphSpacing=compact', { spacing: EGraphSpacing.Compact }],
    ['?graphSpacing=comfortable', { spacing: EGraphSpacing.Comfortable }],
    ['?graphCombineRepeatedNodes=on', { combineRepeatedNodes: true }],
    ['?graphCombineRepeatedNodes=off', { combineRepeatedNodes: false }],
    ['?graphCombineRepeatedNodes=true', {}],
    ['?graphDirection=auto', { direction: EGraphDirection.Auto }],
    ['?graphDirection=left-to-right', { direction: EGraphDirection.LeftToRight }],
    ['?graphDirection=top-down', { direction: EGraphDirection.TopDown }],
    ['?graphDirection=TB', {}],
    [
      '?graphDetail=endpoint&graphSplitByInstance=on&graphColor=time&graphSpacing=comfortable&uiFind=cart',
      {
        detailLevel: EDetailLevel.Endpoint,
        splitByInstance: true,
        colorBy: EColorBy.Time,
        spacing: EGraphSpacing.Comfortable,
      },
    ],
    // A value that is not known leaves its option out.
    ['?graphDetail=operation&graphSplitByInstance=true&graphColor=red&graphSpacing=dense', {}],
    ['?graphDetail=Service&graphColor=selfTime&graphSpacing=Compact', {}],
    ['?graphDetail=&graphSplitByInstance&graphColor=&graphSpacing=', {}],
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
    [{ showCallOrder: true }, { graphCallOrder: 'on' }],
    [{ showCallOrder: false }, { graphCallOrder: 'off' }],
    [{ spacing: EGraphSpacing.Compact }, { graphSpacing: 'compact' }],
    [{ spacing: EGraphSpacing.Comfortable }, { graphSpacing: 'comfortable' }],
    [{ combineRepeatedNodes: true }, { graphCombineRepeatedNodes: 'on' }],
    [{ combineRepeatedNodes: false }, { graphCombineRepeatedNodes: 'off' }],
    [{ direction: EGraphDirection.Auto }, { graphDirection: 'auto' }],
    [{ direction: EGraphDirection.LeftToRight }, { graphDirection: 'left-to-right' }],
    [{ direction: EGraphDirection.TopDown }, { graphDirection: 'top-down' }],
    [
      {
        detailLevel: EDetailLevel.Endpoint,
        splitByInstance: false,
        colorBy: EColorBy.Service,
        spacing: EGraphSpacing.Compact,
      },
      {
        graphDetail: 'endpoint',
        graphSplitByInstance: 'off',
        graphColor: 'service',
        graphSpacing: 'compact',
      },
    ],
  ])('writes %j', (options, expected) => {
    expect(stringifyTraceGraphOptions(options)).toEqual(expected);
  });
});
