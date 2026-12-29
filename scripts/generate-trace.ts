// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

// This script generates one trace with invented service names and writes it to a file, sends
// it to a running Jaeger, or both.
//
//   pnpm run generate:trace --preset 80k-spans --out /tmp/80k-spans.json
//   pnpm run generate:trace --service-count 5 --call-depth 3 --failed-call-count 1 --send --start-now
//
//   --preset NAME        one of PRESETS; a parameter flag replaces one parameter of the preset
//   --<parameter> N      every field of ICallTreeParams in kebab case: --service-count,
//                        --callees-per-service-call, --max-span-count, --seed and so on. The current
//                        flags come from CALL_TREE_PARAM_NAMES, and the deprecated aliases come from
//                        the table DEPRECATED_FLAG_ALIASES in this file.
//   --trace-id HEX       default: a random trace ID with --send, so that a trace of an earlier
//                        run is not taken for this one, and else a trace ID made from the seed
//   --out FILE           writes OTLP TracesData JSON, which the Upload tab accepts
//   --send               POSTs the trace to an OTLP/HTTP receiver and fails unless Jaeger then
//                        returns the trace with every span. The last line of the output is the
//                        trace ID alone, for a shell script to read.
//   --traces-url URL     the receiver, default DEFAULT_OTLP_TRACES_URL
//   --query-url URL      the Jaeger that --send asks for the trace, default http://localhost:16686
//   --start-now          the trace starts at the current time and not at
//                        DEFAULT_TRACE_START_TIME, so that a search in Jaeger with the default
//                        lookback finds it

import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';

import type { TracesDataWire } from '../packages/jaeger-ui/src/api/v3/schemas';
import { specToWireOTLP } from '../packages/jaeger-ui/src/model/test/spec-to-wire-otlp.ts';
import {
  type ICallTreeParams,
  CALL_TREE_PARAM_NAMES,
  DEFAULT_SEED,
  generateCallTreeSpec,
} from '../packages/jaeger-ui/src/model/test/trace-generator/call-tree.ts';
import { DEFAULT_OTLP_TRACES_URL, postTracesData } from './utils/post-traces-data.ts';

const PRESETS: Record<string, ICallTreeParams> = {
  '5-services': { serviceCount: 5, callDepth: 3, failedCallCount: 1 },
  // The largest trace that the UI is tested with.
  '80k-spans': {
    serviceCount: 40,
    callDepth: 8,
    calleesPerServiceCall: 4,
    instancesPerService: 3,
    maxSpanCount: 80000,
  },
};

