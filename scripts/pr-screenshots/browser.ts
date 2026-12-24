// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import { type Browser, type BrowserContext, type Page, chromium } from 'playwright-core';

import type { ThemeMode } from '../../packages/jaeger-ui/src/components/App/ThemeStorage.ts';
import type { ICheckout } from './checkout.ts';
import type { IDevServer } from './dev-server.ts';
import type { IImageRecord } from './record.ts';
import { type IRect, type IShot, type TSide, type TStep, imageFileName } from './shot-list.ts';
import { answerApiRequests } from './stand-in-api.ts';

/** The time that a page reads from the clock when it opens, shortly after the traces of the fixtures. */
const CLOCK_START = new Date('2026-01-01T12:05:00Z');
const CAPTURE_INTERVAL_MS = 250;
const MAX_CAPTURES = 40;
const MAX_ATTEMPTS = 3;

export function launchChrome(): Promise<Browser> {
  return chromium.launch({ channel: 'chrome', headless: true });
}

/**
 * Creates a context that gives a page the same surroundings on every run: the viewport and the
 * device scale factor of the shot, the theme as the color scheme that the browser reports, a
 * fixed locale and time zone, a clock that starts at a fixed time, and no stored state. The
 * clock runs, because a debounced update of the page never happens under a clock that stands.
 */
async function newContext(browser: Browser, shot: IShot, theme: ThemeMode): Promise<BrowserContext> {
  const context = await browser.newContext({
    viewport: shot.viewport,
    deviceScaleFactor: shot.deviceScaleFactor,
    colorScheme: theme,
    locale: 'en-US',
    timezoneId: 'UTC',
  });
  await context.clock.install({ time: CLOCK_START });
  return context;
}

async function runStep(page: Page, step: TStep): Promise<void> {
  if ('click' in step) {
    for (let i = 0; i < (step.times ?? 1); i++) await page.locator(step.click).first().click();
  } else if ('hover' in step) {
    await page.locator(step.hover).first().hover();
  } else if ('focus' in step) {
    await page.locator(step.focus).first().focus();
  } else if ('press' in step) {
    for (let i = 0; i < (step.times ?? 1); i++) await page.keyboard.press(step.press);
  } else {
    await page.locator(step.waitFor).first().waitFor();
  }
}

/**
 * Returns the smallest rectangle with integer edges that holds every rectangle of `rects` grown
 * by `margin`, cut at the edges of the viewport.
 */
export function clipAroundRects(rects: IRect[], margin: number, viewport: IShot['viewport']): IRect {
  const left = Math.max(0, Math.floor(Math.min(...rects.map(rect => rect.x)) - margin));
  const top = Math.max(0, Math.floor(Math.min(...rects.map(rect => rect.y)) - margin));
  const right = Math.min(
    viewport.width,
    Math.ceil(Math.max(...rects.map(rect => rect.x + rect.width)) + margin)
  );
  const bottom = Math.min(
    viewport.height,
    Math.ceil(Math.max(...rects.map(rect => rect.y + rect.height)) + margin)
  );
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Returns the rectangle of the capture area of a shot, or undefined for the whole viewport. */
async function clipOfCaptureArea(page: Page, shot: IShot): Promise<IRect | undefined> {
  const area = shot.captureArea;
  if (!area) return undefined;
  if ('clip' in area) return area.clip;
  await page.locator(area.elements).first().waitFor();
  const rects = await page.locator(area.elements).evaluateAll(elements =>
    elements.map(element => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    })
  );
  const clip = clipAroundRects(
    rects.filter(rect => rect.width > 0 && rect.height > 0),
    area.margin ?? 0,
    shot.viewport
  );
  if (!(clip.width > 0 && clip.height > 0)) {
    throw new Error(
      `captureArea.elements ${JSON.stringify(area.elements)} matches no element in the viewport`
    );
  }
  return clip;
}

/** Captures until two captures in a row are the same, and returns the PNG data of the last one. */
async function captureStableImage(page: Page, shot: IShot): Promise<Buffer> {
  let previousCapture: Buffer | undefined;
  for (let capture = 0; capture < MAX_CAPTURES; capture++) {
    const clip = await clipOfCaptureArea(page, shot);
    const data = await page.screenshot({ clip, animations: 'disabled' });
    if (previousCapture?.equals(data)) return data;
    previousCapture = data;
    await page.waitForTimeout(CAPTURE_INTERVAL_MS);
  }
  throw new Error(`the page still changed after ${MAX_CAPTURES} captures`);
}

/** Takes one image of a shot, writes it to `outputDir` and returns its record. */
export async function takeImage(
  browser: Browser,
  checkout: ICheckout,
  server: IDevServer,
  shot: IShot,
  side: TSide,
  theme: ThemeMode,
  outputDir: string
): Promise<IImageRecord> {
  const fileName = imageFileName(shot, side, theme);
  try {
    // A dev server that finds a dependency which it has not bundled yet bundles it and reloads
    // the page, at any moment from the first request on. An attempt in which the page asked for
    // its document more than once is therefore repeated, in a new context.
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const context = await newContext(browser, shot, theme);
      try {
        const missingFixtureFiles = await answerApiRequests(context);
        const page = await context.newPage();
        const pageErrors: string[] = [];
        let documentRequestCount = 0;
        page.on('pageerror', error => pageErrors.push(error.message));
        page.on('request', request => {
          const isMainFrameNavigation = request.isNavigationRequest() && request.frame() === page.mainFrame();
          if (isMainFrameNavigation && !request.redirectedFrom()) documentRequestCount++;
        });

        let data: Buffer | undefined;
        let failure: Error | undefined;
        try {
          await page.goto(server.origin + shot.url);
          for (const [index, step] of shot.steps.entries()) {
            await runStep(page, step).catch((error: Error) => {
              throw new Error(`step ${index + 1} ${JSON.stringify(step)} failed: ${error.message}`, {
                cause: error,
              });
            });
          }
          data = await captureStableImage(page, shot);
        } catch (error) {
          failure = error as Error;
        }

        if (missingFixtureFiles.length) {
          throw new Error(
            `the page asked for data that has no fixture: add ${missingFixtureFiles.join(', ')}`
          );
        }
        if (documentRequestCount <= 1) {
          if (!data) throw failure;
          await writeFile(path.join(outputDir, fileName), data);
          const { pathname, search } = new URL(page.url());
          return {
            fileName,
            shotName: shot.name,
            side,
            theme,
            commit: checkout.commit,
            url: pathname + search,
            chromeVersion: browser.version(),
            sha256: createHash('sha256').update(data).digest('hex'),
            pageErrors,
          };
        }
      } finally {
        await context.close();
      }
    }
    throw new Error(`the dev server reloaded the page in each of ${MAX_ATTEMPTS} attempts`);
  } catch (error) {
    throw new Error(`${fileName}: ${(error as Error).message}`, { cause: error });
  }
}
