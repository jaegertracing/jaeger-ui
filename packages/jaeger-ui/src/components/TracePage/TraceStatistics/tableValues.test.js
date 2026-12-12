// Copyright (c) 2020 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { specToTrace } from '../../../model/test/materializer-otlp';
import { getColumnValues, getColumnValuesSecondDropdown } from './tableValues';

const databaseQueryAttributes = sql => [
  { key: 'database', value: 'jdbc:hsqldb:mem:testdb' },
  { key: 'sql', value: sql },
];

const transformedTrace = specToTrace({
  traceID: '4766f1209f70a5e2e55417fc296fd101',
  serviceName: 'api-gateway',
  spans: [
    {
      spanID: '150c193cf155b46b',
      name: 'GET /api/customer/owners/8/pets/10',
      startTime: 1579070675083000,
      duration: 4902,
    },
    {
      spanID: '22be69e72cbcde0b',
      name: 'GET /owners/8/pets/10',
      parentSpanID: '150c193cf155b46b',
      startTime: 1579070675083820,
      duration: 2499,
    },
    {
      spanID: 'e821b549888cbc3b',
      name: 'GET /owners/8/pets/10',
      parentSpanID: '22be69e72cbcde0b',
      serviceName: 'customers-service',
      startTime: 1579070675084200,
      duration: 1739,
    },
    {
      spanID: '4085dddb47429851',
      name: 'HikariProxyPreparedStatement.executeQuery',
      parentSpanID: 'e821b549888cbc3b',
      serviceName: 'customers-service',
      startTime: 1579070675085059,
      duration: 21,
      attributes: databaseQueryAttributes('select * from test'),
    },
    {
      spanID: '622a5079b565623e',
      name: 'HikariProxyPreparedStatement.executeQuery',
      parentSpanID: 'e821b549888cbc3b',
      serviceName: 'customers-service',
      startTime: 1579070675085840,
      duration: 52,
      attributes: databaseQueryAttributes('select * from pet'),
    },
  ],
});

const traceID = '006c3cf93508f205006c3cf93508f205';
const rootSpanID = '006c3cf93508f205';
// The root span is in service-one, and the listed spans are its children in service-two.
const rootWithChildrenTrace = (root, children) =>
  specToTrace({
    traceID,
    serviceName: 'service-one',
    spans: [
      { spanID: rootSpanID, name: 'send', ...root },
      ...children.map(child => ({ parentSpanID: rootSpanID, serviceName: 'service-two', ...child })),
    ],
  });

const customerQuerySpan = (spanID, parentSpanID, startTime, duration) => ({
  spanID,
  parentSpanID,
  startTime,
  duration,
  serviceName: 'customers-service',
  name: 'HikariProxyPreparedStatement.executeQuery',
});

const ownersSpanID = '0000000000000030';
const overlappingSpansSpec = {
  traceID: '00000000000000000000000000000001',
  serviceName: 'api-gateway',
  spans: [
    {
      spanID: '0000000000000020',
      name: 'GET /owners',
      parentSpanID: '0000000000000010',
      startTime: 476,
      duration: 2977,
    },
    {
      spanID: '0000000000000010',
      name: 'GET /api/customer/owners',
      startTime: 100,
      duration: 3720,
    },
    customerQuerySpan('0000000000000040', ownersSpanID, 1955, 19),
    customerQuerySpan('0000000000000050', ownersSpanID, 1957, 14),
    customerQuerySpan('0000000000000060', ownersSpanID, 1954, 20),
    customerQuerySpan('0000000000000070', ownersSpanID, 1957, 15),
    customerQuerySpan('0000000000000080', ownersSpanID, 1957, 15),
    customerQuerySpan('0000000000000090', ownersSpanID, 1957, 15),
    customerQuerySpan('00000000000000a0', ownersSpanID, 1957, 14),
    customerQuerySpan('00000000000000b0', ownersSpanID, 1956, 17),
    customerQuerySpan('00000000000000c0', ownersSpanID, 1949, 31),
    {
      spanID: ownersSpanID,
      name: 'GET /owners',
      parentSpanID: '0000000000000020',
      serviceName: 'customers-service',
      startTime: 1116,
      duration: 1696,
    },
  ],
};

const groupedSpansSpec = {
  ...overlappingSpansSpec,
  spans: [
    ...overlappingSpansSpec.spans,
    customerQuerySpan('00000000000000d0', ownersSpanID, 1997, 40),
    customerQuerySpan('00000000000000e0', ownersSpanID, 1997, 40),
    customerQuerySpan('00000000000000f0', ownersSpanID, 1997, 40),
  ],
};

const groupedSpansWithExtraChildrenSpec = {
  ...groupedSpansSpec,
  spans: [
    ...groupedSpansSpec.spans,
    customerQuerySpan('0000000000000100', ownersSpanID, 2622, 46),
    customerQuerySpan('0000000000000110', ownersSpanID, 2758, 19),
  ],
};

const transformedTraceSpanAmongEachOthe = specToTrace(overlappingSpansSpec);
const transformedTraceSpanAmongEachOtheGrouped = specToTrace(groupedSpansSpec);
const transformedTraceSpanAmongEachOtheGroupedAndSpans = specToTrace(groupedSpansWithExtraChildrenSpec);

