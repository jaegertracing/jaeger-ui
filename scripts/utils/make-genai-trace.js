// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { writeFileSync } from 'fs';

/**
 * Generates a sample GenAI trace for the timeline tests and for manual UI checks.
 *
 * The topology is modelled on a real agent deployment: a request enters through an API
 * edge and a GraphQL gateway, the gateway resolves a field by calling an agent, and the
 * agent's tool calls reach downstream services through an MCP server. Neither the edge
 * nor the gateway emits GenAI spans, so the GenAI portion of the trace sits underneath
 * two plain tiers. Real traces look like this because a GenAI SDK usually starts its own
 * trace part-way down an existing request.
 *
 * The shape deliberately covers four cases that a service-level GenAI filter has to get
 * right:
 *
 *   1. A plain fan-out below the MCP server (auth, metrics, traces, k8s). Pruning these
 *      services is the win: a large subtree collapses into one placeholder row.
 *   2. A nested agent below a plain MCP server. The MCP server owns no GenAI span of its
 *      own, so a filter that only asks "does this service own a GenAI span" prunes it and
 *      hides the nested agent underneath.
 *   3. The LLM SDK's own HTTP client spans. These share the agent's service name, so no
 *      service-level filter can hide them.
 *   4. An error inside a pruned subtree, which the placeholder row must still report
 *      through prunedErrorCount.
 *
 * Attributes are limited to the ones the UI reads, so every span renders the way its
 * kind implies: gen_ai.* for the span pills and the GenAI detail tab sections in
 * utils/genai/sections.ts, http.* for the request spans, and db.* for the datastore spans. The
 * kind is the OTLP kind field and an error is the span status, so neither is an
 * attribute.
 *
 * The output is OTLP `TracesData` JSON, which the Upload tab accepts as it is.
 *
 * Instructions to run this script:
 *
 *    node scripts/utils/make-genai-trace.js [--turns N] [--out FILE]
 *
 *    --turns N     agent turns to emit; each turn adds an LLM call, two tool calls and a
 *                  retrieval, with their downstream fan-out. Default 3.
 *    --out FILE    where to write. Default is the committed test fixture.
 */

const DEFAULT_OUT = 'packages/jaeger-ui/src/components/TracePage/TraceTimelineViewer/genaiTestTrace.json';

const TRACE_ID = '4a1b2c3d4e5f60718293a4b5c6d7e8f9';

const SERVICES = {
  p1: 'api-edge',
  p2: 'graphql-gateway',
  p3: 'coding-agent',
  p4: 'mcp-gateway',
  p5: 'auth-service',
  p6: 'metrics-backend',
  p7: 'trace-store',
  p8: 'k8s-api',
  p9: 'vector-store',
  p10: 'summarizer-agent',
};

const SPAN_KINDS = { unspecified: 0, internal: 1, server: 2, client: 3, producer: 4, consumer: 5 };

// The OTLP JSON encoding names the value type in the key.
const anyValue = value => {
  if (Number.isInteger(value)) return { intValue: String(value) };
  if (typeof value === 'number') return { doubleValue: value };
  if (typeof value === 'boolean') return { boolValue: value };
  return { stringValue: value };
};

const httpServer = (method, route, status) => ({
  'http.request.method': method,
  'http.route': route,
  'http.response.status_code': status,
});

const httpClient = (method, url, status) => ({
  'http.request.method': method,
  'url.full': url,
  'http.response.status_code': status,
});

const dbQuery = (system, namespace, query) => ({
  'db.system.name': system,
  'db.namespace': namespace,
  'db.query.text': query,
});

