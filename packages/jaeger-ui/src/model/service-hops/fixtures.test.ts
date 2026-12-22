// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { wireOTLPToTrace } from '../test/materializer-otlp';
import { derivationByName } from './derivations';
import { mergeVisits } from './merged-nodes';
import { splitIntoVisits } from './visits';

// The fixtures are copies of the generated files of the jaeger repository
// (internal/servicehops/fixtures), refreshed by `pnpm run sync:service-hops`.
const FIXTURES_DIR = path.join(import.meta.dirname, 'synced/fixtures');

const fixtureNames = readdirSync(FIXTURES_DIR)
  .filter(file => file.endsWith('.otlp.json'))
  .map(file => file.replace('.otlp.json', ''));

function readFixtureFile(name: string, suffix: 'otlp' | 'expected') {
  return JSON.parse(readFileSync(path.join(FIXTURES_DIR, `${name}.${suffix}.json`), 'utf8'));
}

// The two functions below write the output in the form of the expected file: span IDs for
// spans, and nanoseconds for times. The expected file leaves out a field that is empty,
// false or zero, and toEqual takes an undefined field for an absent one.
function visitsInFixtureForm(visits: ReturnType<typeof splitIntoVisits>): unknown[] {
  return visits.map(visit => ({
    entry: visit.entrySpan?.spanID,
    spans: visit.spans.length > 0 ? visit.spans.map(span => span.spanID) : undefined,
    parent: visit.parentIndex === undefined ? undefined : visits[visit.parentIndex].entrySpan?.spanID,
    caller: visit.callerSpan?.spanID,
    synthetic: visit.isSynthetic || undefined,
    service: visit.service,
    instance: visit.instance || undefined,
    endpoint: visit.endpoint,
  }));
}

function mergedNodesInFixtureForm(mergedNodes: ReturnType<typeof mergeVisits>): unknown[] {
  return mergedNodes.map(mergedNode => ({
    key: mergedNode.key,
    parent: mergedNode.parentIndex,
    count: mergedNode.count,
    synthetic: mergedNode.isSynthetic || undefined,
    durationNanos: mergedNode.duration || undefined,
    selfTimeNanos: mergedNode.selfTime || undefined,
    errors: mergedNode.errors || undefined,
  }));
}

describe('service-hop fixtures', () => {
  it.each(fixtureNames)('%s', name => {
    const trace = wireOTLPToTrace(readFixtureFile(name, 'otlp'));
    const expected = readFixtureFile(name, 'expected');

    const visits = splitIntoVisits(trace);
    expect(visitsInFixtureForm(visits)).toEqual(expected.nodes);

    // The paths of a fixture are not checked, because the UI has no code that computes paths. The
    // links of a fixture are checked in hop-graph.test.ts.
    for (const [graphName, expectedGraph] of Object.entries(expected.graphs ?? {})) {
      const mergedNodes = mergeVisits(visits, derivationByName(graphName));
      expect(mergedNodesInFixtureForm(mergedNodes)).toEqual(expectedGraph);
    }
  });
});
