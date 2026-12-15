// Copyright (c) 2023 The Jaeger Authors
// SPDX-License-Identifier: Apache-2.0

import { spanIDForWire, specToTrace } from '../../../../model/test/materializer-otlp';

/*
      ┌────────────────────┐                 |
      │     Span A         │                 |                  span A
      └───┬────────────────┘                 |                  /
          │                                  |                 /         
          ▼────────────┐                     |              span B (consumer)
          │  Span B    │                     |                /
          └──────────▲─┘                     |               / 
            │        │                       |          span C
            ▼────────┐                       |              
            │ Span C │                       |
            └────────┘                       |        (parent-child tree)
                                             |              
A is a producer and B is its consumer. CriticalPath skips B and its descendants.
*/

const trace = specToTrace({
  traceID: '00000000000000000000000000000005',
  serviceName: 'service-one',
  spans: [
    { spanID: 'span-A', name: 'op-A', kind: 'producer', startTime: 1, duration: 30 },
    { spanID: 'span-B', name: 'op-B', parentSpanID: 'span-A', kind: 'consumer', startTime: 10, duration: 10 },
    { spanID: 'span-C', name: 'op-C', parentSpanID: 'span-B', startTime: 12, duration: 2 },
  ],
});

const criticalPathSections = [
  {
    spanID: spanIDForWire('span-A'),
    sectionStart: 1,
    sectionEnd: 31,
  },
];

const test5 = {
  criticalPathSections,
  trace,
};

export default test5;
