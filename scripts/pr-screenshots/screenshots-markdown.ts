// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const LABELS = ['before', 'after'];
const THEMES = ['light', 'dark'];
const IMAGE_FILE_NAME = /^(.+)\.(before|after)\.(light|dark)\.png$/;

/**
 * Returns the content of screenshots.md for the images among `fileNames` that takeScreenshot()
 * named: for each name a heading and a table with one row for each theme and one column for
 * each label that has an image under that name. An image is a Markdown image with the relative
 * path of its file, which `gh pr edit --attach` replaces with the URL of the upload.
 */
export function screenshotsMarkdown(fileNames: string[]): string {
  const imageNames = new Set(fileNames.flatMap(fileName => IMAGE_FILE_NAME.exec(fileName)?.[1] ?? []));
  return [...imageNames]
    .sort()
    .map(name => {
      const hasImage = (label: string, theme: string) => fileNames.includes(`${name}.${label}.${theme}.png`);
      const labels = LABELS.filter(label => THEMES.some(theme => hasImage(label, theme)));
      const rows = THEMES.filter(theme => labels.some(label => hasImage(label, theme))).map(theme => {
        const images = labels.map(label =>
          hasImage(label, theme) ? `![${name}, ${label}, ${theme}](./${name}.${label}.${theme}.png)` : ''
        );
        return `| ${[theme, ...images].join(' | ')} |`;
      });
      return [
        `### ${name}`,
        '',
        `| ${['Theme', ...labels.map(label => (label === 'before' ? 'Before' : 'After'))].join(' | ')} |`,
        `| ${['---', ...labels.map(() => '---')].join(' | ')} |`,
        ...rows,
        '',
      ].join('\n');
    })
    .join('\n');
}

/** Writes screenshots.md from the images that the runs so far left in `outputDir`. */
export async function writeScreenshotsMarkdown(outputDir: string): Promise<void> {
  await writeFile(path.join(outputDir, 'screenshots.md'), screenshotsMarkdown(await readdir(outputDir)));
}
