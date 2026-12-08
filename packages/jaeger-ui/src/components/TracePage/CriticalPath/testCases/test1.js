// Copyright (c) 2023 The Jaeger Authors
// SPDX-License-Identifier: Apache-2.0

import { spanIDForWire, specToTrace } from '../../../../model/test/materializer-otlp';

/*

     ┌──────────────────────────────────────┐       |            
     │             Span C                   │       |          
     └──┬──────────▲─────────┬──────────▲───┘       |           span C
     +++│          │+++++++++│          │++++       |           /    \
        │          │         │          │           |          /      \
        ▼──────────┤         ▼──────────┤           |       span D     span E
        │ Span D   │         │ Span E   │           |
        └──────────┘         └──────────┘           |      (parent-child tree)
        +++++++++++          ++++++++++++           |


Here +++++ are critical path sections
*/
const trace = specToTrace({
  traceID: '00000000000000000000000000000001',
  serviceName: 'customers-service',
  spans: [
    { spanID: 'span-E', name: 'operation E', parentSpanID: 'span-C', startTime: 50, duration: 10 },
    { spanID: 'span-C', name: 'operation C', startTime: 1, duration: 100 },
    { spanID: 'span-D', name: 'operation D', parentSpanID: 'span-C', startTime: 20, duration: 20 },
  ],
});

const criticalPathSections = [
  {
    spanID: spanIDForWire('span-C'),
    sectionStart: 60,
    sectionEnd: 101,
  },
  {
    spanID: spanIDForWire('span-E'),
    sectionStart: 50,
    sectionEnd: 60,
  },
  {
    spanID: spanIDForWire('span-C'),
    sectionStart: 40,
    sectionEnd: 50,
  },
  {
    spanID: spanIDForWire('span-D'),
    sectionStart: 20,
    sectionEnd: 40,
  },
  {
    spanID: spanIDForWire('span-C'),
    sectionStart: 1,
    sectionEnd: 20,
  },
];

const test1 = {
  criticalPathSections,
  trace,
};

export default test1;