const flagOfParam = (name: keyof ICallTreeParams) =>
  name.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`);

// These aliases preserve existing CLI invocations. No removal date is set.
const DEPRECATED_FLAG_ALIASES: Record<string, keyof ICallTreeParams> = {
  'callees-per-visit': 'calleesPerServiceCall',
  'internal-spans-per-visit': 'internalSpansPerServiceCall',
};

interface ICommandOptions {
  params: ICallTreeParams;
  traceID: string;
  outputFile?: string;
  shouldSend: boolean;
  tracesUrl: string;
  queryUrl: string;
  shouldStartNow: boolean;
}

// The deprecated aliases come first, so that a flag of the current name wins over them.
const PARAM_FLAGS: [string, keyof ICallTreeParams][] = [
  ...Object.entries(DEPRECATED_FLAG_ALIASES),
  ...CALL_TREE_PARAM_NAMES.map((name): [string, keyof ICallTreeParams] => [flagOfParam(name), name]),
];

function parseCommandOptions(argv: string[]): ICommandOptions {
  const { values } = parseArgs({
    args: argv,
    options: {
      ...Object.fromEntries(PARAM_FLAGS.map(([flag]) => [flag, { type: 'string' as const }])),
      preset: { type: 'string' },
      'trace-id': { type: 'string' },
      out: { type: 'string' },
      send: { type: 'boolean', default: false },
      'traces-url': { type: 'string', default: DEFAULT_OTLP_TRACES_URL },
      'query-url': { type: 'string', default: 'http://localhost:16686' },
      'start-now': { type: 'boolean', default: false },
    },
  });

  const preset = values.preset === undefined ? {} : PRESETS[values.preset];
  if (preset === undefined) {
    throw new Error(`--preset is one of: ${Object.keys(PRESETS).join(', ')}`);
  }
  const params: Partial<ICallTreeParams> = { ...preset };
  for (const [flag, name] of PARAM_FLAGS) {
    const value = (values as Record<string, unknown>)[flag];
    if (typeof value !== 'string') continue;
    if (!/^\d+$/.test(value)) throw new Error(`--${flag} takes a whole number, not "${value}"`);
    params[name] = Number(value);
  }
  const { serviceCount, callDepth } = params;
  if (!serviceCount || callDepth === undefined) {
    throw new Error('pass --preset, or --service-count of at least 1 and --call-depth');
  }
  if (params.maxSpanCount !== undefined && params.maxSpanCount < 1) {
    throw new Error('--max-span-count is at least 1');
  }
  if (values.out === undefined && !values.send) {
    throw new Error('pass --out, --send or both');
  }

  return {
    params: { ...params, serviceCount, callDepth },
    traceID:
      values['trace-id'] ??
      (values.send
        ? randomBytes(16).toString('hex')
        : // The first digit keeps the ID of seed 0 from being all zeros, which is not a trace ID.
          `a${(params.seed ?? DEFAULT_SEED).toString(16).padStart(31, '0')}`),
    outputFile: values.out,
    shouldSend: values.send,
    tracesUrl: values['traces-url'],
    queryUrl: values['query-url'],
    shouldStartNow: values['start-now'],
  };
}

const countSpans = (tracesData: TracesDataWire) =>
  (tracesData.resourceSpans ?? [])
    .flatMap(resourceSpans => resourceSpans.scopeSpans ?? [])
    .reduce((count, scopeSpans) => count + (scopeSpans.spans ?? []).length, 0);

// Jaeger stores a trace some time after its receiver accepts the trace, so the trace is
// downloaded again until it has every span that was sent, for at most 10 seconds.
async function checkJaegerHasTrace(traceID: string, sentSpanCount: number, queryUrl: string) {
  const deadline = Date.now() + 10_000;
  let storedSpanCount = 0;
  while (Date.now() < deadline) {
    const response = await fetch(`${queryUrl}/api/v3/traces/${traceID}`).catch(() => undefined);
    if (response?.ok) {
      // Jaeger returns a large trace as several JSON objects, one on each line.
      const lines = (await response.text()).split('\n').filter(line => line !== '');
      storedSpanCount = lines.reduce((count, line) => count + countSpans(JSON.parse(line).result), 0);
      if (storedSpanCount === sentSpanCount) {
        console.log(`Jaeger has ${storedSpanCount} spans of ${queryUrl}/trace/${traceID}`);
        console.log(traceID);
        return;
      }
    }
    await delay(500);
  }
  throw new Error(
    `Jaeger at ${queryUrl} has ${storedSpanCount} of the ${sentSpanCount} spans sent in trace ${traceID}`
  );
}

async function main() {
  const options = parseCommandOptions(process.argv.slice(2));
  const traceStartTime = options.shouldStartNow ? Date.now() * 1000 : undefined;
  const tracesData = specToWireOTLP(generateCallTreeSpec(options.traceID, options.params, traceStartTime));
  if (options.outputFile !== undefined) {
    await writeFile(options.outputFile, `${JSON.stringify(tracesData, null, 2)}\n`);
  }
  if (options.shouldSend) {
    await postTracesData(tracesData, options.tracesUrl);
    await checkJaegerHasTrace(options.traceID, countSpans(tracesData), options.queryUrl);
  }
}

await main();
