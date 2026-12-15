// Copyright (c) 2023 The Jaeger Authors
// SPDX-License-Identifier: Apache-2.0

import { spanIDForWire, specToTrace } from '../../../../model/test/materializer-otlp';

/*
   ┌─────────────────┐                    |
   │     Span A      │                    |                         spanA
   └───────┬─────────┘                    |                          /   
           │                              |                         /            
          ┌▼──────────────┐               |                       spanB  
          │    Span B     │               |                       /
          └─────┬─────────┘               |                      /   
                │                         |                     spanC
               ┌▼─────────────┐           |
               │    Span C    │           |             ((parent-child tree))
               └──────────────┘           |
*/

const trace = specToTrace({
  traceID: '00000000000000000000000000000007',
  serviceName: 'service-one',
  spans: [
    { spanID: 'span-A', name: 'op-A', startTime: 1, duration: 29 },
    { spanID: 'span-B', name: 'op-B', parentSpanID: 'span-A', startTime: 15, duration: 20 },
    { spanID: 'span-C', name: 'op-C', parentSpanID: 'span-B', startTime: 20, duration: 20 },
  ],
});

const criticalPathSections = [
  {
    spanID: spanIDForWire('span-C'),
    sectionStart: 20,
    sectionEnd: 30,
  },
  {
    spanID: spanIDForWire('span-B'),
    sectionStart: 15,
    sectionEnd: 20,
  },
  {
    spanID: spanIDForWire('span-A'),
    sectionStart: 1,
    sectionEnd: 15,
  },
];

const test7 = {
  criticalPathSections,
  trace,
};

export default test7;
