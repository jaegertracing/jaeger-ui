// Copyright (c) 2023 The Jaeger Authors
// SPDX-License-Identifier: Apache-2.0

import { spanIDForWire, specToTrace } from '../../../../model/test/materializer-otlp';

/*
                    ┌──────────┐        |
                    │ Span A   │        |                 span A
                    └──────────┘        |                  /
                    ++++++++++++        |                 /
    ┌────────────┐                      |              span B
    │  Span B    │                      |               
    └────────────┘                      |      (parent-child tree)
spanB will be dropped.                  |
span A is on critical path(+++++)       |
*/

const trace = specToTrace({
  traceID: '00000000000000000000000000000009',
  serviceName: 'service-one',
  spans: [
    { spanID: 'span-A', name: 'op-A', startTime: 10, duration: 20 },
    { spanID: 'span-B', name: 'op-B', parentSpanID: 'span-A', startTime: 1, duration: 4 },
  ],
});

const criticalPathSections = [
  {
    spanID: spanIDForWire('span-A'),
    sectionStart: 10,
    sectionEnd: 30,
  },
];

const test9 = {
  criticalPathSections,
  trace,
};

export default test9;
