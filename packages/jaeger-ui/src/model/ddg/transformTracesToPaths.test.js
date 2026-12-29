// Copyright (c) 2019 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import transformTracesToPaths from './transformTracesToPaths';
import { specToTrace } from '../test/materializer-otlp';

describe('transform traces to ddg paths', () => {
  const makeExpectedPath = (pathSpans, trace) => ({
    path: pathSpans.map(({ serviceName: service, name: operation }) => ({
      service,
      operation,
    })),
    attributes: [{ key: 'exemplar_trace_id', value: trace.data.traceID }],
  });

  const addExemplarTraceIDs = (path, traces) => {
    traces.forEach(trace => {
      path.attributes.push({ key: 'exemplar_trace_id', value: trace.data.traceID });
    });
    return path;
  };

  const makeSpan = (
    spanName,
    parent,
    kind = 'server',
    name = `${spanName} operation`,
    serviceName = `${spanName} processID-name`
  ) => ({
    spanID: `${spanName} spanID`,
    name,
    serviceName,
    kind,
    parentSpanID: parent?.spanID,
  });

  const makeTrace = (spans, traceNumber) => ({
    data: specToTrace({
      traceID: traceNumber.toString(16).padStart(32, '0'),
      serviceName: spans[0].serviceName,
      spans: spans.map((span, index) => ({ ...span, startTime: (index + 1) * 1000, duration: 1000 })),
    }),
  });
  const makeTraces = (...traces) =>
    traces.reduce((res, trace) => ({ ...res, [trace.data.traceID]: trace }), {});

  const rootSpan = makeSpan('root');
  const focalSpan = makeSpan('focal', rootSpan);
  const followsFocalSpan = makeSpan('followsFocal', focalSpan);
  const notPathSpan = makeSpan('notPath', rootSpan);

  const shortTrace = makeTrace([rootSpan, focalSpan], 1);
  const shortPath = makeExpectedPath([rootSpan, focalSpan], shortTrace);
  const longerTrace = makeTrace([rootSpan, focalSpan, followsFocalSpan], 2);
  const longerPath = makeExpectedPath([rootSpan, focalSpan, followsFocalSpan], longerTrace);
  const missTrace = makeTrace([rootSpan, notPathSpan], 3);

  const focalSvc = focalSpan.serviceName;

  it('transforms single short trace result payload', () => {
    const { dependencies: result } = transformTracesToPaths(makeTraces(shortTrace), focalSvc);
    expect(result).toEqual([shortPath]);
  });

  it('transforms multiple traces result payload', () => {
    const { dependencies: result } = transformTracesToPaths(makeTraces(shortTrace, longerTrace), focalSvc);
    expect(new Set(result)).toEqual(new Set([shortPath, longerPath]));
  });

  it('ignores paths without focalService', () => {
    const branchingTrace = makeTrace([rootSpan, focalSpan, notPathSpan, followsFocalSpan], 4);

    const { dependencies: result } = transformTracesToPaths(makeTraces(missTrace, branchingTrace), focalSvc);
    expect(result).toEqual([makeExpectedPath([rootSpan, focalSpan, followsFocalSpan], branchingTrace)]);
  });

  it('matches service and operation names', () => {
    const focalSpanWithDiffOp = {
      ...focalSpan,
      name: 'diff operation',
    };
    const diffOpTrace = makeTrace([rootSpan, focalSpanWithDiffOp], 5);
    const traces = makeTraces(diffOpTrace, longerTrace);

    const { dependencies: result } = transformTracesToPaths(traces, focalSvc);
    expect(new Set(result)).toEqual(
      new Set([makeExpectedPath([rootSpan, focalSpanWithDiffOp], diffOpTrace), longerPath])
    );

    const { dependencies: resultWithFocalOp } = transformTracesToPaths(traces, focalSvc, focalSpan.name);
    expect(resultWithFocalOp).toEqual([longerPath]);
  });

  it('transforms multiple paths from single trace', () => {
    const alsoFollowsFocalSpan = makeSpan('alsoFollows', focalSpan);
    const branchingTrace = makeTrace([rootSpan, focalSpan, followsFocalSpan, alsoFollowsFocalSpan], 6);

    const { dependencies: result } = transformTracesToPaths(makeTraces(branchingTrace), focalSvc);
    expect(new Set(result)).toEqual(
      new Set([
        makeExpectedPath([rootSpan, focalSpan, alsoFollowsFocalSpan], branchingTrace),
        makeExpectedPath([rootSpan, focalSpan, followsFocalSpan], branchingTrace),
      ])
    );
  });

  it('skips trace without data', () => {
    const traces = {
      ...makeTraces(shortTrace),
      noData: {},
    };

    const { dependencies: result } = transformTracesToPaths(traces, focalSvc);
    expect(result.length).toBe(1);
  });

  it('omits non-server spans that follow a span from the same service', () => {
    const spanServiceAServer = makeSpan('SpanA1', focalSpan, 'server', 'opA', 'serviceA-name');
    const otherSpanServiceAServer = makeSpan('SpanA2', spanServiceAServer, 'server', 'opB', 'serviceA-name');
    const spanServiceAClient = makeSpan('SpanA3', spanServiceAServer, 'client', 'opA', 'serviceA-name');
    const spanServiceAKindless = makeSpan(
      'SpanA4',
      spanServiceAServer,
      'unspecified',
      'opA',
      'serviceA-name'
    );

    const spanServiceBClient = makeSpan('SpanB1', focalSpan, 'client', 'opA', 'serviceB-name');
    const spanServiceBServer = makeSpan('SpanB2', spanServiceBClient, 'server', 'opB', 'serviceB-name');

    const serverClientTrace = makeTrace([rootSpan, focalSpan, spanServiceAServer, spanServiceAClient], 7);
    const clientServerTrace = makeTrace([rootSpan, focalSpan, spanServiceBClient, spanServiceBServer], 8);
    const kindlessTrace = makeTrace([rootSpan, focalSpan, spanServiceAServer, spanServiceAKindless], 9);
    const twoServersTrace = makeTrace([rootSpan, focalSpan, spanServiceAServer, otherSpanServiceAServer], 10);
    const { dependencies: result } = transformTracesToPaths(
      makeTraces(serverClientTrace, kindlessTrace, twoServersTrace, clientServerTrace),
      focalSvc
    );

    expect(new Set(result)).toEqual(
      new Set([
        addExemplarTraceIDs(makeExpectedPath([rootSpan, focalSpan, spanServiceAServer], serverClientTrace), [
          kindlessTrace,
        ]),
        makeExpectedPath([rootSpan, focalSpan, spanServiceAServer, otherSpanServiceAServer], twoServersTrace),
        makeExpectedPath([rootSpan, focalSpan, spanServiceBClient, spanServiceBServer], clientServerTrace),
      ])
    );
  });

  it('support client span root', () => {
    const spanServiceAClient = makeSpan('SpanA2', undefined, 'client', 'opA', 'serviceA-name');
    const spanServiceAServer = makeSpan('SpanA1', spanServiceAClient, 'server', 'opA', 'serviceA-name');
    const clientServerTrace = makeTrace([spanServiceAClient, spanServiceAServer], 11);
    const { dependencies: result } = transformTracesToPaths(
      makeTraces(clientServerTrace),
      spanServiceAClient.serviceName
    );
    expect(new Set(result)).toEqual(
      new Set([makeExpectedPath([spanServiceAClient, spanServiceAServer], clientServerTrace)])
    );
  });

  it('dedupled paths', () => {
    const otherSpan = makeSpan('other-span', focalSpan);
    const trace1 = makeTrace([rootSpan, focalSpan, otherSpan], 12);
    const trace2 = makeTrace([rootSpan, focalSpan, otherSpan], 13);
    const { dependencies: result } = transformTracesToPaths(makeTraces(trace1, trace2), focalSvc);

    expect(new Set(result)).toEqual(
      new Set([addExemplarTraceIDs(makeExpectedPath([rootSpan, focalSpan, otherSpan], trace1), [trace2])])
    );
  });
});
