// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

// This script takes the "before" and "after" screenshots that a pull request with a visual change
// shows in its description.
//
// The shot list is a JSON file in the format that scripts/pr-screenshots/shot-list.ts defines.
// "After" is the working tree that the script runs in, and "before" is the commit at which that
// tree left --base, in a temporary worktree. Each is served by its own Vite dev server, and
// installed Chrome opens the pages without a window. stand-in-api.ts answers every request of a
// page from the fixtures under scripts/pr-screenshots/responses/. The dev server itself still
// asks localhost:16686 for the backend capabilities, so a Jaeger that runs there changes both
// sides in the same way.
//
// The script writes one PNG file for each image, screenshots.md and record.json to the output
// directory, and it uploads nothing.

import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { launchChrome, takeImage } from './pr-screenshots/browser.ts';
import {
  type ICheckout,
  addBaseCheckout,
  removeBaseCheckout,
  workingTreeCheckout,
} from './pr-screenshots/checkout.ts';
import { startDevServer } from './pr-screenshots/dev-server.ts';
import { listTraceFixtures } from './pr-screenshots/fixtures.ts';
import { type IImageRecord, writeImageRecords } from './pr-screenshots/record.ts';
import { writeScreenshotsMarkdown } from './pr-screenshots/screenshots-markdown.ts';
import { type IShot, type TSide, readShotList } from './pr-screenshots/shot-list.ts';

const REPOSITORY_DIR = path.resolve(import.meta.dirname, '..');
const DEFAULT_BASE_REF = 'origin/main';
const USAGE = `usage: pnpm run pr-screenshots <shot list> <output directory> [--base <git ref, default ${DEFAULT_BASE_REF}>]
       pnpm run pr-screenshots --list-traces`;

interface IArguments {
  shotListFile: string;
  outputDir: string;
  baseRef: string;
  shouldListTraces: boolean;
}

function parseArguments(argv: string[]): IArguments {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        base: { type: 'string', default: DEFAULT_BASE_REF },
        'list-traces': { type: 'boolean', default: false },
      },
    });
    if (positionals.length !== (values['list-traces'] ? 0 : 2)) {
      throw new Error('the arguments are a shot list and an output directory');
    }
    const [shotListFile, outputDir] = positionals;
    return { shotListFile, outputDir, baseRef: values.base, shouldListTraces: values['list-traces'] };
  } catch (error) {
    throw new Error(`${(error as Error).message}\n${USAGE}`, { cause: error });
  }
}

/** Takes every image that the shot list asks for on one side, from one dev server. */
async function takeImagesOfSide(
  side: TSide,
  checkout: ICheckout,
  shots: IShot[],
  outputDir: string
): Promise<IImageRecord[]> {
  const records: IImageRecord[] = [];
  const server = await startDevServer(checkout);
  const browser = await launchChrome();
  for (const shot of shots) {
    if (!shot.sides.includes(side)) continue;
    for (const theme of shot.themes) {
      const record = await takeImage(browser, checkout, server, shot, side, theme, outputDir);
      console.log(`${record.fileName}  ${record.commit}  ${record.url}`);
      record.pageErrors.forEach(error => console.warn(`  error on the page: ${error}`));
      records.push(record);
    }
  }
  await browser.close();
  await server.stop();
  return records;
}

async function main() {
  const { shotListFile, outputDir, baseRef, shouldListTraces } = parseArguments(process.argv.slice(2));
  if (shouldListTraces) {
    console.table(await listTraceFixtures());
    return;
  }
  const shots = await readShotList(shotListFile);
  await mkdir(outputDir, { recursive: true });
  const head = workingTreeCheckout(REPOSITORY_DIR);

  let beforeRecords: IImageRecord[] = [];
  if (shots.some(shot => shot.sides.includes('before'))) {
    const base = addBaseCheckout(REPOSITORY_DIR, baseRef);
    beforeRecords = await takeImagesOfSide('before', base, shots, outputDir);
    removeBaseCheckout(REPOSITORY_DIR, base);
  }
  let afterRecords: IImageRecord[] = [];
  if (shots.some(shot => shot.sides.includes('after'))) {
    afterRecords = await takeImagesOfSide('after', head, shots, outputDir);
  }

  await writeImageRecords(outputDir, [...beforeRecords, ...afterRecords]);
  await writeScreenshotsMarkdown(outputDir, shots);
}

// An exit runs the listeners with which the dev server and the base checkout release what they
// hold, so an interrupted or failed run leaves neither behind.
process.on('SIGINT', () => process.exit(130));
process.on('SIGTERM', () => process.exit(143));
try {
  await main();
} catch (error) {
  console.error(`pr-screenshots: ${(error as Error).message}`);
  process.exit(1);
}
