// Copyright (c) 2023 The Jaeger Authors
// SPDX-License-Identifier: Apache-2.0

import { spanIDForWire, specToTrace } from '../../../../model/test/materializer-otlp';

/*
    ┌──────────┐                         |
    │ Span A   │                         |  
    └──────────┘                         |
    ++++++++++++  ┌────────────┐         |              span A
                  │  Span B    │         |              /    
                  └┬───────▲───┘         |             /      
                   │       │             |           span B
                   │       │             |            /
                   ▼───────┤             |           /
                   │Span C │             |         span C
                   └───────┘             |
                                         |   (parent-child tree)
Both spanB and spanC will be dropped.    |
span A is on critical path(+++++)        |
*/

const trace = specToTrace({
  traceID: '00000000000000000000000000000004',
  serviceName: 'service-one',
  spans: [
    { spanID: 'span-A', name: 'op-A', startTime: 1, duration: 30 },
    { spanID: 'span-B', name: 'op-B', parentSpanID: 'span-A', startTime: 40, duration: 40 },
    { spanID: 'span-c', name: 'op-C', parentSpanID: 'span-B', startTime: 50, duration: 10 },
  ],
});

const criticalPathSections = [
  {
    spanID: spanIDForWire('span-A'),
    sectionStart: 1,
    sectionEnd: 31,
  },
];

const test4 = {
  criticalPathSections,
  trace,
};

export default test4;