// Feeds the GenAI detail tab: provider/model, token usage and the conversation
// sections in utils/genai/sections.ts. Messages follow the current spec shape, an array of
// { role, parts: [{ type, content }] }.
const llmAttrs = (model, prompt, reply, inputTokens, outputTokens) => ({
  'gen_ai.provider.name': 'example-ai',
  'gen_ai.response.model': model,
  'gen_ai.usage.input_tokens': inputTokens,
  'gen_ai.usage.output_tokens': outputTokens,
  'gen_ai.usage.cache_read.input_tokens': Math.floor(inputTokens / 2),
  'gen_ai.system_instructions': JSON.stringify([
    { type: 'text', content: 'You are a triage assistant. Use the available tools before answering.' },
  ]),
  'gen_ai.input.messages': JSON.stringify([{ role: 'user', parts: [{ type: 'text', content: prompt }] }]),
  'gen_ai.output.messages': JSON.stringify([
    { role: 'assistant', parts: [{ type: 'text', content: reply }] },
  ]),
});

// These two URLs resolve, so a manual check of the media views shows a real picture and
// plays a real sound. The tab requests them only when the reader asks it to.
const MEDIA_IMAGE_URL = 'https://www.jaegertracing.io/img/jaeger-icon-reverse-color.svg';
const MEDIA_AUDIO_URL = 'https://github.com/rafaelreis-hotmart/Audio-Sample-files/raw/master/sample.mp3';

// Base64 of a 320x160 SVG, the form a blob part carries. Cases built from it render with
// the network switched off.
const MEDIA_BLOB_BASE64 =
  'PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzMjAiIGhlaWdodD0iMTYwIj48cmVjdCB3aWR0aD0iMzIwIiBoZWlnaHQ9IjE2MCIgZmlsbD0iIzI2NDY1MyIvPjxjaXJjbGUgY3g9IjgwIiBjeT0iODAiIHI9IjQ1IiBmaWxsPSIjZTljNDZhIi8+PHRleHQgeD0iMTUwIiB5PSI4OCIgZmlsbD0id2hpdGUiIGZvbnQtZmFtaWx5PSJzYW5zLXNlcmlmIiBmb250LXNpemU9IjIwIj5lbWJlZGRlZCBibG9iPC90ZXh0Pjwvc3ZnPg==';

