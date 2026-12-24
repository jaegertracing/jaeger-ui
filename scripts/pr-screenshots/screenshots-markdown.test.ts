// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { screenshotsMarkdown, writeScreenshotsMarkdown } from './screenshots-markdown.ts';
import { parseShotList } from './shot-list.ts';

const SHOTS = parseShotList([
  { name: 'display-popover', title: 'The Display popover', url: '/search', themes: ['light', 'dark'] },
  { name: 'spacing-help', title: 'The tooltip of the Spacing option', url: '/search', sides: ['after'] },
]);

describe('screenshotsMarkdown', () => {
  it('writes one table for each shot, with a column for each side and a row for each theme', () => {
    expect(screenshotsMarkdown(SHOTS).split('\n')).toEqual([
      '### The Display popover',
      '',
      '| Theme | Before | After |',
      '| --- | --- | --- |',
      '| light | ![The Display popover, before, light](./display-popover.before.light.png) | ![The Display popover, after, light](./display-popover.after.light.png) |',
      '| dark | ![The Display popover, before, dark](./display-popover.before.dark.png) | ![The Display popover, after, dark](./display-popover.after.dark.png) |',
      '',
      '### The tooltip of the Spacing option',
      '',
      '| Theme | After |',
      '| --- | --- |',
      '| light | ![The tooltip of the Spacing option, after, light](./spacing-help.after.light.png) |',
      '',
    ]);
  });

  it('escapes the characters of a title that would end the alt text or the cell of the table', () => {
    const shots = parseShotList([
      { name: 'legend', title: 'Legend [a|b] of C:\\', url: '/search', sides: ['after'] },
    ]);
    expect(screenshotsMarkdown(shots).split('\n')[4]).toBe(
      '| light | ![Legend \\[a\\|b\\] of C:\\\\, after, light](./legend.after.light.png) |'
    );
  });
});

describe('writeScreenshotsMarkdown', () => {
  it('writes the tables to screenshots.md', async () => {
    const outputDir = await mkdtemp(path.join(tmpdir(), 'screenshots-markdown-test-'));
    try {
      await writeScreenshotsMarkdown(outputDir, SHOTS);
      expect(await readFile(path.join(outputDir, 'screenshots.md'), 'utf8')).toBe(screenshotsMarkdown(SHOTS));
    } finally {
      await rm(outputDir, { recursive: true });
    }
  });
});
