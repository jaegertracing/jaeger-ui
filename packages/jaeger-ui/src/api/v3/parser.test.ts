// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { traceToTraceSummary } from '../../model/trace-summary';
import { spanIDForWire, specToWireOTLP } from '../../model/test/materializer-otlp';
import { runTraceContractSuite } from '../../model/test/trace-contract-suite';
import { SpanKind, StatusCode } from '../../types/otel';
import { GetTraceResponseSchema, validateTracesData, type SpanWire, type TracesDataWire } from './schemas';
import { transformOtelTrace } from './parser';
import capture from './v3-trace-output.json';

runTraceContractSuite({
  name: 'OTLP parser',
  materialize: specToWireOTLP,
  spanID: spanIDForWire,
  parse: (wire: TracesDataWire) => transformOtelTrace(validateTracesData(wire))!,
});

const TRACE_ID = 'abcdef0123456789abcdef0123456789';
const OTHER_TRACE_ID = '0123456789abcdef0123456789abcdef';
const ROOT_ID = '1111111111111111';
const CHILD_ID = '2222222222222222';
const ORPHAN_ID = '3333333333333333';
const CYCLE_A_ID = '4444444444444444';
const CYCLE_B_ID = '5555555555555555';
const GRANDCHILD_ID = '6666666666666666';
const LATE_DESCENDANT_ID = '7777777777777777';
const EARLIER_ROOT_ID = '8888888888888888';

function makeSpan(overrides: Partial<SpanWire> = {}): SpanWire {
  return {
    traceId: TRACE_ID,
    spanId: ROOT_ID,
    name: 'operation',
    kind: 1,
    startTimeUnixNano: '1000000',
    endTimeUnixNano: '2000000',
    ...overrides,
  };
}

function traces(spans: SpanWire[], serviceName = 'svc-a'): TracesDataWire {
  return {
    resourceSpans: [
      {
        resource: { attributes: [{ key: 'service.name', value: { stringValue: serviceName } }] },
        scopeSpans: [{ scope: { name: 'instrumentation', version: '1.0' }, spans }],
      },
    ],
  };
}

