// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { type Browser, type Page, chromium } from 'playwright-core';

import type { ThemeMode } from '../../packages/jaeger-ui/src/components/App/ThemeStorage.ts';

/**
 * The part of the viewport that an image keeps, in CSS px. `elements` is a Playwright selector,
 * and the image keeps the smallest rectangle that holds every element that matches it, grown by
 * `margin` on each edge.
 */
export type TCaptureArea =
  | { clip: { x: number; y: number; width: number; height: number } }
  | { elements: string; margin?: number };

/**
 * The time that a page reads from its clock when it opens. It is five minutes after the start
 * of a trace that `pnpm run generate:trace` makes without `--start-now`, so a time that the
 * page shows relative to now, and the time range of a search, are the same on every run.
 */
const CLOCK_START = new Date('2026-02-02T02:45:00Z');
const VIEWPORT = { width: 1440, height: 900 };
const CAPTURE_INTERVAL_MS = 250;
const MAX_CAPTURES = 40;

/** What takeScreenshot() and wasReloadedByDevServer() need to know about an opened page. */
const openedPages = new WeakMap<Page, { pageErrors: string[]; wasReloadedByDevServer: boolean }>();

/** Launches the installed Google Chrome without a window. */
export function launchChrome(): Promise<Browser> {
  return chromium.launch({ channel: 'chrome', headless: true });
}

/** Opens `url` in a context of its own, which gives the page the same surroundings on every run. */
export async function openPage(browser: Browser, url: string, theme: ThemeMode): Promise<Page> {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 2,
    colorScheme: theme,
    locale: 'en-US',
    timezoneId: 'UTC',
  });
  // The clock runs, because a debounced update of the page never happens under a clock that stands.
  await context.clock.install({ time: CLOCK_START });
  const page = await context.newPage();
  const openedPage = { pageErrors: [] as string[], wasReloadedByDevServer: false };
  openedPages.set(page, openedPage);
  // An error that a timer callback throws is not among them, because the installed clock
  // catches it and writes it to the console.
  page.on('pageerror', error => openedPage.pageErrors.push(error.message));
  page.on('websocket', webSocket =>
    webSocket.on('framereceived', ({ payload }) => {
      if (!payload.includes('"full-reload"')) return;
      openedPage.wasReloadedByDevServer = true;
      // The call that the capture function waits in fails at once, and not after its timeout.
      void page.close();
    })
  );
  await page.goto(url);
  return page;
}

/**
 * A Vite dev server that finds a dependency to optimize after it started tells the page to load
 * again, which puts the page back into its first state in the middle of a run. openPage()
 * closes such a page.
 */
export function wasReloadedByDevServer(page: Page): boolean {
  return openedPages.get(page)!.wasReloadedByDevServer;
}

/** Returns the rectangle of a capture area, or undefined for the whole viewport. */
async function clipOfCaptureArea(page: Page, area?: TCaptureArea) {
  if (!area) return undefined;
  if ('clip' in area) return area.clip;
  await page.locator(area.elements).first().waitFor();
  const margin = area.margin ?? 0;
  const rects = (
    await page.locator(area.elements).evaluateAll(elements =>
      elements.map(element => {
        const { left, top, right, bottom } = element.getBoundingClientRect();
        return { left, top, right, bottom };
      })
    )
  ).filter(rect => rect.right > rect.left && rect.bottom > rect.top);
  const left = Math.max(0, Math.floor(Math.min(...rects.map(rect => rect.left)) - margin));
  const top = Math.max(0, Math.floor(Math.min(...rects.map(rect => rect.top)) - margin));
  const right = Math.min(VIEWPORT.width, Math.ceil(Math.max(...rects.map(rect => rect.right)) + margin));
  const bottom = Math.min(VIEWPORT.height, Math.ceil(Math.max(...rects.map(rect => rect.bottom)) + margin));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * Writes an image of the page to `file`. The image is taken when two captures in a row are the
 * same, so that it does not show a page in the middle of an update. A page that threw an error
 * gives no image, because the error can be the reason that the page shows no data.
 */
export async function takeScreenshot(page: Page, file: string, captureArea?: TCaptureArea): Promise<void> {
  const { pageErrors } = openedPages.get(page)!;
  let previousCapture: Buffer | undefined;
  for (let capture = 0; capture < MAX_CAPTURES; capture++) {
    const clip = await clipOfCaptureArea(page, captureArea);
    const data = await page.screenshot({ clip, animations: 'disabled' });
    if (pageErrors.length > 0) throw new Error(`${file}: the page threw: ${pageErrors.join('; ')}`);
    if (previousCapture?.equals(data)) {
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, data);
      return;
    }
    previousCapture = data;
    await page.waitForTimeout(CAPTURE_INTERVAL_MS);
  }
  throw new Error(`${file}: the page still changed after ${MAX_CAPTURES} captures`);
}