const customerRequestSpanID = '0000000000000030';
const transformedTraceSpanLongerAsParent = specToTrace({
  traceID: '00000000000000000000000000000002',
  serviceName: 'customers-service',
  spans: [
    customerQuerySpan('0000000000000070', customerRequestSpanID, 7481, 415),
    customerQuerySpan('0000000000000080', customerRequestSpanID, 8466, 143),
    {
      spanID: customerRequestSpanID,
      name: 'GET /owners/8/pets/10',
      parentSpanID: '0000000000000020',
      startTime: 2882,
      duration: 7229,
    },
    {
      spanID: '0000000000000040',
      name: 'GET /owners/8/pets/10',
      parentSpanID: '0000000000000020',
      startTime: 2882,
      duration: 7229,
    },
    {
      spanID: '0000000000000050',
      name: 'GET /owners/8/pets/10',
      parentSpanID: '0000000000000020',
      startTime: 10180,
      duration: 1500,
    },
    {
      spanID: '0000000000000060',
      name: 'GET /owners/8/pets/10',
      parentSpanID: '0000000000000020',
      startTime: 10540,
      duration: 3500,
    },
    {
      spanID: '0000000000000020',
      name: 'GET /owners/8/pets/10',
      parentSpanID: '0000000000000010',
      serviceName: 'api-gateway',
      startTime: 1736,
      duration: 9521,
    },
    {
      spanID: '0000000000000010',
      name: 'GET /api/customer/owners/8/pets/10',
      serviceName: 'api-gateway',
      startTime: 100,
      duration: 12887,
    },
  ],
});
const transformedTraceWithOverlappingChildrenLongerThanParent = rootWithChildrenTrace(
  { startTime: 100, duration: 40 },
  [
    { spanID: '4570ab68826f43f9', name: 'short child span', startTime: 115, duration: 10 },
    { spanID: '2dc4b796e2127e32', name: 'async task 1', startTime: 200, duration: 300 },
    { spanID: '5d423585b4c63d48', name: 'async task 2', startTime: 300, duration: 100 },
  ]
);
const transformedTraceWithTwoNonOverlappingChildren = rootWithChildrenTrace(
  { startTime: 100, duration: 40 },
  [
    { spanID: '2dc4b796e2127e32', name: 'non-overlapping child', startTime: 110, duration: 10 },
    { spanID: '5d423585b4c63d48', name: 'async task 2', startTime: 500, duration: 100 },
  ]
);
const transformedTraceWithOverlappingChildren = rootWithChildrenTrace(
  { startTime: 1679437737490189, duration: 36 },
  [
    { spanID: '5d423585b4c63d48', name: 'async task 1', startTime: 1679437737490192, duration: 40 },
    { spanID: '2dc4b796e2127e32', name: 'shorter than parent', startTime: 1679437737490194, duration: 8 },
  ]
);
const transformedtraceWithSingleChildLongerThanParentAndStartsAfterParent = rootWithChildrenTrace(
  { kind: 'producer', startTime: 100, duration: 40 },
  [
    {
      spanID: '2dc4b796e2127e32',
      name: 'async task 1',
      kind: 'client',
      startTime: 200,
      duration: 300,
      attributes: [{ key: 'http.method', value: 'POST' }],
    },
  ]
);
const transformedTraceWithThreeShortChildren = rootWithChildrenTrace(
  { startTime: 1679437737490189, duration: 36 },
  [
    { spanID: '2dc4b796e2127e32', name: 'overlapping child 1', startTime: 1679437737490192, duration: 10 },
    { spanID: '5d423585b4c63d48', name: 'overlapping child 2', startTime: 1679437737490198, duration: 8 },
    { spanID: '4570ab68826f43f9', name: 'longer child', startTime: 1679437737490205, duration: 18 },
  ]
);
const transformedTraceWithTwoChildrenStartedAtTraceStart = rootWithChildrenTrace(
  { startTime: 1679437737490189, duration: 36 },
  [
    { spanID: '2dc4b796e2127e32', name: 'async task 1', startTime: 1679437737490189, duration: 79182 },
    { spanID: '5d423585b4c63d48', name: 'async task 2', startTime: 1679437737490189, duration: 12 },
  ]
);

const transformedTraceWithMultipleSpansWithTheSameValueInDifferentTags = specToTrace({
  traceID,
  serviceName: 'service-one',
  spans: [
    { spanID: rootSpanID, name: 'send', startTime: 100, duration: 40 },
    {
      spanID: '2dc4b796e2127e32',
      name: 'span with test',
      startTime: 110,
      duration: 10,
      attributes: [
        { key: 'app.test', value: '1' },
        { key: 'app.test-group2', value: 'group2' },
      ],
    },
    {
      spanID: '2dc4b796e2127e33',
      name: 'another span with test',
      startTime: 110,
      duration: 10,
      attributes: [
        { key: 'app.test', value: '1' },
        { key: 'app.test-group3', value: 'group2' },
      ],
    },
    {
      spanID: '5d423585b4c63d48',
      name: 'span with test1',
      startTime: 500,
      duration: 100,
      attributes: [{ key: 'app.test1', value: '1' }],
    },
  ],
});

