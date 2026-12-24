// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { fixtureFile, listTraceFixtures } from './fixtures.ts';

describe('fixtureFile', () => {
  it.each([
    ['http://localhost:5173/api/v3/services', '/responses/api/v3/services.json'],
    ['http://localhost:5173/api/v3/operations?service=frontend', '/responses/api/v3/operations.json'],
    ['http://localhost:5173/api/v3/traces/00a1', '/responses/api/v3/traces/00a1.json'],
    ['http://localhost:5173/api/dependencies?endTs=1&lookback=2', '/responses/api/dependencies.json'],
  ])('finds the file of %s by the path of the request', (requestUrl, file) => {
    expect(fixtureFile(requestUrl, '/responses')).toBe(file);
  });
});

describe('listTraceFixtures', () => {
  const span = { traceId: '00a1', startTimeUnixNano: '0', endTimeUnixNano: '1' };
  const resource = (service: string) => ({
    attributes: [{ key: 'service.name', value: { stringValue: service } }],
  });
  const trace = {
    result: {
      resourceSpans: [
        {
          resource: resource('frontend'),
          scopeSpans: [
            {
              spans: [
                { ...span, spanId: '01', name: 'GET /checkout' },
                { ...span, spanId: '02', parentSpanId: '01', name: 'render page' },
              ],
            },
          ],
        },
        {
          resource: resource('cart'),
          scopeSpans: [{ spans: [{ ...span, spanId: '03', parentSpanId: '01', name: 'GET /cart' }] }],
        },
      ],
    },
  };
  let responsesDir: string;

  beforeAll(async () => {
    responsesDir = await mkdtemp(path.join(tmpdir(), 'fixtures-test-'));
    await mkdir(path.join(responsesDir, 'api/v3/traces'), { recursive: true });
    await writeFile(path.join(responsesDir, 'api/v3/traces/00a1.json'), JSON.stringify(trace));
    await writeFile(path.join(responsesDir, 'api/v3/services.json'), '{"services":["cart","frontend"]}');
  });

  afterAll(() => rm(responsesDir, { recursive: true }));

  it('lists the fixtures that hold a trace, with what each trace holds', async () => {
    expect(await listTraceFixtures(responsesDir)).toEqual([
      {
        traceId: '00a1',
        spanCount: 3,
        serviceCount: 2,
        rootSpan: 'frontend: GET /checkout',
        file: 'api/v3/traces/00a1.json',
      },
    ]);
  });
});
