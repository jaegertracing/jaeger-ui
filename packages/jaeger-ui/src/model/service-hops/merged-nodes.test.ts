// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { specToTrace } from '../test/materializer-otlp';
import { derivationByName } from './derivations';
import { mergeVisits } from './merged-nodes';
import { splitIntoVisits } from './visits';

describe('mergeVisits', () => {
  it('lists for each merged node the indexes of the visits that it stands for', () => {
    // A calls B twice, and the first visit to B calls C.
    const trace = specToTrace({
      traceID: '4f5f97da5b4bd9a0ebeddfc55c8f3afe',
      serviceName: 'A',
      spans: [
        { spanID: '00000000000000a1', name: 'GET /', kind: 'server', startTime: 0, duration: 100 },
        {
          spanID: '00000000000000b1',
          parentSpanID: '00000000000000a1',
          serviceName: 'B',
          name: 'first',
          kind: 'server',
          startTime: 10,
          duration: 20,
        },
        {
          spanID: '00000000000000c1',
          parentSpanID: '00000000000000b1',
          serviceName: 'C',
          name: 'work',
          kind: 'server',
          startTime: 12,
          duration: 5,
        },
        {
          spanID: '00000000000000b2',
          parentSpanID: '00000000000000a1',
          serviceName: 'B',
          name: 'second',
          kind: 'server',
          startTime: 50,
          duration: 20,
        },
      ],
    });
    const visits = splitIntoVisits(trace);

    const mergedNodes = mergeVisits(visits, derivationByName('graph-by-service'));

    expect(visits.map(visit => visit.entrySpan?.spanID)).toEqual([
      '00000000000000a1',
      '00000000000000b1',
      '00000000000000c1',
      '00000000000000b2',
    ]);
    expect(mergedNodes.map(({ key, visitIndexes }) => ({ key, visitIndexes }))).toEqual([
      { key: ['A'], visitIndexes: [0] },
      { key: ['B'], visitIndexes: [1, 3] },
      { key: ['C'], visitIndexes: [2] },
    ]);
  });
});
