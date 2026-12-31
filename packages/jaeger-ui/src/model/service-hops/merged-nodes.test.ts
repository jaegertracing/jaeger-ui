// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { traceOfSpans } from '../test/traceOfSpans';
import { derivationByName } from './derivations';
import { mergeServiceNodes } from './merged-nodes';
import { splitIntoServiceNodes } from './service-nodes';

describe('mergeServiceNodes', () => {
  it('lists for each merged node the indexes of the service nodes that it stands for', () => {
    // A calls B twice, and B calls C while it handles the first of the two calls.
    const serviceNodes = splitIntoServiceNodes(
      traceOfSpans([
        { id: 'a1', service: 'A', start: 0, end: 100 },
        { id: 'b1', parent: 'a1', service: 'B', start: 10, end: 30 },
        { id: 'c1', parent: 'b1', service: 'C', start: 12, end: 17 },
        { id: 'b2', parent: 'a1', service: 'B', start: 50, end: 70 },
      ])
    );

    const mergedNodes = mergeServiceNodes(serviceNodes, derivationByName('graph-by-service'));

    expect(serviceNodes.map(serviceNode => serviceNode.endpoint)).toEqual(['a1', 'b1', 'c1', 'b2']);
    expect(mergedNodes.map(({ key, serviceNodeIndexes }) => ({ key, serviceNodeIndexes }))).toEqual([
      { key: ['A'], serviceNodeIndexes: [0] },
      { key: ['B'], serviceNodeIndexes: [1, 3] },
      { key: ['C'], serviceNodeIndexes: [2] },
    ]);
  });
});
