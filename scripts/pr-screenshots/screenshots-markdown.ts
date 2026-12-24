// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import { type IShot, type TSide, SIDES, imageFileName } from './shot-list.ts';

const COLUMN_TITLES: Record<TSide, string> = { before: 'Before', after: 'After' };

/**
 * Returns the content of screenshots.md: for each shot its title and a table of "Before" and
 * "After" with one row for each theme. An image is a Markdown image with the relative path of
 * its file, which `gh pr edit --attach` replaces with the URL of the upload.
 */
export function screenshotsMarkdown(shots: IShot[]): string {
  return shots
    .map(shot => {
      const sides = SIDES.filter(side => shot.sides.includes(side));
      // A `|` would end the cell of the table, and a `]` would end the alt text.
      const altTitle = shot.title.replace(/[\\|[\]]/g, '\\$&');
      const rows = shot.themes.map(theme => {
        const images = sides.map(
          side => `![${altTitle}, ${side}, ${theme}](./${imageFileName(shot, side, theme)})`
        );
        return `| ${theme} | ${images.join(' | ')} |`;
      });
      return [
        `### ${shot.title}`,
        '',
        `| Theme | ${sides.map(side => COLUMN_TITLES[side]).join(' | ')} |`,
        `| --- | ${sides.map(() => '---').join(' | ')} |`,
        ...rows,
        '',
      ].join('\n');
    })
    .join('\n');
}

export async function writeScreenshotsMarkdown(outputDir: string, shots: IShot[]): Promise<void> {
  await writeFile(path.join(outputDir, 'screenshots.md'), screenshotsMarkdown(shots));
}