// Carries one message per media shape the GenAI tab has to handle, so the conversation is
// a manual check of every state: offered and loaded on request, rendered on sight, failed
// to load, and the parts that name nothing renderable and so keep the placeholder.
const mediaAttrs = () => ({
  'gen_ai.provider.name': 'example-ai',
  'gen_ai.response.model': 'model-multimodal',
  'gen_ai.usage.input_tokens': 210,
  'gen_ai.usage.output_tokens': 480,
  // What each modality cost, and what a cache write cost, the way the reference
  // implementations for OpenAI and Anthropic report them.
  'gen_ai.usage.cache_read.input_tokens': 64,
  'gen_ai.usage.cache_write.input_tokens': 32,
  'gen_ai.usage.text.input_tokens': 120,
  'gen_ai.usage.image.input_tokens': 74,
  'gen_ai.usage.audio.input_tokens': 16,
  'gen_ai.usage.audio.output_tokens': 40,
  'gen_ai.input.messages': JSON.stringify([
    {
      role: 'user',
      parts: [{ type: 'text', content: 'Chart the checkout latency and read the summary out loud.' }],
    },
  ]),
  'gen_ai.output.messages': JSON.stringify([
    // A text part whose whole content is a link, which is how a plain media URL reaches the
    // tab under the current spec.
    { role: 'assistant', parts: [{ type: 'text', content: MEDIA_IMAGE_URL }] },
    { role: 'assistant', parts: [{ type: 'text', content: MEDIA_AUDIO_URL }] },
    // An embedded payload as a plain value: no request, so it renders on sight.
    {
      role: 'assistant',
      parts: [{ type: 'text', content: `data:image/svg+xml;base64,${MEDIA_BLOB_BASE64}` }],
    },
    // A link that resolves to nothing, so the load-failure path is reachable.
    { role: 'assistant', parts: [{ type: 'text', content: 'https://example.invalid/missing-chart.png' }] },
    // The rest are the spec's multimodal part types. These first two name something a
    // browser can render; the three after them do not.
    {
      role: 'assistant',
      parts: [{ type: 'uri', modality: 'image', mime_type: 'image/svg+xml', uri: MEDIA_IMAGE_URL }],
    },
    {
      role: 'assistant',
      parts: [{ type: 'blob', modality: 'image', mime_type: 'image/svg+xml', content: MEDIA_BLOB_BASE64 }],
    },
    // A URL with no file extension, where the part's own modality is the only thing that
    // says it is an image. The query string makes it look like a rendering endpoint,
    // which is how a provider hands one back.
    {
      role: 'assistant',
      parts: [{ type: 'uri', modality: 'image', uri: `${MEDIA_IMAGE_URL}?render=1` }],
    },
    // The spec allows a uri part to use a provider scheme, which no browser can fetch.
    {
      role: 'assistant',
      parts: [{ type: 'uri', modality: 'image', uri: 'gs://example-ai-outputs/chart-a1b2.png' }],
    },
    // mime_type is optional, and a modality of "audio" does not name a type, so there is
    // nothing to build a data: URI from.
    { role: 'assistant', parts: [{ type: 'blob', modality: 'audio', content: MEDIA_BLOB_BASE64 }] },
    // A file part carries an opaque provider id rather than a location.
    {
      role: 'assistant',
      parts: [{ type: 'file', modality: 'image', mime_type: 'image/png', file_id: 'provider_fileid_123' }],
    },
    // A compaction part with no summary, which is what a provider sends when it replaces
    // earlier turns with one of its own.
    { role: 'assistant', parts: [{ type: 'compaction' }], finish_reason: 'compaction' },
    // Attachments sharing a message with text, which is what the spec's own multimodal
    // example looks like. Each part is rendered in place, so neither the text nor the
    // attachment is lost to the other.
    {
      role: 'assistant',
      parts: [
        { type: 'text', content: 'Here is the chart you asked for:' },
        { type: 'uri', modality: 'image', mime_type: 'image/svg+xml', uri: MEDIA_IMAGE_URL },
      ],
    },
    {
      role: 'assistant',
      parts: [
        { type: 'text', content: 'And the same chart embedded rather than linked:' },
        { type: 'blob', modality: 'image', mime_type: 'image/svg+xml', content: MEDIA_BLOB_BASE64 },
        { type: 'text', content: 'Both show the same latency regression.' },
      ],
    },
  ]),
});

// Feeds the GenAI detail tab's tool-call section.
const toolCallAttrs = (name, callID, args, result) => ({
  'gen_ai.tool.name': name,
  'gen_ai.tool.call.id': callID,
  'gen_ai.tool.call.arguments': JSON.stringify(args),
  'gen_ai.tool.call.result': JSON.stringify(result),
});

function parseArgs(argv) {
  const args = { turns: 3, out: DEFAULT_OUT };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--turns') args.turns = Number(argv[++i]);
    else if (argv[i] === '--out') args.out = argv[++i];
  }
  if (!Number.isInteger(args.turns) || args.turns < 1) {
    throw new Error(`--turns must be a positive integer, got ${args.turns}`);
  }
  return args;
}

function createBuilder() {
  const spans = [];
  let seq = 0;

  function span({
    name,
    serviceKey,
    parent,
    kind = 'internal',
    genAIOp,
    model,
    error = false,
    duration,
    attrs,
  }) {
    const spanID = (++seq).toString(16).padStart(16, '0');
    const attributes = [];
    if (genAIOp) attributes.push({ key: 'gen_ai.operation.name', value: anyValue(genAIOp) });
    if (model) attributes.push({ key: 'gen_ai.request.model', value: anyValue(model) });
    for (const [key, value] of Object.entries(attrs ?? {})) {
      attributes.push({ key, value: anyValue(value) });
    }
    spans.push({
      spanID,
      parentSpanID: parent,
      name,
      kind: SPAN_KINDS[kind],
      // Scratch values for layOut, converted to nanoseconds when the trace is emitted.
      startTime: 0,
      duration,
      attributes,
      status: error ? { code: 2 } : {},
      serviceKey,
    });
    return spanID;
  }

  return { spans, span };
}

