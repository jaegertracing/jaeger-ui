// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import { StatusCode } from '../../../types/otel';
import { splitIntoServiceNodes } from '../../service-hops/service-nodes';
import { specToTrace } from '../materializer-otlp';
import { specToWireOTLP } from '../spec-to-wire-otlp';
import type { ISpanSpec } from '../trace-contract-spec';
import { createTraceBuilder } from './builder.ts';
import { ROOT_SERVICE_NAME, addCallTree, generateCallTreeSpec } from './call-tree.ts';

const TRACE_ID = '000000000000000000000000000000b1';

const entrySpans = (spans: ISpanSpec[]) => spans.filter(span => span.kind === 'server');
const failedSpans = (spans: ISpanSpec[]) => spans.filter(span => span.status?.code === 'error');

describe('generateCallTreeSpec', () => {
  it('generates the services, the call depth and the failed calls that the parameters state', () => {
    const trace = specToTrace(
      generateCallTreeSpec(TRACE_ID, { serviceCount: 5, callDepth: 3, failedCallCount: 1 })
    );

    expect(new Set(trace.spans.map(span => span.resource.serviceName))).toEqual(
      new Set([ROOT_SERVICE_NAME, 'service-01', 'service-02', 'service-03', 'service-04'])
    );
    // 1 + 2 + 4 + 8 service nodes, each with an entry span and one internal span.
    expect(trace.spans).toHaveLength(30);
    // The internal span of a service node at call depth 3 is the deepest span.
    expect(Math.max(...trace.spans.map(span => span.depth))).toBe(4);
    expect(trace.spans.filter(span => span.status.code === StatusCode.ERROR)).toHaveLength(1);
  });

  it('produces one service node for every call, also with fewer services than callees', () => {
    const spec = generateCallTreeSpec(TRACE_ID, { serviceCount: 2, callDepth: 2, calleesPerServiceNode: 3 });
    const serviceNodes = splitIntoServiceNodes(specToTrace(spec));

    // 1 + 3 + 9 calls.
    expect(entrySpans(spec.spans)).toHaveLength(13);
    expect(serviceNodes).toHaveLength(13);
  });

  it('generates the root service node alone when there is one service', () => {
    const { spans } = generateCallTreeSpec(TRACE_ID, { serviceCount: 1, callDepth: 3 });
    expect(spans.map(span => span.name)).toEqual(['GET /frontend', 'step-1']);
  });

  it('generates the same spec for the same seed', () => {
    const params = { serviceCount: 5, callDepth: 4, failedCallCount: 3, seed: 42 };
    expect(generateCallTreeSpec(TRACE_ID, params)).toEqual(generateCallTreeSpec(TRACE_ID, params));
  });

  it('changes the failed calls and the durations with the seed, and nothing else', () => {
    const params = { serviceCount: 5, callDepth: 4, failedCallCount: 3 };
    const first = generateCallTreeSpec(TRACE_ID, { ...params, seed: 1 }).spans;
    const second = generateCallTreeSpec(TRACE_ID, { ...params, seed: 2 }).spans;
    const structureOf = (spans: ISpanSpec[]) =>
      spans.map(({ spanID, parentSpanID, name, kind, serviceName }) => ({
        spanID,
        parentSpanID,
        name,
        kind,
        serviceName,
      }));

    expect(structureOf(second)).toEqual(structureOf(first));
    expect(failedSpans(second)).toHaveLength(3);
    expect(failedSpans(second).map(span => span.spanID)).not.toEqual(
      failedSpans(first).map(span => span.spanID)
    );
    expect(second.map(span => span.duration)).not.toEqual(first.map(span => span.duration));
  });

  it('makes the stated number of calls from a service node to each of its callees', () => {
    const { spans } = generateCallTreeSpec(TRACE_ID, {
      serviceCount: 4,
      callDepth: 1,
      calleesPerServiceNode: 3,
      callsPerCallee: 2,
    });
    const [root, ...callees] = entrySpans(spans);

    expect(root).toMatchObject({ serviceName: ROOT_SERVICE_NAME, parentSpanID: undefined });
    expect(callees.map(span => [span.serviceName, span.parentSpanID])).toEqual([
      ['service-01', root.spanID],
      ['service-01', root.spanID],
      ['service-02', root.spanID],
      ['service-02', root.spanID],
      ['service-03', root.spanID],
      ['service-03', root.spanID],
    ]);
  });

  it('puts the stated number of internal spans under each entry span', () => {
    const { spans } = generateCallTreeSpec(TRACE_ID, {
      serviceCount: 3,
      callDepth: 1,
      internalSpansPerServiceNode: 3,
    });

    expect(spans.map(span => [span.kind, span.name, span.parentSpanID])).toEqual([
      ['server', 'GET /frontend', undefined],
      ['internal', 'step-1', spans[0].spanID],
      ['internal', 'step-2', spans[0].spanID],
      ['internal', 'step-3', spans[0].spanID],
      ['server', 'GET /service-01', spans[0].spanID],
      ['internal', 'step-1', spans[4].spanID],
      ['internal', 'step-2', spans[4].spanID],
      ['internal', 'step-3', spans[4].spanID],
      ['server', 'GET /service-02', spans[0].spanID],
      ['internal', 'step-1', spans[8].spanID],
      ['internal', 'step-2', spans[8].spanID],
      ['internal', 'step-3', spans[8].spanID],
    ]);
  });

  it('gives a duration to an entry span that has nothing under it', () => {
    const { spans } = generateCallTreeSpec(TRACE_ID, {
      serviceCount: 3,
      callDepth: 1,
      internalSpansPerServiceNode: 0,
    });

    expect(spans).toHaveLength(3);
    expect(spans.every(span => span.duration! > 0)).toBe(true);
  });

  it('fails exactly the stated number of calls', () => {
    const { spans } = generateCallTreeSpec(TRACE_ID, { serviceCount: 5, callDepth: 3, failedCallCount: 15 });

    expect(failedSpans(spans)).toHaveLength(15);
    expect(failedSpans(spans)).toEqual(entrySpans(spans));
  });

  it('refuses more failed calls than the tree has calls', () => {
    expect(() =>
      generateCallTreeSpec(TRACE_ID, { serviceCount: 5, callDepth: 3, failedCallCount: 16 })
    ).toThrow('failedCallCount is 16, and the call tree has 15 calls');
  });

  it('stops at the maximum span count and cuts only the deepest level', () => {
    const { spans } = generateCallTreeSpec(TRACE_ID, {
      serviceCount: 5,
      callDepth: 3,
      internalSpansPerServiceNode: 2,
      maxSpanCount: 14,
    });

    // The levels of 1 and 2 service nodes are whole, and the level of 4 service nodes holds 2,
    // the second of them with one internal span of its two.
    expect(spans).toHaveLength(14);
    expect(entrySpans(spans).map(span => span.parentSpanID)).toEqual([
      undefined,
      spans[0].spanID,
      spans[0].spanID,
      spans[3].spanID,
      spans[3].spanID,
    ]);
  });

  it('keeps every span inside its parent', () => {
    const { spans } = generateCallTreeSpec(TRACE_ID, {
      serviceCount: 8,
      callDepth: 5,
      calleesPerServiceNode: 3,
    });
    const spansByID = new Map(spans.map(span => [span.spanID, span]));
    const escapingSpans = spans.filter(span => {
      const parent = spansByID.get(span.parentSpanID ?? '');
      return (
        parent &&
        (span.startTime! < parent.startTime! ||
          span.startTime! + span.duration! > parent.startTime! + parent.duration!)
      );
    });

    expect(spans).toHaveLength(728);
    expect(escapingSpans).toEqual([]);
  });

  it('spreads the service nodes of a service over its instances, each with its own resource', () => {
    const resourcesOf = (instancesPerService?: number) =>
      specToWireOTLP(
        generateCallTreeSpec(TRACE_ID, { serviceCount: 2, callDepth: 2, instancesPerService })
      ).resourceSpans!.map(resourceSpans => ({
        attributes: resourceSpans.resource!.attributes!.map(attribute => [
          attribute.key,
          attribute.value.stringValue,
        ]),
        spanCount: resourceSpans.scopeSpans.length,
      }));

    expect(resourcesOf(2)).toEqual([
      {
        attributes: [
          ['service.name', 'frontend'],
          ['service.instance.id', 'frontend-1'],
        ],
        spanCount: 6,
      },
      {
        attributes: [
          ['service.name', 'service-01'],
          ['service.instance.id', 'service-01-1'],
        ],
        spanCount: 2,
      },
      {
        attributes: [
          ['service.name', 'service-01'],
          ['service.instance.id', 'service-01-2'],
        ],
        spanCount: 2,
      },
      {
        attributes: [
          ['service.name', 'frontend'],
          ['service.instance.id', 'frontend-2'],
        ],
        spanCount: 4,
      },
    ]);
    expect(resourcesOf()).toEqual([
      { attributes: [['service.name', 'frontend']], spanCount: 10 },
      { attributes: [['service.name', 'service-01']], spanCount: 4 },
    ]);
  });

  it('generates 80,000 spans in the 120 resources of 40 services with 3 instances each', () => {
    const spec = generateCallTreeSpec(TRACE_ID, {
      serviceCount: 40,
      callDepth: 8,
      calleesPerServiceNode: 4,
      instancesPerService: 3,
      maxSpanCount: 80000,
    });

    expect(spec.spans).toHaveLength(80000);
    expect(specToWireOTLP(spec).resourceSpans).toHaveLength(120);
  });
});

describe('addCallTree', () => {
  it('puts a call tree under a span that was added by hand', () => {
    const builder = createTraceBuilder({ traceID: TRACE_ID, serviceName: 'service-a' });
    const root = builder.addSpan({ name: 'POST /orders', kind: 'server' });
    const worker = builder.addSpan({ name: 'validate', parentSpanID: root, duration: 500 });
    addCallTree(builder, { serviceCount: 2, callDepth: 1 }, root);

    const trace = specToTrace(builder.build());
    expect(trace.spans.map(span => [span.name, span.resource.serviceName, span.parentSpanID])).toEqual([
      ['POST /orders', 'service-a', undefined],
      ['validate', 'service-a', root],
      ['GET /frontend', 'frontend', root],
      ['step-1', 'frontend', '0000000000000003'],
      ['GET /service-01', 'service-01', '0000000000000003'],
      ['step-1', 'service-01', '0000000000000005'],
      ['GET /service-01', 'service-01', '0000000000000003'],
      ['step-1', 'service-01', '0000000000000007'],
    ]);
    expect(worker).toBe('0000000000000002');
    expect(trace.spans[0].duration).toBeGreaterThan(trace.spans[2].duration + 500);
  });
});
