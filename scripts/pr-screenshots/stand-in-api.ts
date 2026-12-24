// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { readFile } from 'node:fs/promises';

import type { BrowserContext } from 'playwright-core';

import { fixtureFile } from './fixtures.ts';

/**
 * Answers every `fetch` and XMLHttpRequest request of the pages of `context` inside the browser,
 * so that a page shows fixtures only and its requests reach no Jaeger backend. A request gets
 * the content of its fixture file, or status 404 when that file does not exist.
 *
 * Returns a list that receives the fixture file of each request that got status 404.
 */
export async function answerApiRequests(context: BrowserContext): Promise<string[]> {
  const missingFixtureFiles: string[] = [];
  await context.route('**/*', async route => {
    const request = route.request();
    if (!['fetch', 'xhr'].includes(request.resourceType())) return route.fallback();
    const file = fixtureFile(request.url());
    const body = await readFile(file, 'utf8').catch(() => undefined);
    if (body === undefined) missingFixtureFiles.push(file);
    return route.fulfill({
      status: body === undefined ? 404 : 200,
      contentType: 'application/json',
      body: body ?? '{}',
    });
  });
  return missingFixtureFiles;
}
