// Copyright (c) 2023 The Jaeger Authors
// SPDX-License-Identifier: Apache-2.0

import { spanIDForWire, specToTrace } from '../../../../model/test/materializer-otlp';

/*
           ┌────────────────────────────┐           |
           │        Span A              │           |
           └────────────┬───────────────┘           |               span A
                        │                           |               /
                       ┌▼──────────────────────┐    |              /
                       │      Span B           │    |             span B  
                       └──────────▲────────────┘    |             /  
                                  │                 |            /   
                   ┌──────────────┤                 |           span C
                   │   Span C     │                 |      
                   └──────────────┘                 |       (parent-child tree)
*/

const trace = specToTrace({
  traceID: '00000000000000000000000000000006',
  serviceName: 'service-one',
  spans: [
    { spanID: 'span-A', name: 'op-A', startTime: 1, duration: 29 },
    { spanID: 'span-B', name: 'op-B', parentSpanID: 'span-A', startTime: 15, duration: 20 },
    { spanID: 'span-C', name: 'op-C', parentSpanID: 'span-B', startTime: 10, duration: 15 },
  ],
});

const criticalPathSections = [
  {
    spanID: spanIDForWire('span-B'),
    sectionStart: 25,
    sectionEnd: 30,
  },
  {
    spanID: spanIDForWire('span-C'),
    sectionStart: 15,
    sectionEnd: 25,
  },
  {
    spanID: spanIDForWire('span-A'),
    sectionStart: 1,
    sectionEnd: 15,
  },
];

const test6 = {
  criticalPathSections,
  trace,
};

export default test6;
