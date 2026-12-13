// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import {
  findServerChildSpan,
  createViewedBoundsFunc,
  isErrorSpan,
  getErredDescendants,
  getNearestSpanWithRow,
  isKindClient,
  isKindProducer,
} from './utils';

import { SpanKind, StatusCode } from '../../../types/otel';
import { specToTrace } from '../../../model/test/materializer-otlp';

describe('TraceTimelineViewer/utils', () => {
  describe('getViewedBounds()', () => {
    it('works for the full range', () => {
      const args = { min: 1, max: 2, viewStart: 0, viewEnd: 1 };
      const { start, end } = createViewedBoundsFunc(args)(1, 2);
      expect(start).toBe(0);
      expect(end).toBe(1);
    });

    it('works for a sub-range with a full view', () => {
      const args = { min: 1, max: 2, viewStart: 0, viewEnd: 1 };
      const { start, end } = createViewedBoundsFunc(args)(1.25, 1.75);
      expect(start).toBe(0.25);
      expect(end).toBe(0.75);
    });

    it('works for a sub-range that fills the view', () => {
      const args = { min: 1, max: 2, viewStart: 0.25, viewEnd: 0.75 };
      const { start, end } = createViewedBoundsFunc(args)(1.25, 1.75);
      expect(start).toBe(0);
      expect(end).toBe(1);
    });

    it('works for a sub-range that within a sub-view', () => {
      const args = { min: 100, max: 200, viewStart: 0.1, viewEnd: 0.9 };
      const { start, end } = createViewedBoundsFunc(args)(130, 170);
      expect(start).toBe(0.25);
      expect(end).toBe(0.75);
    });
  });

  describe('isErrorSpan()', () => {
    it('returns true when span has ERROR status code', () => {
      const span = {
        status: { code: StatusCode.ERROR },
      };
      expect(isErrorSpan(span)).toBe(true);
    });

    it('returns false when span has OK status code', () => {
      const span = {
        status: { code: StatusCode.OK },
      };
      expect(isErrorSpan(span)).toBe(false);
    });

    it('returns false when span has UNSET status code', () => {
      const span = {
        status: { code: StatusCode.UNSET },
      };
      expect(isErrorSpan(span)).toBe(false);
    });
  });

  describe('getErredDescendants()', () => {
    it('finds errors only among the descendants', () => {
      // Using a string to generate the test spans. Each line results in a span. The
      // left number indicates whether or not the generated span has a descendant
      // with an error status (the expectation). The length of the line indicates the
      // depth of the span (i.e. further right is higher depth). The right number
      // indicates whether or not the span has an error status.
      const config = `
        1   0
        1     0
        0       1
        0     0
        1     0
        1       1
        0         1
        0           0
        1         0
        0           1
        0   0
      `
        .trim()
        .split('\n')
        .map(s => s.trim());
      // Get the expectation, str -> number -> bool
      const expectations = config.map(s => Boolean(Number(s[0])));
      const spans = config.map(line => ({
        depth: line.length,
        status: { code: +line.slice(-1) ? StatusCode.ERROR : StatusCode.OK },
      }));

      expectations.forEach((target, i) => {
        // include the index in the expect condition to know which span failed
        // (if there is a failure, that is)
        const result = [i, getErredDescendants(spans, i).length > 0];
        expect(result).toEqual([i, target]);
      });
    });

    it('leaves out the descendants in skipIDs', () => {
      const error = { code: StatusCode.ERROR };
      const spans = [
        { spanID: 'a', depth: 0, status: { code: StatusCode.OK } },
        { spanID: 'b', depth: 1, status: error },
        { spanID: 'c', depth: 2, status: error },
      ];
      expect(getErredDescendants(spans, 0, new Set(['b'])).map(s => s.spanID)).toEqual(['c']);
      expect(getErredDescendants(spans, 0, new Set(['b', 'c']))).toEqual([]);
    });

    it('returns the erred descendants in tree order and stops at the end of the subtree', () => {
      const error = { code: StatusCode.ERROR };
      const ok = { code: StatusCode.OK };
      const spans = [
        { spanID: 'root', depth: 0, status: ok },
        { spanID: 'a', depth: 1, status: ok },
        { spanID: 'a1', depth: 2, status: error },
        { spanID: 'b', depth: 1, status: error },
        { spanID: 'b1', depth: 2, status: error },
        { spanID: 'sibling', depth: 0, status: error },
      ];
      expect(getErredDescendants(spans, 0).map(s => s.spanID)).toEqual(['a1', 'b', 'b1']);
      expect(getErredDescendants(spans, 1).map(s => s.spanID)).toEqual(['a1']);
    });
  });

  describe('getNearestSpanWithRow()', () => {
    // root -> a -> b -> c
    const root = { spanID: 'root' };
    const a = { spanID: 'a', parentSpan: root };
    const b = { spanID: 'b', parentSpan: a };
    const c = { spanID: 'c', parentSpan: b };

    it('returns the span itself when the filter leaves it a row', () => {
      expect(getNearestSpanWithRow(c, new Set(), false)).toBe(c);
      expect(getNearestSpanWithRow(c, new Set(), true)).toBe(c);
    });

    it('returns the nearest ancestor not filtered out in lift mode', () => {
      expect(getNearestSpanWithRow(c, new Set(['c', 'b']), false)).toBe(a);
      expect(getNearestSpanWithRow(c, new Set(['c', 'a']), false)).toBe(b);
    });

    it('returns the parent of the outermost filtered-out ancestor in remove mode', () => {
      expect(getNearestSpanWithRow(c, new Set(['a']), true)).toBe(root);
      expect(getNearestSpanWithRow(c, new Set(['b', 'c']), true)).toBe(a);
    });

    it('returns the span itself when no ancestor has a row', () => {
      expect(getNearestSpanWithRow(c, new Set(['root', 'a', 'b', 'c']), false)).toBe(c);
      expect(getNearestSpanWithRow(c, new Set(['root']), true)).toBe(c);
    });
  });

  describe('findServerChildSpan()', () => {
    const buildOtelTrace = spans =>
      specToTrace({
        traceID: '0123456789abcdef0123456789abcdef',
        serviceName: 'frontend',
        spans,
      });

    it('returns false if the span is not a client', () => {
      const trace = buildOtelTrace([
        { spanID: 'root', name: 'op', kind: 'internal', startTime: 1000, duration: 500 },
        {
          spanID: 'server-child',
          name: 'GET /api',
          kind: 'server',
          serviceName: 'backend',
          parentSpanID: 'root',
          startTime: 1010,
          duration: 300,
        },
      ]);
      expect(findServerChildSpan(trace.spans[0])).toBe(false);
    });

    it('returns false when a client span has no children', () => {
      const trace = buildOtelTrace([
        { spanID: 'client', name: 'request', kind: 'client', startTime: 1000, duration: 100 },
      ]);
      expect(findServerChildSpan(trace.spans[0])).toBe(false);
    });

    it('returns null when a client span has children but no direct SERVER child', () => {
      const trace = buildOtelTrace([
        { spanID: 'client', name: 'request', kind: 'client', startTime: 1000, duration: 500 },
        {
          spanID: 'internal-child',
          name: 'serialization',
          kind: 'internal',
          parentSpanID: 'client',
          startTime: 1010,
          duration: 100,
        },
        {
          spanID: 'producer-child',
          name: 'publish',
          kind: 'producer',
          parentSpanID: 'client',
          startTime: 1120,
          duration: 100,
        },
      ]);
      expect(findServerChildSpan(trace.spans[0])).toBeNull();
    });

    it('returns the single direct SERVER child of a client span', () => {
      const trace = buildOtelTrace([
        { spanID: 'client', name: 'request', kind: 'client', startTime: 1000, duration: 500 },
        {
          spanID: 'server-child',
          name: 'GET /api',
          kind: 'server',
          serviceName: 'backend',
          parentSpanID: 'client',
          startTime: 1050,
          duration: 300,
        },
      ]);
      expect(findServerChildSpan(trace.spans[0])).toBe(trace.spans[1]);
    });

    it('returns the first direct SERVER child when preceded by an INTERNAL child and followed by another SERVER child', () => {
      const trace = buildOtelTrace([
        { spanID: 'client', name: 'request', kind: 'client', startTime: 1000, duration: 500 },
        {
          spanID: 'internal-child',
          name: 'prepare',
          kind: 'internal',
          parentSpanID: 'client',
          startTime: 1010,
          duration: 50,
        },
        {
          spanID: 'server-1',
          name: 'GET /first',
          kind: 'server',
          serviceName: 'backend-1',
          parentSpanID: 'client',
          startTime: 1070,
          duration: 100,
        },
        {
          spanID: 'producer-child',
          name: 'publish',
          kind: 'producer',
          parentSpanID: 'client',
          startTime: 1180,
          duration: 50,
        },
        {
          spanID: 'server-2',
          name: 'GET /second',
          kind: 'server',
          serviceName: 'backend-2',
          parentSpanID: 'client',
          startTime: 1240,
          duration: 100,
        },
      ]);
      expect(findServerChildSpan(trace.spans[0])).toBe(trace.spans[2]);
    });

    it('finds a direct SERVER child after an earlier INTERNAL child with descendants', () => {
      const trace = buildOtelTrace([
        { spanID: 'client', name: 'request', kind: 'client', startTime: 1000, duration: 500 },
        {
          spanID: 'internal-child',
          name: 'serialization',
          kind: 'internal',
          parentSpanID: 'client',
          startTime: 1010,
          duration: 100,
        },
        {
          spanID: 'grandchild',
          name: 'encode-request',
          kind: 'internal',
          parentSpanID: 'internal-child',
          startTime: 1020,
          duration: 50,
        },
        {
          spanID: 'server-child',
          name: 'GET /api',
          kind: 'server',
          serviceName: 'backend',
          parentSpanID: 'client',
          startTime: 1150,
          duration: 300,
        },
      ]);

      expect(trace.spans.map(s => ({ name: s.name, depth: s.depth, kind: s.kind }))).toEqual([
        { name: 'request', depth: 0, kind: SpanKind.CLIENT },
        { name: 'serialization', depth: 1, kind: SpanKind.INTERNAL },
        { name: 'encode-request', depth: 2, kind: SpanKind.INTERNAL },
        { name: 'GET /api', depth: 1, kind: SpanKind.SERVER },
      ]);

      expect(findServerChildSpan(trace.spans[0])).toBe(trace.spans[3]);
    });

    it('finds a direct SERVER child after multiple nested INTERNAL subtrees and deeply nested descendants', () => {
      const trace = buildOtelTrace([
        { spanID: 'client', name: 'request', kind: 'client', startTime: 1000, duration: 1000 },
        {
          spanID: 'internal-1',
          name: 'middleware',
          kind: 'internal',
          parentSpanID: 'client',
          startTime: 1010,
          duration: 200,
        },
        {
          spanID: 'internal-1-a',
          name: 'auth-check',
          kind: 'internal',
          parentSpanID: 'internal-1',
          startTime: 1020,
          duration: 150,
        },
        {
          spanID: 'internal-1-b',
          name: 'verify-jwt',
          kind: 'internal',
          parentSpanID: 'internal-1-a',
          startTime: 1030,
          duration: 100,
        },
        {
          spanID: 'internal-1-c',
          name: 'parse-claims',
          kind: 'internal',
          parentSpanID: 'internal-1-b',
          startTime: 1040,
          duration: 50,
        },
        {
          spanID: 'internal-2',
          name: 'dns-lookup',
          kind: 'internal',
          parentSpanID: 'client',
          startTime: 1220,
          duration: 100,
        },
        {
          spanID: 'internal-2-a',
          name: 'cache-lookup',
          kind: 'internal',
          parentSpanID: 'internal-2',
          startTime: 1230,
          duration: 50,
        },
        {
          spanID: 'server-child',
          name: 'POST /orders',
          kind: 'server',
          serviceName: 'orders-svc',
          parentSpanID: 'client',
          startTime: 1350,
          duration: 500,
        },
      ]);

      const serverSpan = trace.spans.find(s => s.name === 'POST /orders');
      expect(findServerChildSpan(trace.spans[0])).toBe(serverSpan);
    });

    it('does not match a nested SERVER grandchild when there is no direct SERVER child', () => {
      const trace = buildOtelTrace([
        { spanID: 'client', name: 'request', kind: 'client', startTime: 1000, duration: 500 },
        {
          spanID: 'internal-child',
          name: 'middleware',
          kind: 'internal',
          parentSpanID: 'client',
          startTime: 1010,
          duration: 400,
        },
        {
          spanID: 'nested-server',
          name: 'GET /nested',
          kind: 'server',
          serviceName: 'nested-svc',
          parentSpanID: 'internal-child',
          startTime: 1050,
          duration: 200,
        },
      ]);

      expect(findServerChildSpan(trace.spans[0])).toBeNull();
    });

    it('prefers a later direct SERVER child over an earlier nested SERVER grandchild', () => {
      const trace = buildOtelTrace([
        { spanID: 'client', name: 'request', kind: 'client', startTime: 1000, duration: 800 },
        {
          spanID: 'internal-child',
          name: 'middleware',
          kind: 'internal',
          parentSpanID: 'client',
          startTime: 1010,
          duration: 200,
        },
        {
          spanID: 'nested-server',
          name: 'GET /nested',
          kind: 'server',
          serviceName: 'nested-svc',
          parentSpanID: 'internal-child',
          startTime: 1020,
          duration: 150,
        },
        {
          spanID: 'direct-server',
          name: 'GET /direct',
          kind: 'server',
          serviceName: 'direct-svc',
          parentSpanID: 'client',
          startTime: 1300,
          duration: 400,
        },
      ]);

      const directServer = trace.spans.find(s => s.name === 'GET /direct');
      expect(findServerChildSpan(trace.spans[0])).toBe(directServer);
    });

    it('does not match a SERVER sibling outside the client subtree', () => {
      const trace = buildOtelTrace([
        { spanID: 'root', name: 'entry', kind: 'internal', startTime: 1000, duration: 900 },
        {
          spanID: 'client',
          name: 'request',
          kind: 'client',
          parentSpanID: 'root',
          startTime: 1010,
          duration: 200,
        },
        {
          spanID: 'sibling-server',
          name: 'GET /sibling',
          kind: 'server',
          serviceName: 'sibling-svc',
          parentSpanID: 'root',
          startTime: 1300,
          duration: 400,
        },
      ]);

      const clientSpan = trace.spans.find(s => s.name === 'request');
      expect(findServerChildSpan(clientSpan)).toBe(false);
    });

    it('resolves adjacent independent client subtrees independently', () => {
      const trace = buildOtelTrace([
        { spanID: 'root', name: 'entry', kind: 'internal', startTime: 1000, duration: 1000 },
        {
          spanID: 'client-1',
          name: 'first-call',
          kind: 'client',
          parentSpanID: 'root',
          startTime: 1010,
          duration: 200,
        },
        {
          spanID: 'client-1-internal',
          name: 'local-step',
          kind: 'internal',
          parentSpanID: 'client-1',
          startTime: 1020,
          duration: 100,
        },
        {
          spanID: 'client-2',
          name: 'second-call',
          kind: 'client',
          parentSpanID: 'root',
          startTime: 1300,
          duration: 500,
        },
        {
          spanID: 'client-2-server',
          name: 'GET /second',
          kind: 'server',
          serviceName: 'svc-2',
          parentSpanID: 'client-2',
          startTime: 1350,
          duration: 400,
        },
      ]);

      const client1 = trace.spans.find(s => s.name === 'first-call');
      const client2 = trace.spans.find(s => s.name === 'second-call');
      const client2Server = trace.spans.find(s => s.name === 'GET /second');
      expect(findServerChildSpan(client1)).toBeNull();
      expect(findServerChildSpan(client2)).toBe(client2Server);
    });
  });

  describe('isKindClient()', () => {
    it('returns true when span kind is CLIENT', () => {
      const span = { kind: SpanKind.CLIENT };
      expect(isKindClient(span)).toBe(true);
    });

    it('returns false when span kind is not CLIENT', () => {
      const span = { kind: SpanKind.SERVER };
      expect(isKindClient(span)).toBe(false);
    });
  });

  describe('isKindProducer()', () => {
    it('returns true when span kind is PRODUCER', () => {
      const span = { kind: SpanKind.PRODUCER };
      expect(isKindProducer(span)).toBe(true);
    });

    it('returns false when span kind is not PRODUCER', () => {
      const span = { kind: SpanKind.CLIENT };
      expect(isKindProducer(span)).toBe(false);
    });
  });
});