// Fixed start time keeps regenerated output byte-identical.
const TRACE_START = 1770000000000000;

// A span whose duration is not set by hand lasts this much longer than its children together.
const ENCLOSING_SPAN_OVERHEAD = 1.1;

/**
 * Assigns start times so that the timeline shows a waterfall: the children of a span run
 * one after another inside it, in creation order, and the time the parent does not spend
 * in its children is split evenly into the gaps before, between and after them. A span
 * without a duration is given one from its children, which is how the tiers above the
 * agent grow with the number of turns; a hand-set duration that its children do not fit
 * in fails the layout.
 */
function layOut(spans) {
  const children = new Map();
  for (const s of spans) {
    const parent = s.parentSpanID ?? null;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(s);
  }
  function size(span) {
    const kids = children.get(span.spanID) ?? [];
    const busy = kids.reduce((sum, kid) => sum + size(kid), 0);
    if (span.duration === undefined) span.duration = Math.round(busy * ENCLOSING_SPAN_OVERHEAD);
    if (busy > span.duration) {
      throw new Error(`the children of "${span.name}" take ${busy}us, longer than its ${span.duration}us`);
    }
    return span.duration;
  }
  function place(span) {
    const kids = children.get(span.spanID) ?? [];
    const busy = kids.reduce((sum, kid) => sum + kid.duration, 0);
    const gap = Math.floor((span.duration - busy) / (kids.length + 1));
    let cursor = span.startTime + gap;
    for (const kid of kids) {
      kid.startTime = cursor;
      place(kid);
      cursor += kid.duration + gap;
    }
  }
  const [root] = children.get(null);
  size(root);
  root.startTime = TRACE_START;
  place(root);
}

