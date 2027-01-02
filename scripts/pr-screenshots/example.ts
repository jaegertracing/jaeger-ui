// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

// This file is the template of the capture file that a pull request with a visual change writes
// for its own screenshots (AGENTS.md, "Screenshots of a visual change"). Its only import is a
// type, which is erased when it runs, so a copy of it outside the repository runs as it is:
//
//   scripts/pr-screenshots.sh scripts/pr-screenshots/example.ts

import type { ICaptureTools } from './run-capture-file.ts';

// Both themes are the default. A capture file that needs one theme exports it:
// export const themes = ['light'];

export default async function captureTracePage({ openPage, takeScreenshot, traceID }: ICaptureTools) {
  const page = await openPage(`/trace/${traceID}`);
  await page.locator('.span-row').first().waitFor();
  await takeScreenshot(page, 'trace-timeline');

  // The detail of a span opens in a side panel and not in the row of the span.
  await page.locator('.span-row').nth(1).click();
  await page.locator('.SpanTitle--prefix', { hasText: 'Span:' }).waitFor();
  await takeScreenshot(page, 'span-detail');

  await page.getByText('Trace Timeline').click();
  await page.getByText('Trace Graph').click();
  // The pointer leaves the header, where it sometimes opens the "About Jaeger" menu over the page.
  await page.mouse.move(0, 0);
  // Without this wait the image shows the graph before its layout, which is an empty area.
  await page.locator('.TraceGraph--dag .plexus-Digraph--MeasurableHtmlNode').first().waitFor();
  await takeScreenshot(page, 'trace-graph', { elements: '.TraceGraph--dag' });
}