describe('transformOtelTrace', () => {
  // /api/traces returns this span with warnings: [message], because the backend's
  // jptrace.GetWarnings reads a non-slice value as one warning. ClickHouse can
  // store the attribute as a plain string, which legacy JSON has no form for.
  it('reads a string backend diagnostic as one warning', () => {
    const trace = transformOtelTrace(
      traces([
        makeSpan({
          attributes: [
            { key: '@jaeger@warnings', value: { stringValue: 'failed to marshal slice attribute' } },
          ],
        }),
      ])
    )!;
    expect(trace.spans[0].warnings).toEqual(['failed to marshal slice attribute']);
    expect(trace.spans[0].attributes.has('@jaeger@warnings')).toBe(false);
  });

  it('treats an empty parentSpanId as a root span', () => {
    const trace = transformOtelTrace(validateTracesData(traces([makeSpan({ parentSpanId: '' })])))!;
    expect(trace.spans[0].parentSpanID).toBeUndefined();
    expect(trace.rootSpans).toHaveLength(1);
    expect(trace.orphanSpanCount).toBe(0);
  });

  it('returns null when the payload has no spans', () => {
    expect(transformOtelTrace({})).toBeNull();
    expect(transformOtelTrace(traces([]))).toBeNull();
  });

  it('keeps spans without start times and repairs them from their parent', () => {
    const trace = transformOtelTrace(
      traces([
        makeSpan({ spanId: ROOT_ID, startTimeUnixNano: '1000000', endTimeUnixNano: '9000000' }),
        makeSpan({
          spanId: ORPHAN_ID,
          parentSpanId: ROOT_ID,
          startTimeUnixNano: undefined,
          endTimeUnixNano: '6000000',
          events: [
            { timeUnixNano: '3000000', name: 'late', attributes: [] },
            { timeUnixNano: '2000000', name: 'early', attributes: [] },
            { name: 'parent event', attributes: [] },
          ],
        }),
        makeSpan({
          spanId: CHILD_ID,
          parentSpanId: ORPHAN_ID,
          startTimeUnixNano: '4000000',
          endTimeUnixNano: '5000000',
          events: [{ name: 'child event', attributes: [] }],
        }),
      ])
    )!;

    const root = trace.spanMap.get(ROOT_ID)!;
    const parent = trace.spanMap.get(ORPHAN_ID)!;
    const child = trace.spanMap.get(CHILD_ID)!;
    expect(trace.spans).toHaveLength(3);
    expect(trace.orphanSpanCount).toBe(0);
    expect(parent.parentSpan).toBe(root);
    expect(parent.startTime).toBe(root.startTime);
    expect(parent.duration).toBe(5000);
    expect(parent.endTime).toBe(6000);
    expect(parent.events.map(event => [event.name, event.timestamp])).toEqual([
      ['parent event', parent.startTime],
      ['early', 2000],
      ['late', 3000],
    ]);
    expect(child.parentSpan).toBe(parent);
    expect(child.events[0].timestamp).toBe(child.startTime);
    expect(child.events[0].timestamp - trace.startTime).toBe(child.relativeStartTime);
  });

  it.each([undefined, '0'])(
    'derives a missing root start from its earliest descendant for start %s',
    startTimeUnixNano => {
      const trace = transformOtelTrace(
        traces([
          makeSpan({ spanId: ROOT_ID, startTimeUnixNano, endTimeUnixNano: '9000000' }),
          makeSpan({
            spanId: CHILD_ID,
            parentSpanId: ROOT_ID,
            startTimeUnixNano: '4000000',
            endTimeUnixNano: '5000000',
          }),
        ])
      )!;
      const root = trace.spanMap.get(ROOT_ID)!;
      const child = trace.spanMap.get(CHILD_ID)!;

      expect(root.startTime).toBe(4000);
      expect(root.endTime).toBe(9000);
      expect(root.duration).toBe(5000);
      expect(trace.startTime).toBe(4000);
      expect(trace.endTime).toBe(9000);
      expect(trace.duration).toBe(5000);
      expect(child.relativeStartTime).toBe(0);
    }
  );

  it.each([undefined, '0'])(
    'derives a root start from the earliest start at any depth for root start %s',
    rootStartTimeUnixNano => {
      const trace = transformOtelTrace(
        traces([
          makeSpan({
            spanId: ROOT_ID,
            startTimeUnixNano: rootStartTimeUnixNano,
            endTimeUnixNano: '9000000',
          }),
          makeSpan({
            spanId: CHILD_ID,
            parentSpanId: ROOT_ID,
            startTimeUnixNano: undefined,
            endTimeUnixNano: '8000000',
          }),
          makeSpan({
            spanId: GRANDCHILD_ID,
            parentSpanId: CHILD_ID,
            startTimeUnixNano: '3000000',
            endTimeUnixNano: '4000000',
          }),
          makeSpan({
            spanId: LATE_DESCENDANT_ID,
            parentSpanId: CHILD_ID,
            startTimeUnixNano: '6000000',
            endTimeUnixNano: '7000000',
          }),
          makeSpan({
            spanId: ORPHAN_ID,
            parentSpanId: ROOT_ID,
            startTimeUnixNano: '0',
            endTimeUnixNano: '2000000',
          }),
          makeSpan({
            spanId: EARLIER_ROOT_ID,
            startTimeUnixNano: '1000000',
            endTimeUnixNano: '2000000',
          }),
        ])
      )!;
      const root = trace.spanMap.get(ROOT_ID)!;
      const intermediate = trace.spanMap.get(CHILD_ID)!;
      const descendant = trace.spanMap.get(GRANDCHILD_ID)!;
      const lateDescendant = trace.spanMap.get(LATE_DESCENDANT_ID)!;
      const earlierRoot = trace.spanMap.get(EARLIER_ROOT_ID)!;

      expect(lateDescendant.startTime).toBe(6000);
      expect(root.startTime).toBe(3000);
      expect(root.endTime).toBe(9000);
      expect(root.duration).toBe(6000);
      expect(intermediate.startTime).toBe(3000);
      expect(intermediate.endTime).toBe(8000);
      expect(intermediate.duration).toBe(5000);
      expect(descendant.startTime).toBe(3000);
      expect(descendant.relativeStartTime).toBe(2000);
      expect(trace.spanMap.get(ORPHAN_ID)!.startTime).toBe(3000);
      expect(earlierRoot.startTime).toBe(1000);
      expect(trace.startTime).toBe(1000);
      expect(trace.endTime).toBe(9000);
      expect(trace.duration).toBe(8000);
    }
  );

  it.each([undefined, '0'])(
    'uses the earliest trace start for a root with start %s and no timed descendants',
    rootStartTimeUnixNano => {
      const trace = transformOtelTrace(
        traces([
          makeSpan({
            spanId: ROOT_ID,
            startTimeUnixNano: rootStartTimeUnixNano,
            endTimeUnixNano: '9000000',
          }),
          makeSpan({
            spanId: ORPHAN_ID,
            startTimeUnixNano: '5000000',
            endTimeUnixNano: '6000000',
          }),
        ])
      )!;
      const root = trace.spanMap.get(ROOT_ID)!;
      const otherRoot = trace.spanMap.get(ORPHAN_ID)!;

      expect(root.startTime).toBe(5000);
      expect(root.endTime).toBe(9000);
      expect(root.duration).toBe(4000);
      expect(otherRoot.startTime).toBe(5000);
      expect(otherRoot.endTime).toBe(6000);
      expect(otherRoot.duration).toBe(1000);
      expect(trace.startTime).toBe(5000);
      expect(trace.endTime).toBe(9000);
      expect(trace.duration).toBe(4000);
    }
  );

  it.each([undefined, '0'])(
    'prefers a parent start over the earliest trace start for child start %s',
    childStartTimeUnixNano => {
      const trace = transformOtelTrace(
        traces([
          makeSpan({ spanId: ROOT_ID, startTimeUnixNano: '5000000', endTimeUnixNano: '9000000' }),
          makeSpan({
            spanId: CHILD_ID,
            parentSpanId: ROOT_ID,
            startTimeUnixNano: childStartTimeUnixNano,
            endTimeUnixNano: '8000000',
          }),
          makeSpan({
            spanId: ORPHAN_ID,
            startTimeUnixNano: '2000000',
            endTimeUnixNano: '3000000',
          }),
        ])
      )!;
      const root = trace.spanMap.get(ROOT_ID)!;
      const child = trace.spanMap.get(CHILD_ID)!;
      const otherRoot = trace.spanMap.get(ORPHAN_ID)!;

      expect(root.startTime).toBe(5000);
      expect(otherRoot.startTime).toBe(2000);
      expect(child.startTime).toBe(5000);
      expect(child.endTime).toBe(8000);
      expect(child.duration).toBe(3000);
      expect(child.relativeStartTime).toBe(3000);
      expect(trace.startTime).toBe(2000);
      expect(trace.duration).toBe(7000);
    }
  );

  it('keeps the zero fallback when no descendant reports a usable start', () => {
    const trace = transformOtelTrace(
      traces([
        makeSpan({ spanId: ROOT_ID, startTimeUnixNano: undefined, endTimeUnixNano: '9000000' }),
        makeSpan({
          spanId: CHILD_ID,
          parentSpanId: ROOT_ID,
          startTimeUnixNano: undefined,
          endTimeUnixNano: '5000000',
        }),
        makeSpan({
          spanId: GRANDCHILD_ID,
          parentSpanId: CHILD_ID,
          startTimeUnixNano: '0',
          endTimeUnixNano: '2000000',
        }),
      ])
    )!;
    const root = trace.spanMap.get(ROOT_ID)!;
    const child = trace.spanMap.get(CHILD_ID)!;

    expect(root.startTime).toBe(0);
    expect(root.endTime).toBe(9000);
    expect(root.duration).toBe(9000);
    expect(child.startTime).toBe(0);
    expect(child.endTime).toBe(5000);
    expect(child.duration).toBe(5000);
    expect(trace.startTime).toBe(0);
    expect(trace.endTime).toBe(9000);
    expect(trace.duration).toBe(9000);
  });

  it('derives an orphan root start from its descendants', () => {
    const trace = transformOtelTrace(
      traces([
        makeSpan({
          spanId: ORPHAN_ID,
          parentSpanId: 'deadbeefdeadbeef',
          startTimeUnixNano: undefined,
          endTimeUnixNano: '9000000',
        }),
        makeSpan({
          spanId: CHILD_ID,
          parentSpanId: ORPHAN_ID,
          startTimeUnixNano: '4000000',
          endTimeUnixNano: '5000000',
        }),
      ])
    )!;
    const orphan = trace.spanMap.get(ORPHAN_ID)!;

    expect(trace.orphanSpanCount).toBe(1);
    expect(orphan.startTime).toBe(4000);
    expect(orphan.endTime).toBe(9000);
    expect(orphan.duration).toBe(5000);
    expect(trace.startTime).toBe(4000);
    expect(trace.duration).toBe(5000);
  });

  it('derives a cycle-broken root start from descendants outside the cycle', () => {
    const trace = transformOtelTrace(
      traces([
        makeSpan({
          spanId: CYCLE_A_ID,
          parentSpanId: CYCLE_B_ID,
          startTimeUnixNano: undefined,
          endTimeUnixNano: '9000000',
        }),
        makeSpan({
          spanId: CYCLE_B_ID,
          parentSpanId: CYCLE_A_ID,
          startTimeUnixNano: undefined,
          endTimeUnixNano: '8000000',
        }),
        makeSpan({
          spanId: CHILD_ID,
          parentSpanId: CYCLE_B_ID,
          startTimeUnixNano: '4000000',
          endTimeUnixNano: '5000000',
        }),
      ])
    )!;
    const root = trace.spanMap.get(CYCLE_A_ID)!;
    const inCycle = trace.spanMap.get(CYCLE_B_ID)!;

    expect(trace.rootSpans).toEqual([root]);
    expect(root.startTime).toBe(4000);
    expect(root.endTime).toBe(9000);
    expect(root.duration).toBe(5000);
    expect(root.warnings).toEqual([`Cyclic parent reference to ${CYCLE_B_ID} removed`]);
    expect(inCycle.startTime).toBe(4000);
    expect(inCycle.endTime).toBe(8000);
    expect(inCycle.duration).toBe(4000);
    expect(trace.spanMap.get(CHILD_ID)!.relativeStartTime).toBe(0);
    expect(trace.startTime).toBe(4000);
    expect(trace.duration).toBe(5000);
  });

  it('derives each missing root start from its own descendants', () => {
    const trace = transformOtelTrace(
      traces([
        makeSpan({ spanId: ROOT_ID, startTimeUnixNano: undefined, endTimeUnixNano: '9000000' }),
        makeSpan({
          spanId: CHILD_ID,
          parentSpanId: ROOT_ID,
          startTimeUnixNano: '4000000',
          endTimeUnixNano: '5000000',
        }),
        makeSpan({ spanId: CYCLE_A_ID, startTimeUnixNano: undefined, endTimeUnixNano: '20000000' }),
        makeSpan({
          spanId: CYCLE_B_ID,
          parentSpanId: CYCLE_A_ID,
          startTimeUnixNano: '15000000',
          endTimeUnixNano: '16000000',
        }),
      ])
    )!;

    expect(trace.rootSpans.map(span => [span.spanID, span.startTime])).toEqual([
      [ROOT_ID, 4000],
      [CYCLE_A_ID, 15000],
    ]);
    expect(trace.spanMap.get(ROOT_ID)!.duration).toBe(5000);
    expect(trace.spanMap.get(CYCLE_A_ID)!.duration).toBe(5000);
    expect(trace.startTime).toBe(4000);
    expect(trace.endTime).toBe(20000);
    expect(trace.duration).toBe(16000);
    expect(trace.spanMap.get(CYCLE_B_ID)!.relativeStartTime).toBe(11000);
  });

  it('keeps a root with no timestamps at all and starts the trace at zero', () => {
    const trace = transformOtelTrace(
      traces([makeSpan({ startTimeUnixNano: undefined, endTimeUnixNano: undefined })])
    )!;
    expect(trace.spans).toHaveLength(1);
    expect(trace.startTime).toBe(0);
  });

  it('keeps the absolute end of a root that has only an end time', () => {
    const trace = transformOtelTrace(
      traces([makeSpan({ startTimeUnixNano: undefined, endTimeUnixNano: '3000000' })])
    )!;
    expect(trace.startTime).toBe(0);
    expect(trace.endTime).toBe(3000);
    expect(trace.duration).toBe(3000);
  });

  it('repairs an explicit zero start time from its parent', () => {
    const trace = transformOtelTrace(
      traces([
        makeSpan({
          spanId: ROOT_ID,
          startTimeUnixNano: '1784570820629325000',
          endTimeUnixNano: '1784570820630325000',
        }),
        makeSpan({
          spanId: CHILD_ID,
          parentSpanId: ROOT_ID,
          startTimeUnixNano: '0',
          endTimeUnixNano: '200000',
        }),
      ])
    )!;

    const root = trace.spanMap.get(ROOT_ID)!;
    const child = trace.spanMap.get(CHILD_ID)!;
    expect(trace.startTime).toBe(1784570820629325);
    expect(trace.duration).toBe(1000);
    expect(child.startTime).toBe(root.startTime);
    expect(child.duration).toBe(0);
    expect(child.endTime).toBe(child.startTime);
    expect(child.relativeStartTime).toBe(0);
  });

  it.each([undefined, '0', '1', '999'])(
    'preserves an absolute end when repairing start %s',
    startTimeUnixNano => {
      const trace = transformOtelTrace(
        traces([
          makeSpan({
            spanId: ROOT_ID,
            startTimeUnixNano: '1784570820629325000',
            endTimeUnixNano: '1784570820631325000',
          }),
          makeSpan({
            spanId: CHILD_ID,
            parentSpanId: ROOT_ID,
            startTimeUnixNano,
            endTimeUnixNano: '1784570820630325000',
          }),
        ])
      )!;
      const child = trace.spanMap.get(CHILD_ID)!;
      expect(trace.startTime).toBe(1784570820629325);
      expect(trace.duration).toBe(2000);
      expect(child.startTime).toBe(trace.startTime);
      expect(child.duration).toBe(1000);
      expect(child.endTime).toBe(1784570820630325);
    }
  );

  it.each(['1', '999'])('repairs submicrosecond event timestamp %s', timeUnixNano => {
    const trace = transformOtelTrace(
      traces([
        makeSpan({
          spanId: ROOT_ID,
          events: [{ timeUnixNano, name: 'root event', attributes: [] }],
        }),
        makeSpan({
          spanId: CHILD_ID,
          parentSpanId: ROOT_ID,
          startTimeUnixNano: timeUnixNano,
          events: [{ timeUnixNano, name: 'child event', attributes: [] }],
        }),
      ])
    )!;
    for (const span of trace.spans) {
      expect(span.startTime).toBe(1000);
      expect(span.events[0].timestamp).toBe(span.startTime);
    }
  });

  it('clamps a duration to zero when the wire end precedes a usable start', () => {
    const trace = transformOtelTrace(
      traces([makeSpan({ startTimeUnixNano: '2000000', endTimeUnixNano: '1000000' })])
    )!;
    expect(trace.spans[0].duration).toBe(0);
    expect(trace.spans[0].endTime).toBe(2000);
    expect(trace.duration).toBe(0);
  });

  it.each([undefined, '0'])(
    'clamps ends at or before the inherited start for start %s',
    startTimeUnixNano => {
      const trace = transformOtelTrace(
        traces([
          makeSpan({
            spanId: ROOT_ID,
            startTimeUnixNano: '1784570820629325000',
            endTimeUnixNano: '1784570820630325000',
          }),
          makeSpan({
            spanId: CHILD_ID,
            parentSpanId: ROOT_ID,
            startTimeUnixNano,
            endTimeUnixNano: '1784570820629225000',
          }),
          makeSpan({
            spanId: ORPHAN_ID,
            parentSpanId: ROOT_ID,
            startTimeUnixNano,
            endTimeUnixNano: '1784570820629325000',
          }),
        ])
      )!;
      expect(trace.startTime).toBe(1784570820629325);
      expect(trace.duration).toBe(1000);
      for (const spanID of [CHILD_ID, ORPHAN_ID]) {
        const span = trace.spanMap.get(spanID)!;
        expect(span.startTime).toBe(trace.startTime);
        expect(span.duration).toBe(0);
        expect(span.endTime).toBe(span.startTime);
      }
    }
  );

  it('uses the span start for zero event timestamps, including repaired spans', () => {
    const data = traces([
      makeSpan({
        spanId: ROOT_ID,
        startTimeUnixNano: '1784570820629325000',
        endTimeUnixNano: '1784570820630325000',
        events: [{ timeUnixNano: '0', name: 'root event', attributes: [] }],
      }),
      makeSpan({
        spanId: CHILD_ID,
        parentSpanId: ROOT_ID,
        startTimeUnixNano: '0',
        endTimeUnixNano: '200000',
        events: [{ timeUnixNano: '0', name: 'child event', attributes: [] }],
      }),
    ]);
    const trace = transformOtelTrace(validateTracesData(data))!;
    const root = trace.spanMap.get(ROOT_ID)!;
    const child = trace.spanMap.get(CHILD_ID)!;

    expect(root.events[0].timestamp).toBe(root.startTime);
    expect(child.events[0].timestamp).toBe(child.startTime);
    expect(child.startTime).toBe(root.startTime);
  });

  it('sorts events by timestamp even when the wire order is by name', () => {
    const span = transformOtelTrace(
      traces([
        makeSpan({
          events: [
            { timeUnixNano: '1900000', name: 'alpha', attributes: [] },
            { timeUnixNano: '1200000', name: 'beta', attributes: [] },
            { timeUnixNano: '1200000', name: 'gamma', attributes: [] },
            { name: 'zeta', attributes: [] },
          ],
        }),
      ])
    )!.spans[0];

    expect(span.events.map(event => [event.name, event.timestamp])).toEqual([
      ['zeta', 1000],
      ['beta', 1200],
      ['gamma', 1200],
      ['alpha', 1900],
    ]);
  });

  it('parses the captured API v3 payload into an enriched trace', () => {
    const parsed = GetTraceResponseSchema.parse(capture);
    const trace = transformOtelTrace(parsed.result)!;

    expect(trace.traceID).toBe('0123456789abcdef0123456789abcdef');
    expect(trace.spans).toHaveLength(3);
    expect(trace.services).toEqual([{ name: 'lfx-wire-probe', numberOfSpans: 3 }]);

    const root = trace.spanMap.get('0123456789abcdef')!;
    expect(root.resource.serviceName).toBe('lfx-wire-probe');
    expect(root.instrumentationScope).toMatchObject({ name: 'lfx-proposal', version: '1.0.0' });
    expect(root.status).toEqual({ code: StatusCode.ERROR, message: 'probe error status' });
    expect(root.attributes.getValue('empty')).toBe('');
    expect(root.attributes.getValue('false')).toBe(false);
    expect(root.attributes.getValue('integer')).toBe(0);
    expect(root.attributes.getValue('float')).toBe(1.5);
    expect(root.attributes.getValue('array')).toEqual(['first', false, '9223372036854775807']);
    expect(root.childSpans.map(span => span.spanID)).toEqual(['1111111111111111', '2222222222222222']);

    expect(trace.spanMap.get('1111111111111111')!.status.code).toBe(StatusCode.UNSET);
    expect(trace.spanMap.get('2222222222222222')!.kind).toBe(SpanKind.SERVER);
  });

  it('maps OTLP fields, duration, attributes, events, status, and GenAI classification', () => {
    const trace = transformOtelTrace(
      traces([
        makeSpan({
          name: 'GET /api',
          kind: 2,
          startTimeUnixNano: '1000900',
          endTimeUnixNano: '2000400',
          attributes: [
            { key: 'empty', value: { stringValue: '' } },
            { key: 'false', value: { boolValue: false } },
            { key: 'zero', value: { intValue: '0' } },
            { key: 'large', value: { intValue: '9223372036854775807' } },
            { key: 'bytes', value: { bytesValue: 'AAEC/w==' } },
            {
              key: 'array',
              value: { arrayValue: { values: [{ bytesValue: 'AQID' }] } },
            },
            {
              key: 'object',
              value: {
                kvlistValue: {
                  values: [
                    { key: 'enabled', value: { boolValue: false } },
                    { key: 'bytes', value: { bytesValue: 'BAU=' } },
                  ],
                },
              },
            },
            { key: 'gen_ai.operation.name', value: { stringValue: 'chat' } },
          ],
          events: [{ timeUnixNano: '1500000', name: 'cache-miss', attributes: [] }],
          status: { code: 2, message: 'boom' },
        }),
      ])
    )!;

    const span = trace.spans[0];
    expect(span.kind).toBe(SpanKind.SERVER);
    expect(span.startTime).toBe(1000);
    expect(span.duration).toBe(999);
    expect(span.endTime).toBe(1999);
    expect(span.endTime).toBe(span.startTime + span.duration);
    expect(span.resource.serviceName).toBe('svc-a');
    expect(span.instrumentationScope.name).toBe('instrumentation');
    expect(span.events).toEqual([
      { timestamp: 1500, name: 'cache-miss', attributes: expect.objectContaining({ size: 0 }) },
    ]);
    expect(span.status).toEqual({ code: StatusCode.ERROR, message: 'boom' });
    expect(trace.hasErrors()).toBe(true);
    expect(trace.isGenAITrace).toBe(true);
    expect(span.genAIKind).toBe('LLM_CALL');
    expect(Object.fromEntries(span.attributes.entries().map(({ key, value }) => [key, value]))).toEqual({
      empty: '',
      false: false,
      zero: 0,
      large: '9223372036854775807',
      bytes: new Uint8Array([0, 1, 2, 255]),
      array: [new Uint8Array([1, 2, 3])],
      object: { enabled: false, bytes: new Uint8Array([4, 5]) },
      'gen_ai.operation.name': 'chat',
    });
  });

  it('maps the trace state and the flags, and leaves both undefined when the span has neither', () => {
    const trace = transformOtelTrace(
      traces([
        makeSpan({ traceState: 'vendor=value', flags: 257 }),
        makeSpan({ spanId: CHILD_ID, parentSpanId: ROOT_ID, traceState: '', flags: 0 }),
      ])
    )!;

    const root = trace.spanMap.get(ROOT_ID)!;
    expect(root.traceState).toBe('vendor=value');
    expect(root.flags).toBe(257);
    const child = trace.spanMap.get(CHILD_ID)!;
    expect(child.traceState).toBeUndefined();
    expect(child.flags).toBeUndefined();
  });

  it('warns about each non-zero count of dropped attributes, events and links', () => {
    const trace = transformOtelTrace(
      traces([
        makeSpan({ droppedAttributesCount: 3, droppedEventsCount: 1, droppedLinksCount: 2 }),
        makeSpan({
          spanId: CHILD_ID,
          parentSpanId: ROOT_ID,
          droppedAttributesCount: 0,
          droppedEventsCount: 0,
          droppedLinksCount: 0,
        }),
      ])
    )!;

    expect(trace.spanMap.get(ROOT_ID)!.warnings).toEqual([
      'Dropped attributes: 3',
      'Dropped events: 1',
      'Dropped links: 2',
    ]);
    expect(trace.spanMap.get(CHILD_ID)!.warnings).toEqual([]);
  });

  it('uses explicit fallbacks for missing names and unknown span kinds', () => {
    const data = traces([
      makeSpan({
        name: undefined,
        kind: 99,
        events: [{ timeUnixNano: '1500000', name: '', attributes: [] }],
      }),
    ]);
    data.resourceSpans![0].scopeSpans[0].scope = {};

    const span = transformOtelTrace(data)!.spans[0];
    expect(span.name).toBe('no-name');
    expect(span.kind).toBe(SpanKind.UNSPECIFIED);
    expect(span.instrumentationScope.name).toBe('unknown');
    expect(span.events[0].name).toBe('log');
  });

  it('builds sorted parent-child relationships, inbound links, and service counts', () => {
    const parent = makeSpan({ spanId: ROOT_ID, startTimeUnixNano: '1000000', endTimeUnixNano: '9000000' });
    const lateChild = makeSpan({
      spanId: CHILD_ID,
      parentSpanId: ROOT_ID,
      startTimeUnixNano: '5000000',
      endTimeUnixNano: '6000000',
    });
    const earlyChild = makeSpan({
      spanId: ORPHAN_ID,
      parentSpanId: ROOT_ID,
      startTimeUnixNano: '2000000',
      endTimeUnixNano: '3000000',
      links: [
        { traceId: TRACE_ID, spanId: CHILD_ID, attributes: [] },
        { traceId: OTHER_TRACE_ID, spanId: CHILD_ID, attributes: [] },
      ],
    });
    const trace = transformOtelTrace(traces([parent, lateChild, earlyChild]))!;

    const root = trace.spanMap.get(ROOT_ID)!;
    expect(trace.rootSpans).toEqual([root]);
    expect(root.childSpans.map(span => span.spanID)).toEqual([ORPHAN_ID, CHILD_ID]);
    expect(trace.spans.map(span => span.spanID)).toEqual([ROOT_ID, ORPHAN_ID, CHILD_ID]);
    expect(trace.spanMap.get(ORPHAN_ID)!.depth).toBe(1);
    expect(trace.spanMap.get(CHILD_ID)!.inboundLinks[0].spanID).toBe(ORPHAN_ID);
    expect(trace.spanMap.get(CHILD_ID)!.inboundLinks).toHaveLength(1);
    expect(trace.spanMap.get(ORPHAN_ID)!.links[0].span?.spanID).toBe(CHILD_ID);
    expect(trace.spanMap.get(ORPHAN_ID)!.links[1].span).toBeUndefined();
    expect(trace.services).toEqual([{ name: 'svc-a', numberOfSpans: 3 }]);
  });

  it('rejects spans from different traces', () => {
    expect(() =>
      transformOtelTrace(
        traces([
          makeSpan({ spanId: ROOT_ID }),
          makeSpan({ spanId: CHILD_ID, traceId: OTHER_TRACE_ID, parentSpanId: ROOT_ID }),
        ])
      )
    ).toThrow(`Expected one trace ID, received ${TRACE_ID} and ${OTHER_TRACE_ID}`);
  });

  it('rejects timestamps outside the safe microsecond range', () => {
    const timestamp = '9007199254740992000';
    expect(() =>
      transformOtelTrace(traces([makeSpan({ startTimeUnixNano: timestamp, endTimeUnixNano: timestamp })]))
    ).toThrow('OTLP timestamp exceeds the safe integer range in microseconds');
  });

  it('assigns stable internal IDs to duplicate wire span IDs', () => {
    const duplicateID = `${ROOT_ID}_1`;
    const trace = transformOtelTrace(
      traces([
        makeSpan({ spanId: ROOT_ID, name: 'first', startTimeUnixNano: '1000000' }),
        makeSpan({ spanId: ROOT_ID, name: 'duplicate', startTimeUnixNano: '3000000' }),
        makeSpan({
          spanId: CHILD_ID,
          parentSpanId: ROOT_ID,
          name: 'child',
          startTimeUnixNano: '2000000',
          links: [{ traceId: TRACE_ID, spanId: ROOT_ID, attributes: [] }],
        }),
      ])
    )!;

    const first = trace.spanMap.get(ROOT_ID)!;
    const duplicate = trace.spanMap.get(duplicateID)!;
    const child = trace.spanMap.get(CHILD_ID)!;

    expect(trace.spans.map(span => span.spanID)).toEqual([ROOT_ID, CHILD_ID, duplicateID]);
    expect(trace.spanMap.size).toBe(3);
    expect(first.name).toBe('first');
    expect(duplicate.name).toBe('duplicate');
    expect(trace.rootSpans.map(span => span.spanID)).toEqual([ROOT_ID, duplicateID]);
    expect(child.parentSpan).toBe(first);
    expect(child.links[0].span).toBe(first);
  });

  it('keeps orphan spans and breaks parent cycles into traversable roots', () => {
    const trace = transformOtelTrace(
      traces([
        makeSpan({ spanId: ROOT_ID }),
        makeSpan({ spanId: ORPHAN_ID, parentSpanId: 'deadbeefdeadbeef' }),
        makeSpan({ spanId: CYCLE_A_ID, parentSpanId: CYCLE_B_ID }),
        makeSpan({ spanId: CYCLE_B_ID, parentSpanId: CYCLE_A_ID }),
      ])
    )!;

    expect(trace.orphanSpanCount).toBe(1);
    expect(trace.spans).toHaveLength(4);
    expect(new Set(trace.spans.map(span => span.spanID))).toEqual(
      new Set([ROOT_ID, ORPHAN_ID, CYCLE_A_ID, CYCLE_B_ID])
    );
    expect(trace.rootSpans.map(span => span.spanID)).toContain(CYCLE_A_ID);
    expect(trace.spanMap.get(CYCLE_A_ID)!.parentSpan).toBeUndefined();
    expect(trace.spanMap.get(CYCLE_A_ID)!.parentSpanID).toBeUndefined();
    expect(trace.spanMap.get(CYCLE_A_ID)!.warnings).toEqual([
      `Cyclic parent reference to ${CYCLE_B_ID} removed`,
    ]);
    expect(trace.spanMap.get(CYCLE_B_ID)!.warnings).toEqual([]);
    expect(trace.spanMap.get(CYCLE_B_ID)!.parentSpan?.spanID).toBe(CYCLE_A_ID);
  });

  it('breaks a self-cycle without losing the span', () => {
    const trace = transformOtelTrace(traces([makeSpan({ parentSpanId: ROOT_ID })]))!;
    const root = trace.spans[0];
    expect(trace.rootSpans).toEqual([root]);
    expect(root.parentSpan).toBeUndefined();
    expect(root.childSpans).toEqual([]);
    expect(root.warnings).toEqual([`Cyclic parent reference to ${ROOT_ID} removed`]);
  });

  it('retains all spans in a three-span cycle', () => {
    const trace = transformOtelTrace(
      traces([
        makeSpan({ spanId: ROOT_ID, parentSpanId: CHILD_ID }),
        makeSpan({ spanId: CHILD_ID, parentSpanId: ORPHAN_ID }),
        makeSpan({ spanId: ORPHAN_ID, parentSpanId: ROOT_ID }),
      ])
    )!;
    expect(trace.rootSpans.map(span => span.spanID)).toEqual([ROOT_ID]);
    expect(trace.spans.map(span => [span.spanID, span.depth])).toEqual([
      [ROOT_ID, 0],
      [ORPHAN_ID, 1],
      [CHILD_ID, 2],
    ]);
    expect(trace.rootSpans[0].warnings).toEqual([`Cyclic parent reference to ${CHILD_ID} removed`]);
  });

  it('uses a timestamped cycle member as the root for missing-start inheritance', () => {
    const trace = transformOtelTrace(
      traces([
        makeSpan({
          spanId: CYCLE_A_ID,
          parentSpanId: CYCLE_B_ID,
          startTimeUnixNano: undefined,
          endTimeUnixNano: '1784570820630325000',
        }),
        makeSpan({
          spanId: CYCLE_B_ID,
          parentSpanId: CYCLE_A_ID,
          startTimeUnixNano: '1784570820629325000',
          endTimeUnixNano: '1784570820631325000',
        }),
      ])
    )!;
    const root = trace.rootSpans[0];
    const child = trace.spanMap.get(CYCLE_A_ID)!;
    expect(root.spanID).toBe(CYCLE_B_ID);
    expect(root.warnings).toEqual([`Cyclic parent reference to ${CYCLE_A_ID} removed`]);
    expect(trace.startTime).toBe(1784570820629325);
    expect(trace.duration).toBe(2000);
    expect(child.startTime).toBe(root.startTime);
    expect(child.duration).toBe(1000);
  });

  it('uses the earliest root for metadata and summaries when genuine, orphan, and repaired roots coexist', () => {
    const root = makeSpan({ spanId: ROOT_ID, name: 'root', startTimeUnixNano: '2000000' });
    const orphan = makeSpan({
      spanId: ORPHAN_ID,
      parentSpanId: 'deadbeefdeadbeef',
      name: 'orphan',
      startTimeUnixNano: '1000000',
    });
    const cycleA = makeSpan({
      spanId: CYCLE_A_ID,
      parentSpanId: CYCLE_B_ID,
      name: 'cycle-a',
      startTimeUnixNano: '500000',
      endTimeUnixNano: '800000',
    });
    const cycleB = makeSpan({
      spanId: CYCLE_B_ID,
      parentSpanId: CYCLE_A_ID,
      name: 'cycle-b',
      startTimeUnixNano: '600000',
      endTimeUnixNano: '900000',
    });
    const data: TracesDataWire = {
      resourceSpans: [
        ...traces([root], 'root-service').resourceSpans!,
        ...traces([orphan], 'orphan-service').resourceSpans!,
        ...traces([cycleA, cycleB], 'cycle-service').resourceSpans!,
      ],
    };
    const trace = transformOtelTrace(data)!;
    const summary = traceToTraceSummary(trace);

    expect(trace.rootSpans[0].spanID).toBe(CYCLE_A_ID);
    expect(trace.traceName).toBe('cycle-service: cycle-a');
    expect(trace.tracePageTitle).toBe('cycle-a (cycle-service)');
    expect(summary.rootServiceName).toBe('cycle-service');
    expect(summary.rootOperationName).toBe('cycle-a');
  });

  it('uses an earlier repaired cycle root over a later orphan for metadata and summaries', () => {
    const orphan = makeSpan({
      spanId: ORPHAN_ID,
      parentSpanId: 'deadbeefdeadbeef',
      name: 'orphan',
      startTimeUnixNano: '1000000',
    });
    const cycleA = makeSpan({
      spanId: CYCLE_A_ID,
      parentSpanId: CYCLE_B_ID,
      name: 'cycle-a',
      startTimeUnixNano: '500000',
      endTimeUnixNano: '800000',
    });
    const cycleB = makeSpan({
      spanId: CYCLE_B_ID,
      parentSpanId: CYCLE_A_ID,
      name: 'cycle-b',
      startTimeUnixNano: '600000',
      endTimeUnixNano: '900000',
    });
    const trace = transformOtelTrace({
      resourceSpans: [
        ...traces([orphan], 'orphan-service').resourceSpans!,
        ...traces([cycleA, cycleB], 'cycle-service').resourceSpans!,
      ],
    })!;
    const summary = traceToTraceSummary(trace);

    expect(trace.rootSpans[0].spanID).toBe(CYCLE_A_ID);
    expect(trace.traceName).toBe('cycle-service: cycle-a');
    expect(trace.tracePageTitle).toBe('cycle-a (cycle-service)');
    expect(summary.rootServiceName).toBe('cycle-service');
    expect(summary.rootOperationName).toBe('cycle-a');
  });

  it('uses an earlier orphan instead of a later parentless root for metadata and summaries', () => {
    const root = makeSpan({ spanId: ROOT_ID, name: 'root', startTimeUnixNano: '2000000' });
    const orphan = makeSpan({
      spanId: ORPHAN_ID,
      parentSpanId: 'deadbeefdeadbeef',
      name: 'orphan',
      startTimeUnixNano: '1000000',
    });
    const trace = transformOtelTrace({
      resourceSpans: [
        ...traces([root], 'root-service').resourceSpans!,
        ...traces([orphan], 'orphan-service').resourceSpans!,
      ],
    })!;
    const summary = traceToTraceSummary(trace);

    expect(trace.rootSpans.map(span => span.spanID)).toEqual([ORPHAN_ID, ROOT_ID]);
    expect(trace.traceName).toBe('orphan-service: orphan');
    expect(trace.tracePageTitle).toBe('orphan (orphan-service)');
    expect(summary.rootServiceName).toBe('orphan-service');
    expect(summary.rootOperationName).toBe('orphan');
  });

  it('uses the earliest orphan when no span declared a parentless root', () => {
    const laterOrphan = makeSpan({
      spanId: CHILD_ID,
      parentSpanId: 'aaaaaaaaaaaaaaaa',
      name: 'later orphan',
      startTimeUnixNano: '3000000',
    });
    const earlierOrphan = makeSpan({
      spanId: ORPHAN_ID,
      parentSpanId: 'bbbbbbbbbbbbbbbb',
      name: 'earlier orphan',
      startTimeUnixNano: '1000000',
    });
    const trace = transformOtelTrace({
      resourceSpans: [
        ...traces([laterOrphan], 'later-service').resourceSpans!,
        ...traces([earlierOrphan], 'earlier-service').resourceSpans!,
      ],
    })!;
    const summary = traceToTraceSummary(trace);

    expect(trace.rootSpans[0].spanID).toBe(ORPHAN_ID);
    expect(trace.traceName).toBe('earlier-service: earlier orphan');
    expect(summary.rootServiceName).toBe('earlier-service');
    expect(summary.rootOperationName).toBe('earlier orphan');
  });

  it('uses an iterative traversal for deep hierarchies', () => {
    const spanCount = 5000;
    const spans = Array.from({ length: spanCount }, (_, index) => {
      const spanId = index.toString(16).padStart(16, '0');
      const parentSpanId = index === 0 ? undefined : (index - 1).toString(16).padStart(16, '0');
      const start = 1_000_000 + index * 1_000;
      return makeSpan({
        spanId,
        parentSpanId,
        startTimeUnixNano: String(start),
        endTimeUnixNano: String(start + 1_000),
      });
    });

    const trace = transformOtelTrace(traces(spans))!;
    expect(trace.spans).toHaveLength(spanCount);
    expect(trace.spans.at(-1)?.depth).toBe(spanCount - 1);
  });
});
