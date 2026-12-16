// Copyright (c) 2023 The Jaeger Authors
// SPDX-License-Identifier: Apache-2.0

import { spanIDForWire, specToTrace } from '../../../../model/test/materializer-otlp';

/*
             ┌─────────────────┐                 |
             │     Span A      │                 |                         spanA
             └─────────────────┘                 |                          /   
                                                 |                         /            
          ┌──────────────────────┐               |                       spanB (CHILD_OF) 
          │        Span B        │               |                       
          └──────────────────────┘               |              ((parent-child tree))      
*/

const trace = specToTrace({
  traceID: '00000000000000000000000000000008',
  serviceName: 'service-one',
  spans: [
    { spanID: 'span-A', name: 'op-A', startTime: 10, duration: 20 },
    { spanID: 'span-B', name: 'op-B', parentSpanID: 'span-A', startTime: 5, duration: 30 },
  ],
});

const criticalPathSections = [
  {
    spanID: spanIDForWire('span-B'),
    sectionStart: 10,
    sectionEnd: 30,
  },
];

const test8 = {
  criticalPathSections,
  trace,
};

export default test8;
