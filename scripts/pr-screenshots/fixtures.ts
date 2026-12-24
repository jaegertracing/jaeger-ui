// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

/**
 * The directory of the fixtures. A fixture is a JSON file that holds the body with which the
 * Jaeger Query API answers one request, at the path of that request.
 */
export const RESPONSES_DIR = path.join(import.meta.dirname, 'responses');

/**
 * Returns the fixture file that answers a request, whatever the query of the request:
 * `/api/v3/operations?service=frontend` gives `<responsesDir>/api/v3/operations.json`.
 */
export function fixtureFile(requestUrl: string, responsesDir = RESPONSES_DIR): string {
  return path.join(responsesDir, `${new URL(requestUrl).pathname}.json`);
}

/** What `--list-traces` prints about a fixture that holds a trace. */
export interface ITraceFixture {
  /** The trace is on the page `/trace/<traceId>`. */
  traceId: string;
  spanCount: number;
  serviceCount: number;
  /** The service and the name of the span that has no parent. */
  rootSpan: string;
  /** Relative to the directory of the fixtures. */
  file: string;
}

interface IResourceSpans {
  resource: { attributes: { key: string; value: { stringValue?: string } }[] };
  scopeSpans: { spans: { traceId: string; parentSpanId?: string; name: string }[] }[];
}

/** Lists the fixtures whose body is a trace, which is the body of `GET /api/v3/traces/{traceId}`. */
export async function listTraceFixtures(responsesDir = RESPONSES_DIR): Promise<ITraceFixture[]> {
  const files = (await readdir(responsesDir, { recursive: true })).filter(file => file.endsWith('.json'));
  const traces: ITraceFixture[] = [];
  for (const file of files.sort()) {
    const body = JSON.parse(await readFile(path.join(responsesDir, file), 'utf8'));
    const resourceSpans: IResourceSpans[] | undefined = body?.result?.resourceSpans;
    if (!Array.isArray(resourceSpans)) continue;
    const spans = resourceSpans.flatMap(({ resource, scopeSpans }) => {
      const service = resource.attributes.find(attribute => attribute.key === 'service.name')?.value
        .stringValue;
      return scopeSpans.flatMap(scope => scope.spans.map(span => ({ ...span, service })));
    });
    const root = spans.find(span => !span.parentSpanId);
    traces.push({
      traceId: spans[0].traceId,
      spanCount: spans.length,
      serviceCount: new Set(spans.map(span => span.service)).size,
      rootSpan: `${root?.service}: ${root?.name}`,
      file,
    });
  }
  return traces;
}