function buildTrace(turns) {
  const { spans, span } = createBuilder();

  // Two plain tiers above the agent. graphql-gateway owns no GenAI span and is not the
  // root service, so root-service protection does not apply to it. These tiers and the
  // agent last as long as the turns below them take, so they carry no duration here.
  const edge = span({
    name: 'POST /api/graphql',
    serviceKey: 'p1',
    kind: 'server',
    attrs: httpServer('POST', '/api/graphql', 200),
  });
  const gateway = span({
    name: 'Query.assistantReply',
    serviceKey: 'p2',
    parent: edge,
    kind: 'server',
  });
  // The resolver that calls the agent runs inside the execution span.
  const execution = span({ name: 'graphql.execution', serviceKey: 'p2', parent: gateway });

  const agent = span({
    name: 'invoke_agent triage-agent',
    serviceKey: 'p3',
    parent: execution,
    kind: 'server',
    genAIOp: 'invoke_agent',
    attrs: { 'gen_ai.agent.name': 'triage-agent', 'gen_ai.provider.name': 'example-ai' },
  });

  // An LLM call always carries the SDK's own HTTP client span, in the agent's service.
  function llmCall(parent, model) {
    const llm = span({
      name: `chat ${model}`,
      serviceKey: 'p3',
      parent,
      kind: 'client',
      genAIOp: 'chat',
      model,
      duration: 1800000,
      attrs: llmAttrs(
        model,
        'Why did the checkout latency regress this afternoon?',
        'Latency rose with a slow pod rollout. Checking the dashboards and traces now.',
        1840,
        260
      ),
    });
    span({
      name: 'POST /v1/messages',
      serviceKey: 'p3',
      parent: llm,
      kind: 'client',
      duration: 1750000,
      attrs: httpClient('POST', 'https://api.example-ai.test/v1/messages', 200),
    });
    return llm;
  }

  // A tool call reaches downstream services through the MCP server.
  function toolCall(parent, toolName, fanOut) {
    const tool = span({
      name: `execute_tool ${toolName}`,
      serviceKey: 'p3',
      parent,
      genAIOp: 'execute_tool',
      duration: 900000,
      attrs: toolCallAttrs(toolName, `call_${toolName}`, { window: '1h' }, { status: 'ok', rows: 12 }),
    });
    const mcp = span({
      name: 'POST /mcp/tools/call',
      serviceKey: 'p4',
      parent: tool,
      kind: 'server',
      duration: 850000,
      attrs: httpServer('POST', '/mcp/tools/call', 200),
    });
    span({
      name: 'GET /validate',
      serviceKey: 'p5',
      parent: mcp,
      kind: 'server',
      duration: 40000,
      attrs: httpServer('GET', '/validate', 200),
    });
    fanOut(mcp, span);
    return tool;
  }

  for (let turn = 0; turn < turns; turn++) {
    llmCall(agent, 'model-a');

    toolCall(agent, 'list_dashboards', (mcp, emit) => {
      const query = emit({
        name: 'GET /api/v1/query',
        serviceKey: 'p6',
        parent: mcp,
        kind: 'server',
        duration: 300000,
        attrs: httpServer('GET', '/api/v1/query', 200),
      });
      emit({
        name: 'SELECT series',
        serviceKey: 'p6',
        parent: query,
        kind: 'client',
        duration: 120000,
        attrs: dbQuery('clickhouse', 'metrics', 'SELECT series FROM samples WHERE name = ? AND ts > ?'),
      });
    });

    toolCall(agent, 'search_traces', (mcp, emit) => {
      const query = emit({
        name: 'GET /api/traces',
        serviceKey: 'p7',
        parent: mcp,
        kind: 'server',
        duration: 500000,
        attrs: httpServer('GET', '/api/traces', 200),
      });
      emit({
        name: 'search',
        serviceKey: 'p7',
        parent: query,
        kind: 'client',
        duration: 200000,
        attrs: dbQuery('elasticsearch', 'jaeger-span', '{"query":{"term":{"traceID":"?"}}}'),
      });
      // The only error in the trace, inside a subtree the filter prunes.
      emit({
        name: 'GET /api/v1/pods',
        serviceKey: 'p8',
        parent: query,
        kind: 'server',
        error: turn === 0,
        duration: 80000,
        attrs: httpServer('GET', '/api/v1/pods', turn === 0 ? 500 : 200),
      });
    });

    const retrieval = span({
      name: 'retrieval vector-search',
      serviceKey: 'p3',
      parent: agent,
      kind: 'client',
      genAIOp: 'retrieval',
      duration: 250000,
    });
    span({
      name: 'SEARCH docs',
      serviceKey: 'p9',
      parent: retrieval,
      kind: 'server',
      duration: 200000,
      attrs: dbQuery('qdrant', 'docs', 'SEARCH collection=docs topK=8'),
    });
  }

  // A nested agent below the plain MCP server.
  const nestedTool = span({
    name: 'execute_tool summarize_findings',
    serviceKey: 'p3',
    parent: agent,
    genAIOp: 'execute_tool',
    duration: 4000000,
  });
  const nestedMcp = span({
    name: 'POST /mcp/tools/call',
    serviceKey: 'p4',
    parent: nestedTool,
    kind: 'server',
    duration: 3900000,
    attrs: httpServer('POST', '/mcp/tools/call', 200),
  });
  span({
    name: 'GET /validate',
    serviceKey: 'p5',
    parent: nestedMcp,
    kind: 'server',
    duration: 40000,
    attrs: httpServer('GET', '/validate', 200),
  });
  const nestedAgent = span({
    name: 'invoke_agent summarizer',
    serviceKey: 'p10',
    parent: nestedMcp,
    kind: 'server',
    genAIOp: 'invoke_agent',
    duration: 3700000,
    attrs: { 'gen_ai.agent.name': 'summarizer', 'gen_ai.provider.name': 'example-ai' },
  });
  llmCallIn(span, nestedAgent);

  llmCall(agent, 'model-a');

  // A multimodal turn, so the tab's media views have something to render.
  const mediaLlm = span({
    name: 'chat model-multimodal',
    serviceKey: 'p3',
    parent: agent,
    kind: 'client',
    genAIOp: 'chat',
    model: 'model-multimodal',
    duration: 2100000,
    attrs: mediaAttrs(),
  });
  span({
    name: 'POST /v1/messages',
    serviceKey: 'p3',
    parent: mediaLlm,
    kind: 'client',
    duration: 2050000,
    attrs: httpClient('POST', 'https://api.example-ai.test/v1/messages', 200),
  });

  layOut(spans);
  return spans;
}