describe('tableValues', () => {
  it("getColumnValuesSecondDropdown doesn't return duplicated data when input contains details", () => {
    let resultArray = getColumnValues('Service Name', transformedTrace, false);

    resultArray = getColumnValuesSecondDropdown(
      resultArray,
      'Service Name',
      'Operation Name',
      transformedTrace
    );

    expect(resultArray.length).toBe(6);

    resultArray = getColumnValuesSecondDropdown(
      resultArray,
      'Service Name',
      'Operation Name',
      transformedTrace
    );

    expect(resultArray.length).toBe(6);
  });

  it('get values only first nameSelector is selected (Service Name)', () => {
    const resultArray = getColumnValues('Service Name', transformedTrace, false);

    expect(resultArray[0].count).toBe(2);
    expect(resultArray[0].total).toBe(7.4);
    expect(resultArray[0].avg).toBe(3.7);
    expect(resultArray[0].min).toBe(2.5);
    expect(resultArray[0].max).toBe(4.9);
    expect(resultArray[0].selfTotal).toBe(3.16);
    expect(resultArray[0].selfAvg).toBe(1.58);
    expect(resultArray[0].selfMin).toBe(0.76);
    expect(resultArray[0].selfMax).toBe(2.4);
    expect(resultArray[0].percent).toBe(64.52);

    expect(resultArray[1].count).toBe(3);
    expect(resultArray[1].total).toBe(1.81);
    expect(resultArray[1].avg).toBe(0.6);
    expect(resultArray[1].min).toBe(0.02);
    expect(resultArray[1].max).toBe(1.74);
    expect(resultArray[1].selfTotal).toBe(1.74);
    expect(resultArray[1].selfAvg).toBe(0.58);
    expect(resultArray[1].selfMin).toBe(0.02);
    expect(resultArray[1].selfMax).toBe(1.67);
    expect(resultArray[1].percent).toBe(35.48);
  });

  it('get values only first dropdown is selected (Operation Name', () => {
    const resultArray = getColumnValues('Operation Name', transformedTrace, false);

    expect(resultArray[0].count).toBe(1);
    expect(resultArray[0].total).toBe(4.9);
    expect(resultArray[0].avg).toBe(4.9);
    expect(resultArray[0].min).toBe(4.9);
    expect(resultArray[0].max).toBe(4.9);
    expect(resultArray[0].selfTotal).toBe(2.4);
    expect(resultArray[0].selfAvg).toBe(2.4);
    expect(resultArray[0].selfMin).toBe(2.4);
    expect(resultArray[0].selfMax).toBe(2.4);
    expect(resultArray[0].percent).toBe(49.02);

    expect(resultArray[1].count).toBe(2);
    expect(resultArray[1].total).toBe(4.24);
    expect(resultArray[1].avg).toBe(2.12);
    expect(resultArray[1].min).toBe(1.74);
    expect(resultArray[1].max).toBe(2.5);
    expect(resultArray[1].selfTotal).toBe(2.43);
    expect(resultArray[1].selfAvg).toBe(1.21);
    expect(resultArray[1].selfMin).toBe(0.76);
    expect(resultArray[1].selfMax).toBe(1.67);
    expect(resultArray[1].percent).toBe(49.49);

    expect(resultArray[2].count).toBe(2);
    expect(resultArray[2].total).toBe(0.07);
    expect(resultArray[2].avg).toBe(0.04);
    expect(resultArray[2].min).toBe(0.02);
    expect(resultArray[2].max).toBe(0.05);
    expect(resultArray[2].selfTotal).toBe(0.07);
    expect(resultArray[2].selfAvg).toBe(0.04);
    expect(resultArray[2].selfMin).toBe(0.02);
    expect(resultArray[2].selfMax).toBe(0.05);
    expect(resultArray[2].percent).toBe(1.49);
  });

  it('get values only first dropdown is selected (Tag)', () => {
    const resultArray = getColumnValues('database', transformedTrace, false);

    expect(resultArray[0].count).toBe(2);
    expect(resultArray[0].total).toBe(0.07);
    expect(resultArray[0].avg).toBe(0.04);
    expect(resultArray[0].min).toBe(0.02);
    expect(resultArray[0].max).toBe(0.05);
    expect(resultArray[0].selfTotal).toBe(0.07);
    expect(resultArray[0].selfAvg).toBe(0.04);
    expect(resultArray[0].selfMin).toBe(0.02);
    expect(resultArray[0].selfMax).toBe(0.05);
    expect(resultArray[0].percent).toBe(1.49);

    expect(resultArray[1].count).toBe(3);
    expect(resultArray[1].total).toBe(9.14);
    expect(resultArray[1].avg).toBe(3.05);
    expect(resultArray[1].min).toBe(1.74);
    expect(resultArray[1].max).toBe(4.9);
    expect(resultArray[1].selfTotal).toBe(4.83);
    expect(resultArray[1].selfAvg).toBe(1.61);
    expect(resultArray[1].selfMin).toBe(0.76);
    expect(resultArray[1].selfMax).toBe(2.4);
    expect(resultArray[1].percent).toBe(98.51);
  });

  it('get values two dropdowns are selected (Service Name, Operation Name', () => {
    let resultArray = getColumnValues('Service Name', transformedTrace, false);

    resultArray = getColumnValuesSecondDropdown(
      resultArray,
      'Service Name',
      'Operation Name',
      transformedTrace
    );

    expect(resultArray[0].count).toBe(2);
    expect(resultArray[0].total).toBe(7.4);
    expect(resultArray[0].avg).toBe(3.7);
    expect(resultArray[0].min).toBe(2.5);
    expect(resultArray[0].max).toBe(4.9);
    expect(resultArray[0].selfTotal).toBe(3.16);
    expect(resultArray[0].selfAvg).toBe(1.58);
    expect(resultArray[0].selfMin).toBe(0.76);
    expect(resultArray[0].selfMax).toBe(2.4);
    expect(resultArray[0].percent).toBe(64.52);

    expect(resultArray[1].count).toBe(1);
    expect(resultArray[1].total).toBe(4.9);
    expect(resultArray[1].avg).toBe(4.9);
    expect(resultArray[1].min).toBe(4.9);
    expect(resultArray[1].max).toBe(4.9);
    expect(resultArray[1].selfTotal).toBe(2.4);
    expect(resultArray[1].selfAvg).toBe(2.4);
    expect(resultArray[1].selfMin).toBe(2.4);
    expect(resultArray[1].selfMax).toBe(2.4);
    expect(resultArray[1].percent).toBe(49.02);

    expect(resultArray[2].count).toBe(1);
    expect(resultArray[2].total).toBe(2.5);
    expect(resultArray[2].avg).toBe(2.5);
    expect(resultArray[2].min).toBe(2.5);
    expect(resultArray[2].max).toBe(2.5);
    expect(resultArray[2].selfTotal).toBe(0.76);
    expect(resultArray[2].selfAvg).toBe(0.76);
    expect(resultArray[2].selfMin).toBe(0.76);
    expect(resultArray[2].selfMax).toBe(0.76);
    expect(resultArray[2].percent).toBe(15.5);

    expect(resultArray[3].count).toBe(3);
    expect(resultArray[3].total).toBe(1.81);
    expect(resultArray[3].avg).toBe(0.6);
    expect(resultArray[3].min).toBe(0.02);
    expect(resultArray[3].max).toBe(1.74);
    expect(resultArray[3].selfTotal).toBe(1.74);
    expect(resultArray[3].selfAvg).toBe(0.58);
    expect(resultArray[3].selfMin).toBe(0.02);
    expect(resultArray[3].selfMax).toBe(1.67);
    expect(resultArray[3].percent).toBe(35.48);

    expect(resultArray[4].count).toBe(1);
    expect(resultArray[4].total).toBe(1.74);
    expect(resultArray[4].avg).toBe(1.74);
    expect(resultArray[4].min).toBe(1.74);
    expect(resultArray[4].max).toBe(1.74);
    expect(resultArray[4].selfTotal).toBe(1.67);
    expect(resultArray[4].selfAvg).toBe(1.67);
    expect(resultArray[4].selfMin).toBe(1.67);
    expect(resultArray[4].selfMax).toBe(1.67);
    expect(resultArray[4].percent).toBe(33.99);

    expect(resultArray[5].count).toBe(2);
    expect(resultArray[5].total).toBe(0.07);
    expect(resultArray[5].avg).toBe(0.04);
    expect(resultArray[5].min).toBe(0.02);
    expect(resultArray[5].max).toBe(0.05);
    expect(resultArray[5].selfTotal).toBe(0.07);
    expect(resultArray[5].selfAvg).toBe(0.04);
    expect(resultArray[5].selfMin).toBe(0.02);
    expect(resultArray[5].selfMax).toBe(0.05);
    expect(resultArray[5].percent).toBe(1.49);
  });

  it('get values two dropdowns are selected (Operation Name, Service Name', () => {
    let resultArray = getColumnValues('Operation Name', transformedTrace, false);

    resultArray = getColumnValuesSecondDropdown(
      resultArray,
      'Operation Name',
      'Service Name',
      transformedTrace
    );

    expect(resultArray[0].count).toBe(1);
    expect(resultArray[0].total).toBe(4.9);
    expect(resultArray[0].avg).toBe(4.9);
    expect(resultArray[0].min).toBe(4.9);
    expect(resultArray[0].max).toBe(4.9);
    expect(resultArray[0].selfTotal).toBe(2.4);
    expect(resultArray[0].selfAvg).toBe(2.4);
    expect(resultArray[0].selfMin).toBe(2.4);
    expect(resultArray[0].selfMax).toBe(2.4);
    expect(resultArray[0].percent).toBe(49.02);

    expect(resultArray[1].count).toBe(1);
    expect(resultArray[1].total).toBe(4.9);
    expect(resultArray[1].avg).toBe(4.9);
    expect(resultArray[1].min).toBe(4.9);
    expect(resultArray[1].max).toBe(4.9);
    expect(resultArray[1].selfTotal).toBe(2.4);
    expect(resultArray[1].selfAvg).toBe(2.4);
    expect(resultArray[1].selfMin).toBe(2.4);
    expect(resultArray[1].selfMax).toBe(2.4);
    expect(resultArray[1].percent).toBe(49.02);

    expect(resultArray[2].count).toBe(2);
    expect(resultArray[2].total).toBe(4.24);
    expect(resultArray[2].avg).toBe(2.12);
    expect(resultArray[2].min).toBe(1.74);
    expect(resultArray[2].max).toBe(2.5);
    expect(resultArray[2].selfTotal).toBe(2.43);
    expect(resultArray[2].selfAvg).toBe(1.21);
    expect(resultArray[2].selfMin).toBe(0.76);
    expect(resultArray[2].selfMax).toBe(1.67);
    expect(resultArray[2].percent).toBe(49.49);

    expect(resultArray[3].count).toBe(1);
    expect(resultArray[3].total).toBe(2.5);
    expect(resultArray[3].avg).toBe(2.5);
    expect(resultArray[3].min).toBe(2.5);
    expect(resultArray[3].max).toBe(2.5);
    expect(resultArray[3].selfTotal).toBe(0.76);
    expect(resultArray[3].selfAvg).toBe(0.76);
    expect(resultArray[3].selfMin).toBe(0.76);
    expect(resultArray[3].selfMax).toBe(0.76);
    expect(resultArray[3].percent).toBe(15.5);

    expect(resultArray[4].count).toBe(1);
    expect(resultArray[4].total).toBe(1.74);
    expect(resultArray[4].avg).toBe(1.74);
    expect(resultArray[4].min).toBe(1.74);
    expect(resultArray[4].max).toBe(1.74);
    expect(resultArray[4].selfTotal).toBe(1.67);
    expect(resultArray[4].selfAvg).toBe(1.67);
    expect(resultArray[4].selfMin).toBe(1.67);
    expect(resultArray[4].selfMax).toBe(1.67);
    expect(resultArray[4].percent).toBe(33.99);

    expect(resultArray[5].count).toBe(2);
    expect(resultArray[5].total).toBe(0.07);
    expect(resultArray[5].avg).toBe(0.04);
    expect(resultArray[5].min).toBe(0.02);
    expect(resultArray[5].max).toBe(0.05);
    expect(resultArray[5].selfTotal).toBe(0.07);
    expect(resultArray[5].selfAvg).toBe(0.04);
    expect(resultArray[5].selfMin).toBe(0.02);
    expect(resultArray[5].selfMax).toBe(0.05);
    expect(resultArray[5].percent).toBe(1.49);

    expect(resultArray[6].count).toBe(2);
    expect(resultArray[6].total).toBe(0.07);
    expect(resultArray[6].avg).toBe(0.04);
    expect(resultArray[6].min).toBe(0.02);
    expect(resultArray[6].max).toBe(0.05);
    expect(resultArray[6].selfTotal).toBe(0.07);
    expect(resultArray[6].selfAvg).toBe(0.04);
    expect(resultArray[6].selfMin).toBe(0.02);
    expect(resultArray[6].selfMax).toBe(0.05);
    expect(resultArray[6].percent).toBe(1.49);
  });

  it('get values two dropdowns are selected (Tag, Service Name)', () => {
    let resultArray = getColumnValues('database', transformedTrace, false);

    resultArray = getColumnValuesSecondDropdown(
      resultArray,
      'database',
      'Service Name',
      transformedTrace,
      false
    );

    expect(resultArray[0].count).toBe(2);
    expect(resultArray[0].total).toBe(0.07);
    expect(resultArray[0].avg).toBe(0.04);
    expect(resultArray[0].min).toBe(0.02);
    expect(resultArray[0].max).toBe(0.05);
    expect(resultArray[0].selfTotal).toBe(0.07);
    expect(resultArray[0].selfAvg).toBe(0.04);
    expect(resultArray[0].selfMin).toBe(0.02);
    expect(resultArray[0].selfMax).toBe(0.05);
    expect(resultArray[0].percent).toBe(1.49);

    expect(resultArray[1].count).toBe(2);
    expect(resultArray[1].total).toBe(0.07);
    expect(resultArray[1].avg).toBe(0.04);
    expect(resultArray[1].min).toBe(0.02);
    expect(resultArray[1].max).toBe(0.05);
    expect(resultArray[1].selfTotal).toBe(0.07);
    expect(resultArray[1].selfAvg).toBe(0.04);
    expect(resultArray[1].selfMin).toBe(0.02);
    expect(resultArray[1].selfMax).toBe(0.05);
    expect(resultArray[1].percent).toBe(1.49);

    expect(resultArray[2].count).toBe(3);
    expect(resultArray[2].total).toBe(9.14);
    expect(resultArray[2].avg).toBe(3.05);
    expect(resultArray[2].min).toBe(1.74);
    expect(resultArray[2].max).toBe(4.9);
    expect(resultArray[2].selfTotal).toBe(4.83);
    expect(resultArray[2].selfAvg).toBe(1.61);
    expect(resultArray[2].selfMin).toBe(0.76);
    expect(resultArray[2].selfMax).toBe(2.4);
    expect(resultArray[2].percent).toBe(98.51);
  });

  it('get values two dropdowns are selected (Service Name, Tag)', () => {
    let resultArray = getColumnValues('Service Name', transformedTrace, false);

    resultArray = getColumnValuesSecondDropdown(
      resultArray,
      'Service Name',
      'database',
      transformedTrace,
      false
    );

    expect(resultArray[0].count).toBe(2);
    expect(resultArray[0].total).toBe(7.4);
    expect(resultArray[0].avg).toBe(3.7);
    expect(resultArray[0].min).toBe(2.5);
    expect(resultArray[0].max).toBe(4.9);
    expect(resultArray[0].selfTotal).toBe(3.16);
    expect(resultArray[0].selfAvg).toBe(1.58);
    expect(resultArray[0].selfMin).toBe(0.76);
    expect(resultArray[0].selfMax).toBe(2.4);
    expect(resultArray[0].percent).toBe(64.52);

    expect(resultArray[1].count).toBe(2);
    expect(resultArray[1].total).toBe(7.4);
    expect(resultArray[1].avg).toBe(3.7);
    expect(resultArray[1].min).toBe(2.5);
    expect(resultArray[1].max).toBe(4.9);
    expect(resultArray[1].selfTotal).toBe(3.16);
    expect(resultArray[1].selfAvg).toBe(1.58);
    expect(resultArray[1].selfMin).toBe(0.76);
    expect(resultArray[1].selfMax).toBe(2.4);
    expect(resultArray[1].percent).toBe(64.52);

    expect(resultArray[2].count).toBe(3);
    expect(resultArray[2].total).toBe(1.81);
    expect(resultArray[2].avg).toBe(0.6);
    expect(resultArray[2].min).toBe(0.02);
    expect(resultArray[2].max).toBe(1.74);
    expect(resultArray[2].selfTotal).toBe(1.74);
    expect(resultArray[2].selfAvg).toBe(0.58);
    expect(resultArray[2].selfMin).toBe(0.02);
    expect(resultArray[2].selfMax).toBe(1.67);
    expect(resultArray[2].percent).toBe(35.48);

    expect(resultArray[3].count).toBe(1);
    expect(resultArray[3].total).toBe(1.74);
    expect(resultArray[3].avg).toBe(1.74);
    expect(resultArray[3].min).toBe(1.74);
    expect(resultArray[3].max).toBe(1.74);
    expect(resultArray[3].selfTotal).toBe(1.67);
    expect(resultArray[3].selfAvg).toBe(1.67);
    expect(resultArray[3].selfMin).toBe(1.67);
    expect(resultArray[3].selfMax).toBe(1.67);
    expect(resultArray[3].percent).toBe(33.99);

    expect(resultArray[4].count).toBe(2);
    expect(resultArray[4].total).toBe(0.07);
    expect(resultArray[4].avg).toBe(0.04);
    expect(resultArray[4].min).toBe(0.02);
    expect(resultArray[4].max).toBe(0.05);
    expect(resultArray[4].selfTotal).toBe(0.07);
    expect(resultArray[4].selfAvg).toBe(0.04);
    expect(resultArray[4].selfMin).toBe(0.02);
    expect(resultArray[4].selfMax).toBe(0.05);
    expect(resultArray[4].percent).toBe(1.49);
  });

  it('get values two dropdowns are selected (Tag, Tag)', () => {
    let resultArray = getColumnValues('database', transformedTrace, false);

    resultArray = getColumnValuesSecondDropdown(resultArray, 'database', 'sql', transformedTrace, false);

    expect(resultArray[0].count).toBe(2);
    expect(resultArray[0].total).toBe(0.07);
    expect(resultArray[0].avg).toBe(0.04);
    expect(resultArray[0].min).toBe(0.02);
    expect(resultArray[0].max).toBe(0.05);
    expect(resultArray[0].selfTotal).toBe(0.07);
    expect(resultArray[0].selfAvg).toBe(0.04);
    expect(resultArray[0].selfMin).toBe(0.02);
    expect(resultArray[0].selfMax).toBe(0.05);
    expect(resultArray[0].percent).toBe(1.49);

    expect(resultArray[1].count).toBe(1);
    expect(resultArray[1].total).toBe(0.02);
    expect(resultArray[1].avg).toBe(0.02);
    expect(resultArray[1].min).toBe(0.02);
    expect(resultArray[1].max).toBe(0.02);
    expect(resultArray[1].selfTotal).toBe(0.02);
    expect(resultArray[1].selfAvg).toBe(0.02);
    expect(resultArray[1].selfMin).toBe(0.02);
    expect(resultArray[1].selfMax).toBe(0.02);
    expect(resultArray[1].percent).toBe(0.43);

    expect(resultArray[2].count).toBe(1);
    expect(resultArray[2].total).toBe(0.05);
    expect(resultArray[2].avg).toBe(0.05);
    expect(resultArray[2].min).toBe(0.05);
    expect(resultArray[2].max).toBe(0.05);
    expect(resultArray[2].selfTotal).toBe(0.05);
    expect(resultArray[2].selfAvg).toBe(0.05);
    expect(resultArray[2].selfMin).toBe(0.05);
    expect(resultArray[2].selfMax).toBe(0.05);
    expect(resultArray[2].percent).toBe(1.06);

    expect(resultArray[3].count).toBe(3);
    expect(resultArray[3].total).toBe(9.14);
    expect(resultArray[3].avg).toBe(3.05);
    expect(resultArray[3].min).toBe(1.74);
    expect(resultArray[3].max).toBe(4.9);
    expect(resultArray[3].selfTotal).toBe(4.83);
    expect(resultArray[3].selfAvg).toBe(1.61);
    expect(resultArray[3].selfMin).toBe(0.76);
    expect(resultArray[3].selfMax).toBe(2.4);
    expect(resultArray[3].percent).toBe(98.51);
  });

  it('returns allTableValues when second dropdown is not a tag (falls through)', () => {
    const first = getColumnValues('Operation Name', transformedTrace, false);
    const afterSecond = getColumnValuesSecondDropdown(
      first,
      'Operation Name',
      'Service Name',
      transformedTrace
    );

    expect(afterSecond.some(r => String(r.name).startsWith('Without Tag: '))).toBe(false);

    expect(Array.isArray(afterSecond)).toBe(true);
    expect(afterSecond.length).toBeGreaterThan(0);
  });

  it('returns first-dropdown values again when second dropdown is "Reset"', () => {
    const first = getColumnValues('Service Name', transformedTrace, false);
    const resetResult = getColumnValuesSecondDropdown(
      first,
      'Service Name',
      'Reset',
      transformedTrace,
      false
    );

    expect(resetResult).toEqual(getColumnValues('Service Name', transformedTrace, false));
  });
});

