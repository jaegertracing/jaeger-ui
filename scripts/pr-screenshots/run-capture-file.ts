// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

// scripts/pr-screenshots.sh runs this script once for each UI that it started:
//
//   node run-capture-file.ts <capture file> <UI URL> <before|after> <output directory> <trace ID>

import path from 'node:path';
import { pathToFileURL } from 'node:url';

import type { Page } from 'playwright-core';

import type { ThemeMode } from '../../packages/jaeger-ui/src/components/App/ThemeStorage.ts';
import {
  type TCaptureArea,
  launchChrome,
  openPage,
  takeScreenshot,
  wasReloadedByDevServer,
} from './browser.ts';
import { writeScreenshotsMarkdown } from './screenshots-markdown.ts';

/** What the function of a capture file receives. It is called once for each theme. */
export interface ICaptureTools {
  /** Opens a page of the UI in the theme of the call. `path` is relative to the root of the UI. */
  openPage(path: string): Promise<Page>;
  /**
   * Writes an image of the page under `name`, which is its heading in screenshots.md. Without a
   * capture area the image is the whole viewport.
   */
  takeScreenshot(page: Page, name: string, captureArea?: TCaptureArea): Promise<void>;
  /** The trace that `pnpm run generate:trace` sent to the Jaeger behind the UI. */
  traceID: string;
}

/** A capture file exports the function as its default export, and `themes` to take fewer than both. */
interface ICaptureFile {
  default: (tools: ICaptureTools) => Promise<void>;
  themes?: ThemeMode[];
}

const MAX_ATTEMPTS = 3;
const [captureFile, uiUrl, label, outputDir, traceID] = process.argv.slice(2);
const { default: capture, themes = ['light', 'dark'] }: ICaptureFile = await import(
  pathToFileURL(captureFile).href
);

const browser = await launchChrome();
try {
  for (const theme of themes) {
    for (let attempt = 1, isDone = false; !isDone; attempt++) {
      const pages: Page[] = [];
      // A run in which the dev server reloaded a page is repeated, because its images can show
      // the page before the steps of the capture function.
      const shouldRepeat = () => attempt < MAX_ATTEMPTS && pages.some(wasReloadedByDevServer);
      try {
        await capture({
          openPage: async pagePath => {
            pages.push(await openPage(browser, new URL(pagePath, uiUrl).href, theme));
            return pages.at(-1)!;
          },
          takeScreenshot: async (page, name, captureArea) => {
            const file = path.join(outputDir, `${name}.${label}.${theme}.png`);
            await takeScreenshot(page, file, captureArea);
            console.log(file);
          },
          traceID,
        });
        isDone = !shouldRepeat();
      } catch (error) {
        if (shouldRepeat()) continue;
        const failureFile = path.join(outputDir, `failure.${label}.${theme}.png`);
        await pages
          .at(-1)
          ?.screenshot({ path: failureFile })
          .catch(() => undefined);
        console.error(`The capture function failed. The page at that moment: ${failureFile}`);
        throw error;
      } finally {
        await Promise.all(pages.map(page => page.context().close()));
      }
    }
  }
} finally {
  await browser.close();
}
await writeScreenshotsMarkdown(outputDir);