// The nested agent's LLM call lives in its own service, so it cannot reuse llmCall above.
function llmCallIn(span, parent) {
  const llm = span({
    name: 'chat model-b',
    serviceKey: 'p10',
    parent,
    kind: 'client',
    genAIOp: 'chat',
    model: 'model-b',
    duration: 3500000,
    attrs: llmAttrs(
      'model-b',
      'Summarise the findings from the dashboards and traces.',
      'A pod rollout at 14:05 slowed checkout; latency recovered once it completed.',
      920,
      140
    ),
  });
  span({
    name: 'POST /v1/messages',
    serviceKey: 'p10',
    parent: llm,
    kind: 'client',
    duration: 3450000,
    attrs: httpClient('POST', 'https://api.example-ai.test/v1/messages', 200),
  });
}

// Microseconds are what layOut works in; the wire wants nanoseconds, and the values are
// too large for exact Number arithmetic.
const toNanos = micros => String(BigInt(micros) * 1000n);

function toOtelSpan(s) {
  return {
    traceId: TRACE_ID,
    spanId: s.spanID,
    ...(s.parentSpanID ? { parentSpanId: s.parentSpanID } : {}),
    name: s.name,
    kind: s.kind,
    startTimeUnixNano: toNanos(s.startTime),
    endTimeUnixNano: toNanos(s.startTime + s.duration),
    attributes: s.attributes,
    status: s.status,
  };
}

// One resource per service, in the order of the SERVICES map, each holding that
// service's spans in creation order.
function toResourceSpans(spans) {
  const resourceSpans = [];
  for (const [key, serviceName] of Object.entries(SERVICES)) {
    const serviceSpans = spans.filter(s => s.serviceKey === key);
    if (serviceSpans.length === 0) continue;
    resourceSpans.push({
      resource: { attributes: [{ key: 'service.name', value: { stringValue: serviceName } }] },
      scopeSpans: [{ spans: serviceSpans.map(toOtelSpan) }],
    });
  }
  return resourceSpans;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const spans = buildTrace(args.turns);
  const resourceSpans = toResourceSpans(spans);
  // JSON has no comments, so provenance rides along as a field. The schema passes
  // unknown top-level keys through, so the extra key is ignored everywhere.
  const payload = {
    _comment:
      'Generated by scripts/utils/make-genai-trace.js (pnpm run generate:genai-trace). ' +
      'Do not edit by hand - see that script for what the topology covers and why.',
    resourceSpans,
  };

  writeFileSync(args.out, `${JSON.stringify(payload, null, 2)}\n`);
  const genAICount = spans.filter(s => s.attributes.some(a => a.key === 'gen_ai.operation.name')).length;
  console.log(
    `wrote ${args.out}: ${spans.length} spans (${genAICount} GenAI), ` +
      `${resourceSpans.length} services, turns=${args.turns}`
  );
}

main();