describe('grouping by span kind', () => {
  const traceWithKinds = specToTrace({
    traceID: 'abcdef0123456789abcdef0123456789',
    serviceName: 'frontend',
    spans: [
      { spanID: 'root', name: 'GET /orders', kind: 'server', startTime: 0, duration: 100 },
      {
        spanID: 'query',
        parentSpanID: 'root',
        name: 'SELECT',
        kind: 'client',
        attributes: [{ key: 'db.system', value: 'postgresql' }],
        startTime: 10,
        duration: 20,
      },
      {
        spanID: 'call',
        parentSpanID: 'root',
        name: 'GET /stock',
        kind: 'client',
        startTime: 40,
        duration: 30,
      },
      {
        spanID: 'handler',
        parentSpanID: 'call',
        serviceName: 'inventory',
        name: 'GET /stock',
        kind: 'server',
        startTime: 45,
        duration: 20,
      },
    ],
  });
  const countsByName = rows => rows.map(row => [row.name, row.count, row.isDetail]);

  it('has one row for each kind and no "Without" row', () => {
    expect(countsByName(getColumnValues('Span Kind', traceWithKinds, true))).toEqual([
      ['server', 2, false],
      ['client', 2, false],
    ]);
  });

  it('splits each kind by service', () => {
    const byKind = getColumnValues('Span Kind', traceWithKinds, true);
    const rows = getColumnValuesSecondDropdown(byKind, 'Span Kind', 'Service Name', traceWithKinds, true);
    expect(countsByName(rows)).toEqual([
      ['server', 2, false],
      ['frontend', 1, true],
      ['inventory', 1, true],
      ['client', 2, false],
      ['frontend', 2, true],
    ]);
  });

  it('splits each kind by an attribute, with a row for the spans of the kind without the attribute', () => {
    const byKind = getColumnValues('Span Kind', traceWithKinds, true);
    const rows = getColumnValuesSecondDropdown(byKind, 'Span Kind', 'db.system', traceWithKinds, true);
    expect(countsByName(rows)).toEqual([
      ['server', 2, false],
      ['Without Attribute: db.system', 2, true],
      ['client', 2, false],
      ['Without Attribute: db.system', 1, true],
      ['postgresql', 1, true],
    ]);
  });

  it('splits each service by kind', () => {
    const byService = getColumnValues('Service Name', traceWithKinds, true);
    const rows = getColumnValuesSecondDropdown(byService, 'Service Name', 'Span Kind', traceWithKinds, true);
    expect(countsByName(rows)).toEqual([
      ['frontend', 3, false],
      ['server', 1, true],
      ['client', 2, true],
      ['inventory', 1, false],
      ['server', 1, true],
    ]);
  });

  it('keeps the spans of a service named like a kind out of the row of that kind', () => {
    const traceWithServiceNamedClient = specToTrace({
      traceID: 'abcdef0123456789abcdef0123456789',
      serviceName: 'client',
      spans: [
        { spanID: 'root', name: 'GET /orders', kind: 'server', startTime: 0, duration: 100 },
        {
          spanID: 'query',
          parentSpanID: 'root',
          name: 'SELECT',
          kind: 'client',
          attributes: [{ key: 'db.system', value: 'postgresql' }],
          startTime: 10,
          duration: 20,
        },
      ],
    });
    const byKind = getColumnValues('Span Kind', traceWithServiceNamedClient, true);
    const rows = getColumnValuesSecondDropdown(
      byKind,
      'Span Kind',
      'db.system',
      traceWithServiceNamedClient,
      true
    );
    expect(countsByName(rows)).toEqual([
      ['server', 1, false],
      ['Without Attribute: db.system', 1, true],
      ['client', 1, false],
      ['postgresql', 1, true],
    ]);
  });

  it('groups the spans of unspecified kind under "unspecified"', () => {
    const traceWithoutKinds = specToTrace({
      traceID: 'abcdef0123456789abcdef0123456789',
      serviceName: 'frontend',
      spans: [{ spanID: 'root', name: 'GET /orders', startTime: 0, duration: 100 }],
    });
    expect(countsByName(getColumnValues('Span Kind', traceWithoutKinds, true))).toEqual([
      ['unspecified', 1, false],
    ]);
  });
});

