// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { type IImageRecord, writeImageRecords } from './record.ts';

describe('writeImageRecords', () => {
  const record: IImageRecord = {
    fileName: 'spacing-help.after.light.png',
    shotName: 'spacing-help',
    side: 'after',
    theme: 'light',
    commit: '0123456789abcdef0123456789abcdef01234567',
    url: '/search',
    chromeVersion: '1.2.3.4',
    sha256: 'ab'.repeat(32),
    pageErrors: [],
  };

  it('writes the records to record.json', async () => {
    const outputDir = await mkdtemp(path.join(tmpdir(), 'record-test-'));
    try {
      await writeImageRecords(outputDir, [record]);
      expect(JSON.parse(await readFile(path.join(outputDir, 'record.json'), 'utf8'))).toEqual([record]);
    } finally {
      await rm(outputDir, { recursive: true });
    }
  });
});
