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
//                        --callees-per-visit, --max-span-count, --seed and so on. The flags are
//                        made from CALL_TREE_PARAM_NAMES, so the script keeps no list of them.
//   --trace-id HEX       default: a trace ID made from the seed
//   --out FILE           writes OTLP TracesData JSON, which the Upload tab accepts
//   --send               POSTs the trace to an OTLP/HTTP receiver
//   --traces-url URL     the receiver, default DEFAULT_OTLP_TRACES_URL
//   --start-now          the trace starts at the current time and not at
//                        DEFAULT_TRACE_START_TIME, so that a search in Jaeger with the default
//                        lookback finds it

import { writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';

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
    calleesPerVisit: 4,
    instancesPerService: 3,
    maxSpanCount: 80000,
  },
};

const flagOfParam = (name: keyof ICallTreeParams) =>
  name.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`);

interface ICommandOptions {
  params: ICallTreeParams;
  traceID: string;
  outputFile?: string;
  shouldSend: boolean;
  tracesUrl: string;
  shouldStartNow: boolean;
}

function parseCommandOptions(argv: string[]): ICommandOptions {
  const { values } = parseArgs({
    args: argv,
    options: {
      ...Object.fromEntries(
        CALL_TREE_PARAM_NAMES.map(name => [flagOfParam(name), { type: 'string' as const }])
      ),
      preset: { type: 'string' },
      'trace-id': { type: 'string' },
      out: { type: 'string' },
      send: { type: 'boolean', default: false },
      'traces-url': { type: 'string', default: DEFAULT_OTLP_TRACES_URL },
      'start-now': { type: 'boolean', default: false },
    },
  });

  const preset = values.preset === undefined ? {} : PRESETS[values.preset];
  if (preset === undefined) {
    throw new Error(`--preset is one of: ${Object.keys(PRESETS).join(', ')}`);
  }
  const params: Partial<ICallTreeParams> = { ...preset };
  for (const name of CALL_TREE_PARAM_NAMES) {
    const flag = flagOfParam(name);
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
    // The first digit keeps the ID of seed 0 from being all zeros, which is not a trace ID.
    traceID: values['trace-id'] ?? `a${(params.seed ?? DEFAULT_SEED).toString(16).padStart(31, '0')}`,
    outputFile: values.out,
    shouldSend: values.send,
    tracesUrl: values['traces-url'],
    shouldStartNow: values['start-now'],
  };
}

async function main() {
  const options = parseCommandOptions(process.argv.slice(2));
  const traceStartTime = options.shouldStartNow ? Date.now() * 1000 : undefined;
  const tracesData = specToWireOTLP(generateCallTreeSpec(options.traceID, options.params, traceStartTime));
  if (options.outputFile !== undefined) {
    await writeFile(options.outputFile, `${JSON.stringify(tracesData, null, 2)}\n`);
  }
  if (options.shouldSend) await postTracesData(tracesData, options.tracesUrl);
}

await main();