describe('check self time', () => {
  it('spans among each other', () => {
    let resultArray = getColumnValues('Service Name', transformedTraceSpanAmongEachOthe, false);

    resultArray = getColumnValuesSecondDropdown(
      resultArray,
      'Service Name',
      'Operation Name',
      transformedTraceSpanAmongEachOthe
    );

    expect(resultArray[4].selfTotal).toBe(1.67);
  });

  it('spans among each other grouped', () => {
    let resultArray = getColumnValues('Service Name', transformedTraceSpanAmongEachOtheGrouped, false);
    resultArray = getColumnValuesSecondDropdown(
      resultArray,
      'Service Name',
      'Operation Name',
      transformedTraceSpanAmongEachOtheGrouped
    );
    expect(resultArray[4].selfTotal).toBe(1.63);
  });

  it('spans among each other and two other children', () => {
    let resultArray = getColumnValues(
      'Service Name',
      transformedTraceSpanAmongEachOtheGroupedAndSpans,
      false
    );
    resultArray = getColumnValuesSecondDropdown(
      resultArray,
      'Service Name',
      'Operation Name',
      transformedTraceSpanAmongEachOtheGroupedAndSpans
    );
    expect(resultArray[4].selfTotal).toBe(1.56);
  });

  it('span is longer as parent', () => {
    let resultArray = getColumnValues('Service Name', transformedTraceSpanLongerAsParent, false);
    resultArray = getColumnValuesSecondDropdown(
      resultArray,
      'Service Name',
      'Operation Name',
      transformedTraceSpanLongerAsParent
    );

    expect(resultArray[2].selfTotal).toBe(1.22);
  });

  it('span with two overlapping children longer than their parent and a third short child span', () => {
    const [serviceOne] = getColumnValues(
      'Service Name',
      transformedTraceWithOverlappingChildrenLongerThanParent
    );
    expect(serviceOne.selfTotal).toBe(0.03);
  });

  it('span with two children that do not overlap and one is longer than its parent', () => {
    const [serviceOne] = getColumnValues(
      'Service Name',
      transformedTraceWithTwoNonOverlappingChildren,
      false
    );
    expect(serviceOne.selfTotal).toBe(0.03);
  });

  it('span with two overlapping children where one is longer than its parent', () => {
    const [serviceOne] = getColumnValues('Service Name', transformedTraceWithOverlappingChildren, false);
    expect(serviceOne.selfTotal).toBe(0);
  });

  it('span with single child span longer than its parent', () => {
    const [serviceOne] = getColumnValues(
      'Service Name',
      transformedtraceWithSingleChildLongerThanParentAndStartsAfterParent
    );
    expect(serviceOne.selfTotal).toBe(0.04);
  });

  it('span with three children shorter than their parent, two of which overlap', () => {
    const [serviceOne] = getColumnValues('Service Name', transformedTraceWithThreeShortChildren, false);
    expect(serviceOne.selfTotal).toBe(0.01);
  });

  it('span with two children started at trace start time', () => {
    const [serviceOne] = getColumnValues(
      'Service Name',
      transformedTraceWithTwoChildrenStartedAtTraceStart,
      false
    );
    expect(serviceOne.selfTotal).toBe(0);
  });

  it('two spans with different tags and the same value, spans without app.test should be in other group', () => {
    const resultArray = getColumnValues(
      'app.test',
      transformedTraceWithMultipleSpansWithTheSameValueInDifferentTags
    );

    const appTestGroup = resultArray[0];
    const otherGroup = resultArray[1];

    expect(appTestGroup.count).toBe(2);
    expect(otherGroup.count).toBe(2);
    expect(resultArray.length).toBe(2);
  });

  it('two spans with different tags and the same value, second dropdown', () => {
    const resultArray = getColumnValues(
      'app.test',
      transformedTraceWithMultipleSpansWithTheSameValueInDifferentTags
    );

    const resultArraySecondGroupBy = getColumnValuesSecondDropdown(
      resultArray,
      'app.test',
      'Operation Name',
      transformedTraceWithMultipleSpansWithTheSameValueInDifferentTags
    );

    const detailsWithAppTestTag = resultArraySecondGroupBy.filter(x => x.isDetail);
    expect(detailsWithAppTestTag.length).toBe(2);
    expect(resultArraySecondGroupBy.length).toBe(4);
  });

  it('two spans with different tags and the same value, second dropdown with tag', () => {
    const resultArray = getColumnValues(
      'app.test',
      transformedTraceWithMultipleSpansWithTheSameValueInDifferentTags
    );

    const resultArraySecondGroupBy = getColumnValuesSecondDropdown(
      resultArray,
      'app.test',
      'app.test-group2',
      transformedTraceWithMultipleSpansWithTheSameValueInDifferentTags
    );

    const detailsWithAppTestTag = resultArraySecondGroupBy.filter(x => x.isDetail);
    expect(detailsWithAppTestTag.length).toBe(1);
    expect(detailsWithAppTestTag[0].count).toBe(1);
    expect(resultArraySecondGroupBy.length).toBe(3);
  });
});

