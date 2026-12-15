// Copyright (c) 2023 The Jaeger Authors
// SPDX-License-Identifier: Apache-2.0

import { specToTrace } from '../../../../model/test/materializer-otlp';

/*
                                                  |
      ┌──────────┐                                |
      │ Span A   │                                |          span A
      └──────────┘                                |           /
      ++++++++++++    ┌───────────────────┐       |          /
                      │      Span B       │       |      span B
                      └───────────────────┘       |
                                                  |   (parent-child tree)
                                                  | 
Span B will be dropped.                           |
span A is on critical path(+++++)                 |
*/

const traceStart = 100;

const trace = specToTrace({
  traceID: '006c3cf93508f205006c3cf93508f205',
  serviceName: 'service-one',
  spans: [
    { spanID: '006c3cf93508f205', name: 'send', kind: 'producer', startTime: traceStart, duration: 40 },
    {
      spanID: '2dc4b796e2127e32',
      name: 'async task 1',
      parentSpanID: '006c3cf93508f205',
      serviceName: 'service-two',
      kind: 'client',
      startTime: 200,
      duration: 300,
      attributes: [{ key: 'http.method', value: 'POST' }],
    },
  ],
});

const criticalPathSections = [
  {
    spanID: '006c3cf93508f205',
    sectionStart: traceStart,
    sectionEnd: traceStart + 40,
  },
];

const test3 = {
  criticalPathSections,
  trace,
};

export default test3;
