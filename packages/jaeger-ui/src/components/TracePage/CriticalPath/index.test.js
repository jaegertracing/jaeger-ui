// Copyright (c) 2023 The Jaeger Authors
// SPDX-License-Identifier: Apache-2.0

import TraceCriticalPath from './index';
import test1 from './testCases/test1';
import test2 from './testCases/test2';
import test3 from './testCases/test3';
import test4 from './testCases/test4';
import test6 from './testCases/test6';
import test7 from './testCases/test7';
import test5 from './testCases/test5';
import test8 from './testCases/test8';
import test9 from './testCases/test9';
import { spanIDForWire, specToTrace } from '../../../model/test/materializer-otlp';

describe.each([[test1], [test2], [test3], [test4], [test5], [test6], [test7], [test8], [test9]])(
  'Happy Path',
  testProps => {
    it('should find criticalPathSections correctly', () => {
      const { sections, failed, errors } = TraceCriticalPath(testProps.trace);
      expect(sections).toStrictEqual(testProps.criticalPathSections);
      expect(failed).toBe(false);
      expect(errors).toEqual([]);
    });
  }
);

describe('zero start timestamps', () => {
  it('terminates when a parent and child both start at zero', () => {
    const trace = specToTrace({
      traceID: '00000000000000000000000000000002',
      serviceName: 'checkout',
      spans: [
        { spanID: 'parent', name: 'checkout', startTime: 0, duration: 10 },
        { spanID: 'child', name: 'reserve', parentSpanID: 'parent', startTime: 0, duration: 5 },
      ],
    });

    const { sections, failed, errors } = TraceCriticalPath(trace);
    expect(failed).toBe(false);
    expect(errors).toEqual([]);
    expect(sections).toEqual([
      { spanID: spanIDForWire('parent'), sectionStart: 5, sectionEnd: 10 },
      { spanID: spanIDForWire('child'), sectionStart: 0, sectionEnd: 5 },
    ]);
  });
});

describe('criticalPathForTrace immutability', () => {
  it('should not modify the original trace spans', () => {
    const originalSpans = test2.trace.spans.map(span => ({
      spanID: span.spanID,
      startTimeUnixMicros: span.startTimeUnixMicros,
      durationMicros: span.durationMicros,
      name: span.name,
    }));

    TraceCriticalPath(test2.trace);

    test2.trace.spans.forEach((span, i) => {
      const original = originalSpans[i];
      expect(span.spanID).toBe(original.spanID);
      expect(span.startTimeUnixMicros).toBe(original.startTimeUnixMicros);
      expect(span.durationMicros).toBe(original.durationMicros);
      expect(span.name).toBe(original.name);
    });
  });

  it('should not modify span childSpans arrays', () => {
    const originalChildSpans = test2.trace.spans.map(span => ({
      array: span.childSpans,
      length: span.childSpans.length,
    }));

    TraceCriticalPath(test2.trace);

    test2.trace.spans.forEach((span, index) => {
      expect(span.childSpans).toBe(originalChildSpans[index].array);
      expect(span.childSpans.length).toBe(originalChildSpans[index].length);
    });
  });

  it('should not modify span links arrays', () => {
    const originalLinks = test2.trace.spans.map(span => ({
      array: span.links,
      length: span.links.length,
    }));

    TraceCriticalPath(test2.trace);

    test2.trace.spans.forEach((span, index) => {
      expect(span.links).toBe(originalLinks[index].array);
      expect(span.links.length).toBe(originalLinks[index].length);
    });
  });

  it('should not modify non-blocking spans parent childSpans', () => {
    // test5 has a producer/consumer pair where the consumer is non-blocking
    const parentSpan = test5.trace.spans[0];
    const originalChildSpans = [...parentSpan.childSpans];
    const originalLength = originalChildSpans.length;

    TraceCriticalPath(test5.trace);

    expect(parentSpan.childSpans.length).toBe(originalLength);
    expect(parentSpan.childSpans).toEqual(originalChildSpans);
  });
});

// A root span with null childSpans will cause createCPSpanMap to throw naturally.
const badRootSpan = { spanID: 'bad-root', childSpans: null };

describe('criticalPathForTrace error handling', () => {
  it('should return failed:true, empty sections, and the real error message when the only root span throws', () => {
    const { sections, failed, errors } = TraceCriticalPath({ rootSpans: [badRootSpan] });

    expect(failed).toBe(true);
    expect(sections).toEqual([]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(badRootSpan.spanID);
    expect(errors[0]).toMatch(/forEach/);
  });

  it('should return failed:true and partial sections when one of two root spans throws', () => {
    // First root span is invalid (throws), second is a valid root from test1 (succeeds).
    const twoRootTrace = {
      rootSpans: [badRootSpan, ...test1.trace.rootSpans],
    };

    const { sections, failed, errors } = TraceCriticalPath(twoRootTrace);

    expect(failed).toBe(true);
    expect(sections.length).toBeGreaterThan(0);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(badRootSpan.spanID);
  });
});