describe('zero-duration trace', () => {
  // Durations are whole microseconds, so every span can start and end in the same one.
  const zeroDurationTrace = () => {
    // transformTraceData mutates its input (it links spans to each other), so copy plain fields only.
    const { startTime } = testTraceNormal.spans[0];
    const raw = {
      ...testTraceNormal,
      spans: testTraceNormal.spans.map(span => ({
        ...span,
        references: span.references.map(({ refType, traceID, spanID }) => ({ refType, traceID, spanID })),
        startTime,
        duration: 0,
      })),
    };
    return transformTraceData(raw).asOtelTrace();
  };

  it('reports 0 percent instead of NaN when the first dropdown is selected', () => {
    const trace = zeroDurationTrace();
    expect(trace.duration).toBe(0);

    const resultArray = getColumnValues('Service Name', trace, false);

    expect(resultArray.length).toBeGreaterThan(0);
    resultArray.forEach(row => expect(row.percent).toBe(0));
  });

  it('reports 0 percent instead of NaN when two dropdowns are selected', () => {
    const trace = zeroDurationTrace();

    const resultArray = getColumnValuesSecondDropdown(
      getColumnValues('Service Name', trace, false),
      'Service Name',
      'Operation Name',
      trace
    );

    expect(resultArray.length).toBeGreaterThan(0);
    resultArray.forEach(row => expect(row.percent).toBe(0));
  });
});
