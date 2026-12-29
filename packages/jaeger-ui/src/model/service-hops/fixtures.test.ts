// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { wireOTLPToTrace } from '../test/materializer-otlp';
import { derivationByName } from './derivations';
import { mergeServiceNodes } from './merged-nodes';
import { splitIntoServiceNodes } from './service-nodes';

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
function serviceNodesInFixtureForm(serviceNodes: ReturnType<typeof splitIntoServiceNodes>): unknown[] {
  return serviceNodes.map(serviceNode => ({
    entry: serviceNode.entrySpan?.spanID,
    spans: serviceNode.spans.length > 0 ? serviceNode.spans.map(span => span.spanID) : undefined,
    parent:
      serviceNode.parentIndex === undefined
        ? undefined
        : serviceNodes[serviceNode.parentIndex].entrySpan?.spanID,
    caller: serviceNode.callerSpan?.spanID,
    synthetic: serviceNode.isSynthetic || undefined,
    service: serviceNode.service,
    instance: serviceNode.instance || undefined,
    endpoint: serviceNode.endpoint,
  }));
}

function mergedNodesInFixtureForm(mergedNodes: ReturnType<typeof mergeServiceNodes>): unknown[] {
  return mergedNodes.map(mergedNode => ({
    key: mergedNode.key,
    parent: mergedNode.incomingLinks[0]?.callerIndex,
    count: mergedNode.serviceNodeIndexes.length,
    synthetic: mergedNode.isSynthetic || undefined,
    durationNanos: Number(mergedNode.duration) || undefined,
    selfTimeNanos: Number(mergedNode.selfTime) || undefined,
    errors: mergedNode.errors || undefined,
  }));
}

describe('service-hop fixtures', () => {
  it.each(fixtureNames)('%s', name => {
    const trace = wireOTLPToTrace(readFixtureFile(name, 'otlp'));
    const expected = readFixtureFile(name, 'expected');

    const serviceNodes = splitIntoServiceNodes(trace);
    expect(serviceNodesInFixtureForm(serviceNodes)).toEqual(expected.nodes);

    // The UI has no implementation of the paths derivation. combined-nodes.test.ts checks the links.
    for (const [graphName, expectedGraph] of Object.entries(expected.graphs ?? {})) {
      const mergedNodes = mergeServiceNodes(serviceNodes, derivationByName(graphName));
      expect(mergedNodesInFixtureForm(mergedNodes)).toEqual(expectedGraph);
    }
  });
});
