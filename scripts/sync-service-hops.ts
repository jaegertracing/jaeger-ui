// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

// This script refreshes the copies of derivations.json and of the generated fixture files
// (*.otlp.json, *.expected.json) from internal/servicehops of the jaeger repository
// (RFC 0023 of that repository, section 5.4).
//
//   pnpm run sync:service-hops [<git ref of jaegertracing/jaeger, default main>]
//
// It downloads the files of that ref from GitHub, replaces the copies, removes a copy whose
// source is gone, and writes the commit that it copied from to source.json. The script writes
// all of them to the `synced` directory of the service-hops module. The directory holds no
// hand-written file, because the formatter skips it. The copies are byte for byte the files of
// that commit, so fmt.ignorePatterns in vite.config.ts lists the directory.

import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const SYNCED_DIR = path.resolve(import.meta.dirname, '../packages/jaeger-ui/src/model/service-hops/synced');
const FIXTURES_DIR = path.join(SYNCED_DIR, 'fixtures');
const REPOSITORY = 'jaegertracing/jaeger';
const SOURCE_DIR = 'internal/servicehops';
const FIXTURE_SUFFIXES = ['.otlp.json', '.expected.json'];

function isFixtureFile(fileName: string): boolean {
  return FIXTURE_SUFFIXES.some(suffix => fileName.endsWith(suffix));
}

async function downloadBytes(url: string, accept = '*/*'): Promise<Uint8Array> {
  const response = await fetch(url, { headers: { Accept: accept } });
  if (!response.ok) {
    throw new Error(`GET ${url} returned ${response.status} ${response.statusText}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

async function downloadText(url: string, accept?: string): Promise<string> {
  return new TextDecoder().decode(await downloadBytes(url, accept));
}

async function syncServiceHopsFromRef(ref: string): Promise<void> {
  const api = `https://api.github.com/repos/${REPOSITORY}`;
  const commit = (await downloadText(`${api}/commits/${ref}`, 'application/vnd.github.sha')).trim();
  // A source file is written as its bytes, because decoding it as text drops a byte-order mark
  // and replaces invalid UTF-8.
  const downloadSourceFile = (file: string) =>
    downloadBytes(`https://raw.githubusercontent.com/${REPOSITORY}/${commit}/${SOURCE_DIR}/${file}`);

  const sourceFixturesDir = await downloadText(`${api}/contents/${SOURCE_DIR}/fixtures?ref=${commit}`);
  const fixtureFiles = (JSON.parse(sourceFixturesDir) as { name: string }[])
    .map(entry => entry.name)
    .filter(isFixtureFile);
  if (fixtureFiles.length === 0) {
    throw new Error(`${SOURCE_DIR}/fixtures of ${REPOSITORY} has no fixture files at ${commit}`);
  }
  // Every file is downloaded before a copy changes, so that a failed download leaves the
  // copies as they were.
  const derivations = await downloadSourceFile('derivations.json');
  const fixtures = await Promise.all(fixtureFiles.map(file => downloadSourceFile(`fixtures/${file}`)));

  await mkdir(FIXTURES_DIR, { recursive: true });
  for (const copy of (await readdir(FIXTURES_DIR)).filter(isFixtureFile)) {
    await rm(path.join(FIXTURES_DIR, copy));
  }
  await Promise.all(fixtureFiles.map((file, i) => writeFile(path.join(FIXTURES_DIR, file), fixtures[i])));
  await writeFile(path.join(SYNCED_DIR, 'derivations.json'), derivations);
  const source = { repository: REPOSITORY, commit };
  await writeFile(path.join(SYNCED_DIR, 'source.json'), `${JSON.stringify(source, null, 2)}\n`);
  console.log(
    `Copied derivations.json and ${fixtureFiles.length} fixture files from ${REPOSITORY}@${commit}`
  );
}

await syncServiceHopsFromRef(process.argv[2] ?? 'main');
