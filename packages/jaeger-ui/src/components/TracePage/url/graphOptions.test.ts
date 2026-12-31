// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { parseTraceGraphOptionsFromUrl, stringifyTraceGraphOptions } from './graphOptions';
import { EColorBy, EDetailLevel, EGraphDirection, EGraphSpacing } from '../TraceGraph/options';

describe('the options of the trace graph in the URL', () => {
  it.each([
    ['', {}],
    ['graphDetail=service', { detailLevel: EDetailLevel.Service }],
    ['graphDetail=endpoint', { detailLevel: EDetailLevel.Endpoint }],
    ['graphDetail=span', { detailLevel: EDetailLevel.Span }],
    ['graphSplitByInstance=on', { splitByInstance: true }],
    ['graphSplitByInstance=off', { splitByInstance: false }],
    ['graphCombineRepeatedNodes=on', { combineRepeatedNodes: true }],
    ['graphCombineRepeatedNodes=off', { combineRepeatedNodes: false }],
    ['graphColor=service', { colorBy: EColorBy.Service }],
    ['graphColor=time', { colorBy: EColorBy.Time }],
    ['graphColor=selftime', { colorBy: EColorBy.SelfTime }],
    ['graphCallOrder=on', { showCallOrder: true }],
    ['graphCallOrder=off', { showCallOrder: false }],
    ['graphDirection=auto', { direction: EGraphDirection.Auto }],
    ['graphDirection=left-to-right', { direction: EGraphDirection.LeftToRight }],
    ['graphDirection=top-down', { direction: EGraphDirection.TopDown }],
    ['graphSpacing=compact', { spacing: EGraphSpacing.Compact }],
    ['graphSpacing=comfortable', { spacing: EGraphSpacing.Comfortable }],
    ['graphDetail=span&graphColor=time', { detailLevel: EDetailLevel.Span, colorBy: EColorBy.Time }],
  ])('are read from and written to the query "%s"', (query, options) => {
    expect(parseTraceGraphOptionsFromUrl(query)).toEqual(options);
    expect(new URLSearchParams(stringifyTraceGraphOptions(options)).toString()).toBe(query);
  });

  it.each([
    ['a parameter of another feature', '?uiFind=cart&timeline=off', {}],
    ['a value that is not known', '?graphDetail=operation&graphSplitByInstance=true&graphColor=red', {}],
    ['a spacing or a direction that is not known', '?graphSpacing=dense&graphDirection=TB', {}],
    ['a value in another case', '?graphDetail=Service&graphColor=selfTime', {}],
    ['a value after the first one', '?graphDetail=span&graphDetail=service', { detailLevel: 'span' }],
  ])('are read without %s', (_description, search, expected) => {
    expect(parseTraceGraphOptionsFromUrl(search)).toEqual(expected);
  });
});
