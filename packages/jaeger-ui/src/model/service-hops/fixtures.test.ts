// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { wireOTLPToTrace } from '../test/materializer-otlp';
import { derivationByName } from './derivations';
import { mergeServiceCalls } from './merged-nodes';
import { splitIntoServiceCalls } from './service-calls';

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
function serviceCallsInFixtureForm(serviceCalls: ReturnType<typeof splitIntoServiceCalls>): unknown[] {
  return serviceCalls.map(serviceCall => ({
    entry: serviceCall.entrySpan?.spanID,
    spans: serviceCall.spans.length > 0 ? serviceCall.spans.map(span => span.spanID) : undefined,
    parent:
      serviceCall.parentIndex === undefined
        ? undefined
        : serviceCalls[serviceCall.parentIndex].entrySpan?.spanID,
    caller: serviceCall.callerSpan?.spanID,
    synthetic: serviceCall.isSynthetic || undefined,
    service: serviceCall.service,
    instance: serviceCall.instance || undefined,
    endpoint: serviceCall.endpoint,
  }));
}

function mergedNodesInFixtureForm(mergedNodes: ReturnType<typeof mergeServiceCalls>): unknown[] {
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

    const serviceCalls = splitIntoServiceCalls(trace);
    expect(serviceCallsInFixtureForm(serviceCalls)).toEqual(expected.nodes);

    // The paths and links derivations have no consumer in the UI, and no implementation.
    for (const [graphName, expectedGraph] of Object.entries(expected.graphs ?? {})) {
      const mergedNodes = mergeServiceCalls(serviceCalls, derivationByName(graphName));
      expect(mergedNodesInFixtureForm(mergedNodes)).toEqual(expectedGraph);
    }
  });
});
