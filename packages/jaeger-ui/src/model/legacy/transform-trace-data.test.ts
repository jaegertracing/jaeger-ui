// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import transformTraceData from './transform-trace-data';
import { SpanData, SpanReference, TraceData } from './types';
import { specToWireLegacy } from './test/materializer-legacy';
import { runTraceContractSuite } from '../test/trace-contract-suite';

describe('transformTraceData()', () => {
  const startTime = 1586160015434000;
  const duration = 34000;
  const traceID = 'f77950feed55c1ce91dd8e87896623a6';
  const rootSpanID = 'd4dcb46e95b781f5';
  const rootOperationName = 'rootOperation';
  const serviceName = 'serviceName';
  const trace = (...spans: SpanData[]) => ({
    traceID,
    processes: { p1: { serviceName, tags: [] } },
    spans,
  });
  const spans: SpanData[] = [
    {
      traceID,
      spanID: '41f71485ed2593e4',
      operationName: 'someOperationName',
      references: [{ refType: 'CHILD_OF', spanID: rootSpanID, traceID, span: undefined }],
      startTime,
      duration,
      tags: [],
      logs: [],
      processID: 'p1',
    },
    {
      traceID,
      spanID: '4f623fd33c213cba',
      operationName: 'anotherOperationName',
      references: [{ refType: 'CHILD_OF', spanID: rootSpanID, traceID, span: undefined }],
      startTime: startTime + 100,
      duration,
      tags: [],
      logs: [],
      processID: 'p1',
    },
  ];
  const rootSpanWithoutRefs: SpanData = {
    traceID,
    spanID: rootSpanID,
    operationName: rootOperationName,
    references: [],
    startTime: startTime + 50,
    duration,
    tags: [],
    logs: [],
    processID: 'p1',
  };

  it('should return null for trace without traceID', () => {
    const traceData = { ...trace(...spans), traceID: undefined };

    // @ts-expect-error The input deliberately omits the required trace ID.
    expect(transformTraceData(traceData)).toEqual(null);
  });

  describe('legacy reference selection', () => {
    const reference = (
      refType: SpanReference['refType'],
      spanID: string,
      refTraceID = traceID
    ): SpanReference => ({ refType, spanID, traceID: refTraceID, span: undefined });

    it.each([
      {
        name: 'prefers CHILD_OF even after FOLLOWS_FROM',
        references: [reference('FOLLOWS_FROM', 'a'), reference('CHILD_OF', 'b')],
        parent: 'b',
        links: ['a'],
      },
      {
        name: 'selects the first same-trace CHILD_OF',
        references: [reference('CHILD_OF', 'a'), reference('CHILD_OF', 'b')],
        parent: 'a',
        links: ['b'],
      },
      {
        name: 'consumes the first same-trace FOLLOWS_FROM as the parent',
        references: [reference('FOLLOWS_FROM', 'a'), reference('FOLLOWS_FROM', 'b')],
        parent: 'a',
        links: ['b'],
      },
      {
        name: 'ignores cross-trace CHILD_OF when choosing a parent',
        references: [reference('CHILD_OF', 'a', 'other-trace'), reference('FOLLOWS_FROM', 'b')],
        parent: 'b',
        links: ['a'],
      },
      {
        name: 'consumes the selected CHILD_OF reference without creating a link',
        references: [reference('CHILD_OF', 'a')],
        parent: 'a',
        links: [],
      },
      {
        name: 'consumes the selected FOLLOWS_FROM reference without creating a link',
        references: [reference('FOLLOWS_FROM', 'a')],
        parent: 'a',
        links: [],
      },
      {
        name: 'preserves a cross-trace link with the selected parent span ID',
        references: [reference('CHILD_OF', 'a', 'other-trace'), reference('CHILD_OF', 'a')],
        parent: 'a',
        links: ['a'],
      },
      {
        name: 'keeps cross-trace references as links without choosing a parent',
        references: [
          reference('CHILD_OF', 'a', 'other-trace'),
          reference('FOLLOWS_FROM', 'b', 'other-trace'),
        ],
        parent: undefined,
        links: ['a', 'b'],
      },
      {
        name: 'does not replace a missing preferred parent with a resolvable reference',
        references: [reference('CHILD_OF', 'missing'), reference('CHILD_OF', 'a')],
        parent: 'missing',
        links: ['a'],
      },
      {
        name: 'does not use an existing FOLLOWS_FROM instead of a missing CHILD_OF',
        references: [reference('FOLLOWS_FROM', 'a'), reference('CHILD_OF', 'missing')],
        parent: 'missing',
        links: ['a'],
      },
    ])('$name', ({ references, parent, links }) => {
      const makeSpan = (spanID: string): SpanData => ({
        traceID,
        spanID,
        operationName: spanID,
        processID: 'p1',
        startTime: 1,
        duration: 1,
      });
      const result = transformTraceData(
        trace(makeSpan('a'), makeSpan('b'), {
          ...makeSpan('subject'),
          references: references.map(ref => ({ ...ref })),
        })
      )!;
      const otel = result.asOtelTrace();
      const subject = otel.spanMap.get('subject')!;
      const expectedParent = parent ? otel.spanMap.get(parent) : undefined;
      expect(subject.parentSpanID).toBe(parent);
      expect(subject.parentSpan).toBe(expectedParent);
      expect(subject.depth).toBe(expectedParent ? 1 : 0);
      expect(otel.rootSpans.includes(subject)).toBe(!expectedParent);
      expect(subject.links.map(link => link.spanID)).toEqual(links);
      expect(result.orphanSpanCount).toBe(parent === 'missing' ? 1 : 0);
      expect(otel.orphanSpanCount).toBe(result.orphanSpanCount);
      for (const spanID of ['a', 'b']) {
        const target = otel.spanMap.get(spanID)!;
        expect(target.childSpans.includes(subject)).toBe(spanID === parent);
        const incoming = subject.links.filter(link => link.traceID === traceID && link.spanID === spanID);
        expect(target.inboundLinks.map(link => link.spanID)).toEqual(incoming.map(() => 'subject'));
      }
      for (const link of subject.links) {
        expect(link.span).toBe(link.traceID === traceID ? otel.spanMap.get(link.spanID) : undefined);
      }
    });
  });

  it('should not produce a negative duration for a trace with spans but no root', () => {
    // Two spans referencing each other form a cycle, so neither is a root and
    // nothing is reachable by the traversal. The time range must not be left at
    // its sentinel value, which would yield a negative duration.
    const spanA = { spanID: 'a', name: 'a', parentSpanID: 'b', startTime, duration };
    const spanB = { spanID: 'b', name: 'b', parentSpanID: 'a', startTime, duration };

    const result = transformTraceData(specToWireLegacy({ traceID, serviceName, spans: [spanA, spanB] }))!;

    expect(result.spans.length).toBe(0);
    expect(result.duration).toBe(0);
    expect(result.startTime).toBe(0);
    expect(result.endTime).toBe(0);
  });

  it('should give a unique ID to each span that repeats an earlier span ID', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const first = { spanID: rootSpanID, name: 'first', startTime, duration };
    const second = { spanID: rootSpanID, name: 'second', startTime, duration };
    const suffix = { spanID: `${rootSpanID}_2`, name: 'suffix', startTime, duration };

    const result = transformTraceData(
      specToWireLegacy({ traceID, serviceName, spans: [first, second, suffix] })
    )!;

    expect(result.spans.map(s => [s.operationName, s.spanID])).toEqual([
      ['first', rootSpanID],
      ['second', `${rootSpanID}_1`],
      ['suffix', suffix.spanID],
    ]);
    const { spanMap } = result.asOtelTrace();
    expect(spanMap.get(rootSpanID)?.originalSpanID).toBeUndefined();
    expect(spanMap.get(`${rootSpanID}_1`)?.originalSpanID).toBe(rootSpanID);
    expect(spanMap.get(suffix.spanID)?.originalSpanID).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('should mark a repaired start time and set the mark to false otherwise', () => {
    const child = { ...spans[0], startTime: 0 };

    const result = transformTraceData(trace({ ...rootSpanWithoutRefs }, child))!;

    expect(result.spans.map(s => [s.spanID, s.isStartTimeRepaired])).toEqual([
      [rootSpanID, false],
      [child.spanID, true],
    ]);
  });

  it.each([
    { name: 'the trace does not define the processID', processID: 'undefined-process', expected: true },
    { name: 'the process has no serviceName', processID: 'unnamed', expected: true },
    { name: 'the serviceName of the process is not a string', processID: 'numbered', expected: true },
    { name: 'the process is named unknown-service', processID: 'unknown', expected: false },
    { name: 'the process has another name', processID: 'p1', expected: false, resourceName: serviceName },
  ])('should set isServiceNameRepaired to $expected when $name', ({ processID, expected, resourceName }) => {
    // A legacy trace file is not validated on upload, so a process can lack a field that the
    // Process type requires.
    const processes = {
      p1: { serviceName, tags: [] },
      unnamed: { tags: [] },
      numbered: { serviceName: 42, tags: [] },
      unknown: { serviceName: 'unknown-service', tags: [] },
    } as unknown as TraceData['processes'];

    const result = transformTraceData({
      traceID,
      processes,
      spans: [{ ...rootSpanWithoutRefs, processID }],
    })!;

    expect(result.spans[0].isServiceNameRepaired).toBe(expected);
    const { resource } = result.asOtelTrace().spans[0];
    expect(resource.isServiceNameRepaired).toBe(expected);
    expect(resource.serviceName).toBe(resourceName ?? 'unknown-service');
  });

  describe('asOtelTrace()', () => {
    it('should implement IOtelTrace interface and memoize the instance', () => {
      const traceData = trace(...spans, rootSpanWithoutRefs);

      const result = transformTraceData(traceData)!;

      // Check if asOtelTrace exists
      expect(typeof result.asOtelTrace).toBe('function');

      // First call - should create instance
      const otelTrace1 = result.asOtelTrace();
      expect(otelTrace1).toBeDefined();
      expect(otelTrace1.traceID).toBe(traceID);
      expect(otelTrace1.spans.length).toBe(3);

      // Second call - should return same instance (memoization)
      const otelTrace2 = result.asOtelTrace();
      expect(otelTrace2).toBe(otelTrace1);
    });
  });
});

runTraceContractSuite({
  name: 'legacy transformer',
  materialize: specToWireLegacy,
  spanID: (label: string) => label,
  parse: (traceData: TraceData & { spans: SpanData[] }) => transformTraceData(traceData)!.asOtelTrace(),
});
