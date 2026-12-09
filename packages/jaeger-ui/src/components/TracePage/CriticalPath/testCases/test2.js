// Copyright (c) 2023 The Jaeger Authors
// SPDX-License-Identifier: Apache-2.0

import { spanIDForWire, specToTrace } from '../../../../model/test/materializer-otlp';

/*                                                       |
 ┌─────────────────────────────────────────────────┐     |
 │                      Span X                     │     |
 └──────┬───────┬─────────────────▲──────▲─────────┘     |           
 +++++++│+++++++│                 │      |++++++++++     |            span X       
        ▼───────┼─────────────────┤      |               |           /     \
        │       │ Span A          │      |               |          /       \
        └───────┼─────────────────┘      |               |      span A     span C
                │                        |               |
                │                        |               |
                ▼────────────────────────┤               |     (parent-child tree)
                │         Span C         │               | 
                └────────────────────────┘               |
                ++++++++++++++++++++++++++               |
                                                         |
Here ++++++ is critical path                             |
*/
const trace = specToTrace({
  traceID: '00000000000000000000000000000002',
  serviceName: 'service1',
  spans: [
    { spanID: 'span-X', name: 'op1', startTime: 1, duration: 100 },
    { spanID: 'span-A', name: 'op2', parentSpanID: 'span-X', startTime: 10, duration: 40 },
    { spanID: 'span-C', name: 'op3', parentSpanID: 'span-X', startTime: 20, duration: 40 },
  ],
});

const criticalPathSections = [
  {
    spanID: spanIDForWire('span-X'),
    sectionStart: 60,
    sectionEnd: 101,
  },
  {
    spanID: spanIDForWire('span-C'),
    sectionStart: 20,
    sectionEnd: 60,
  },
  {
    spanID: spanIDForWire('span-X'),
    sectionStart: 1,
    sectionEnd: 20,
  },
];

const test2 = {
  criticalPathSections,
  trace,
};

export default test2;
