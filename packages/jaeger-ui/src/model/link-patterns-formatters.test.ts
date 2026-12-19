// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';

import { computeLinks, computeTraceLink, processLinkPattern } from './link-patterns';
import { specToTrace } from './test/materializer-otlp';

const START = 1_700_000_000_000_000;

function makeTrace() {
  return specToTrace({
    traceID: '0123456789abcdef0123456789abcdef',
    serviceName: 'svc',
    resourceAttributes: [{ key: 'pod', value: 'pod-7' }],
    spans: [
      {
        spanID: '0000000000000001',
        name: 'GET /',
        startTime: START,
        duration: 5000,
        attributes: [{ key: 'http.status_code', value: 500 }],
      },
    ],
  });
}

type TPatterns = Parameters<typeof computeLinks>[0];
const patterns = (ps: Record<string, unknown>[]): TPatterns =>
  ps.map(processLinkPattern).filter(Boolean) as TPatterns;

describe('link pattern formatters', () => {
  it('span attribute link with a formatter is produced', () => {
    const trace = makeTrace();
    const span = trace.spans[0];
    const lp = patterns([
      {
        type: 'attributes',
        key: 'http.status_code',
        url: 'https://logs.example/?from=#{startTime | add -60000000}',
        text: 'logs',
      },
    ]);
    const links = computeLinks(lp, span, span.attributes, 0, trace);
    expect(links).toEqual([{ url: `https://logs.example/?from=${START - 60_000_000}`, text: 'logs' }]);
  });

  it('trace link applies the formatter once', () => {
    const trace = makeTrace();
    const lp = patterns([
      { type: 'traces', url: 'https://logs.example/?from=#{startTime | add -60000000}', text: 'logs' },
    ]);
    const links = computeTraceLink(lp, trace);
    expect(links[0].url).toBe(`https://logs.example/?from=${START - 60_000_000}`);
  });

  it('span link using trace.traceID with pad_start is produced', () => {
    const trace = makeTrace();
    const span = trace.spans[0];
    const lp = patterns([
      {
        type: 'attributes',
        key: 'http.status_code',
        url: 'https://logs/?t=#{trace.traceID | pad_start 34 0}',
        text: 'l',
      },
    ]);
    expect(computeLinks(lp, span, span.attributes, 0, trace)).toEqual([
      { url: 'https://logs/?t=000123456789abcdef0123456789abcdef', text: 'l' },
    ]);
  });

  it('span link without a formatter still works', () => {
    const trace = makeTrace();
    const span = trace.spans[0];
    const lp = patterns([
      { type: 'attributes', key: 'http.status_code', url: 'https://x/#{pod}/#{http.status_code}', text: 't' },
    ]);
    expect(computeLinks(lp, span, span.attributes, 0, trace)).toEqual([
      { url: 'https://x/pod-7/500', text: 't' },
    ]);
  });
});
