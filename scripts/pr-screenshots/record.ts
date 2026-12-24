// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { ThemeMode } from '../../packages/jaeger-ui/src/components/App/ThemeStorage.ts';
import type { TSide } from './shot-list.ts';

/** What the test plan of the pull request states about one image. */
export interface IImageRecord {
  fileName: string;
  shotName: string;
  side: TSide;
  theme: ThemeMode;
  /** The commit that served the page. */
  commit: string;
  /** The path and the query of the page at the capture, which a step may have changed. */
  url: string;
  chromeVersion: string;
  /** Equal for two images that are the same pixel for pixel. */
  sha256: string;
  /** The uncaught errors of the page. */
  pageErrors: string[];
}

export async function writeImageRecords(outputDir: string, records: IImageRecord[]): Promise<void> {
  await writeFile(path.join(outputDir, 'record.json'), `${JSON.stringify(records, null, 2)}\n`);
}
