// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import type { IAttributes, AttributeValue } from '../../types/otel';
import { makeAttributes } from '../../model/attributes';
import { detectMediaType, MediaType } from '../media';
import {
  GEN_AI_AGENT_DESCRIPTION,
  GEN_AI_AGENT_ID,
  GEN_AI_AGENT_NAME,
  GEN_AI_AGENT_VERSION,
  GEN_AI_COMPLETION,
  GEN_AI_DATA_SOURCE_ID,
  GEN_AI_INPUT,
  GEN_AI_INPUT_MESSAGES,
  GEN_AI_KEY_PREFIX,
  GEN_AI_MEMORY_QUERY_TEXT,
  GEN_AI_MEMORY_RECORD_COUNT,
  GEN_AI_MEMORY_RECORDS,
  GEN_AI_MEMORY_STORE_ID,
  GEN_AI_OPERATION_NAME,
  GEN_AI_OUTPUT,
  GEN_AI_OUTPUT_MESSAGES,
  GEN_AI_PROMPT,
  GEN_AI_PROVIDER_NAME,
  GEN_AI_REQUEST_MODEL,
  GEN_AI_RESPONSE_MODEL,
  GEN_AI_RETRIEVAL_DOCUMENTS,
  GEN_AI_RETRIEVAL_QUERY_TEXT,
  GEN_AI_RETRIEVAL_TOP_K,
  GEN_AI_SYSTEM,
  GEN_AI_SYSTEM_INSTRUCTIONS,
  GEN_AI_TOOL_CALL_ARGUMENTS,
  GEN_AI_TOOL_CALL_ID,
  GEN_AI_TOOL_CALL_RESULT,
  GEN_AI_TOOL_DEFINITIONS,
  GEN_AI_TOOL_NAME,
  GEN_AI_USAGE_AUDIO_CACHE_READ_INPUT_TOKENS,
  GEN_AI_USAGE_AUDIO_INPUT_TOKENS,
  GEN_AI_USAGE_AUDIO_OUTPUT_TOKENS,
  GEN_AI_USAGE_CACHE_CREATION_INPUT_TOKENS,
  GEN_AI_USAGE_CACHE_READ_INPUT_TOKENS,
  GEN_AI_USAGE_CACHE_WRITE_INPUT_TOKENS,
  GEN_AI_USAGE_COMPLETION_TOKENS,
  GEN_AI_USAGE_IMAGE_CACHE_READ_INPUT_TOKENS,
  GEN_AI_USAGE_IMAGE_INPUT_TOKENS,
  GEN_AI_USAGE_IMAGE_OUTPUT_TOKENS,
  GEN_AI_USAGE_INPUT_TOKENS,
  GEN_AI_USAGE_OUTPUT_TOKENS,
  GEN_AI_USAGE_PROMPT_TOKENS,
  GEN_AI_USAGE_REASONING_OUTPUT_TOKENS,
  GEN_AI_USAGE_TEXT_CACHE_READ_INPUT_TOKENS,
  GEN_AI_USAGE_TEXT_INPUT_TOKENS,
  GEN_AI_USAGE_TEXT_OUTPUT_TOKENS,
  UNPREFIXED_INPUT,
  UNPREFIXED_OUTPUT,
} from './attributes';

type GenAiRole = 'system' | 'user' | 'assistant' | 'tool' | undefined;

const GEN_AI_ROLES = new Set(['system', 'user', 'assistant', 'tool']);

function asRole(value: unknown): GenAiRole {
  return typeof value === 'string' && GEN_AI_ROLES.has(value) ? (value as GenAiRole) : undefined;
}

/**
 * One rendered piece of a message: its text, plus a source when a browser could load it.
 *
 * A message is a list of parts per the spec, and a single message may mix them - the
 * multimodal example in the conventions is one user turn carrying a question and the
 * image it asks about. So each part is kept separate and rendered in place, which is what
 * lets an attachment be shown without the text around it being lost.
 */
export type GenAiPart = {
  // What this part reads as. For an attachment whose bytes cannot be shown in place, a
  // description of it - see blobSummary.
  text: string;
  // True only for a `reasoning` part: the model's thinking, which precedes its reply or
  // tool call and must not read as either. Other part types need no flag - a text part is
  // the reply itself, and a tool call already reads as one. Kept on the part (rather than
  // derived afresh in each view) so every renderer of a message can tell them apart.
  reasoning?: boolean;
  // An image or audio clip this part carries, if it carries one: where to load it from
  // (a uri part's URI, a data: URI built from a blob's payload, or the whole text of a
  // part that is itself a link) and which of the two it is. Loading it needs both, so
  // they are one field and the view never has to guess at either.
  media?: { src: string; type: MediaType };
};

export type GenAiMessage = {
  role: GenAiRole;
  // Every part's text joined, which is what Copy, Plain text, Markdown and the JSON view
  // all act on. A message with one text part - still the common case - reads exactly as
  // its text.
  content: string;
  parts: GenAiPart[];
};

export type GenAiToolCall = {
  id?: string;
  name?: string;
  arguments?: unknown;
  result?: unknown;
};

/**
 * One entry of a retrieval-documents or memory-records list: `content` pulled out so a
 * renderer can show it prominently, everything else (score, source_id, metadata, id, ...)
 * kept as-is so a field neither schema fixes in advance is still reachable.
 */
export type GenAiContentEntry = { content: string; rest: Record<string, unknown> };

// Fields per the gen_ai.retrieval.* / gen_ai.data_source.* registry (retrieval spans):
// query text, top_k, the data source queried, and the documents it returned.
export type GenAiRetrieval = {
  queryText?: string;
  topK?: number;
  dataSourceId?: string;
  // Undefined when gen_ai.retrieval.documents is absent (document content is opt-in),
  // [] only when the span explicitly recorded an empty list.
  documents?: GenAiContentEntry[];
};

// Fields per the gen_ai.memory.* registry (search_memory/upsert_memory spans): the
// memory store, the query, how many records it reports, and the records themselves.
export type GenAiMemory = {
  queryText?: string;
  storeId?: string;
  recordCount?: number;
  // Undefined when gen_ai.memory.records is absent (record content is opt-in),
  // [] only when the span explicitly recorded an empty list.
  records?: GenAiContentEntry[];
};

// Fields per the gen_ai.agent.* registry (create_agent/invoke_agent spans): id, name,
// version, description. All are individually optional/conditionally-required per spec,
// so a span can carry any subset.
export type GenAiAgent = {
  id?: string;
  name?: string;
  version?: string;
  description?: string;
};

// The entries of TOKEN_FIELDS for the input and output counts are named constants, because
// getGenAiTokenTotals() reads those two without walking the table.
const INPUT_TOKENS_FIELD = {
  field: 'inputTokens',
  label: 'Input',
  attribute: GEN_AI_USAGE_INPUT_TOKENS,
  fallbacks: [GEN_AI_USAGE_PROMPT_TOKENS],
} as const;

const OUTPUT_TOKENS_FIELD = {
  field: 'outputTokens',
  label: 'Output',
  attribute: GEN_AI_USAGE_OUTPUT_TOKENS,
  fallbacks: [GEN_AI_USAGE_COMPLETION_TOKENS],
} as const;

/**
 * The token counts an inference span can report, in the order in which the GenAI tab lists
 * them.
 *
 * The first five are totals. The rest split those totals by modality, which the spec
 * says to report "when applicable" and asks to be counted in the total as well, so a
 * span that sends audio shows both the total and the audio share of it.
 *
 * The fallbacks are the names that the OTel semantic conventions used before v1.27.0
 * renamed prompt_tokens and completion_tokens, and that the GenAI conventions used before
 * cache_creation.input_tokens became cache_write.
 */
const TOKEN_FIELDS = [
  INPUT_TOKENS_FIELD,
  OUTPUT_TOKENS_FIELD,
  {
    field: 'reasoningOutputTokens',
    label: 'Reasoning',
    attribute: GEN_AI_USAGE_REASONING_OUTPUT_TOKENS,
    fallbacks: [],
  },
  {
    field: 'cacheReadInputTokens',
    label: 'Cached (read)',
    attribute: GEN_AI_USAGE_CACHE_READ_INPUT_TOKENS,
    fallbacks: [],
  },
  {
    field: 'cacheWriteInputTokens',
    label: 'Cached (write)',
    attribute: GEN_AI_USAGE_CACHE_WRITE_INPUT_TOKENS,
    fallbacks: [GEN_AI_USAGE_CACHE_CREATION_INPUT_TOKENS],
  },
  {
    field: 'textInputTokens',
    label: 'Input (text)',
    attribute: GEN_AI_USAGE_TEXT_INPUT_TOKENS,
    fallbacks: [],
  },
  {
    field: 'imageInputTokens',
    label: 'Input (image)',
    attribute: GEN_AI_USAGE_IMAGE_INPUT_TOKENS,
    fallbacks: [],
  },
  {
    field: 'audioInputTokens',
    label: 'Input (audio)',
    attribute: GEN_AI_USAGE_AUDIO_INPUT_TOKENS,
    fallbacks: [],
  },
  {
    field: 'textOutputTokens',
    label: 'Output (text)',
    attribute: GEN_AI_USAGE_TEXT_OUTPUT_TOKENS,
    fallbacks: [],
  },
  {
    field: 'imageOutputTokens',
    label: 'Output (image)',
    attribute: GEN_AI_USAGE_IMAGE_OUTPUT_TOKENS,
    fallbacks: [],
  },
  {
    field: 'audioOutputTokens',
    label: 'Output (audio)',
    attribute: GEN_AI_USAGE_AUDIO_OUTPUT_TOKENS,
    fallbacks: [],
  },
  {
    field: 'textCacheReadInputTokens',
    label: 'Cached (read, text)',
    attribute: GEN_AI_USAGE_TEXT_CACHE_READ_INPUT_TOKENS,
    fallbacks: [],
  },
  {
    field: 'imageCacheReadInputTokens',
    label: 'Cached (read, image)',
    attribute: GEN_AI_USAGE_IMAGE_CACHE_READ_INPUT_TOKENS,
    fallbacks: [],
  },
  {
    field: 'audioCacheReadInputTokens',
    label: 'Cached (read, audio)',
    attribute: GEN_AI_USAGE_AUDIO_CACHE_READ_INPUT_TOKENS,
    fallbacks: [],
  },
] as const;

type GenAiTokenField = (typeof TOKEN_FIELDS)[number]['field'];

/** The input and output token totals of a span. A total that the span does not report is absent. */
export type GenAiTokenTotals = { inputTokens?: number; outputTokens?: number };

/**
 * The attribute a value was read from when that is not the name the OTel GenAI
 * conventions define.
 */
export type GenAiAttributeSource = { key: string; spec: string };

/**
 * One token count of a span: the field and the label of its entry of TOKEN_FIELDS, and the
 * attribute that the count was read from when that is a fallback name.
 */
export type GenAiTokenCount = {
  field: GenAiTokenField;
  label: string;
  count: number;
  source?: GenAiAttributeSource;
};

export type GenAiToolDefinition = {
  name?: string;
  type?: string;
  description?: string;
  parameters?: unknown;
  // Provider-specific configuration outside the fields the UI renders specially.
  metadata?: Record<string, unknown>;
  // Set when the entry does not match any recognised schema so the UI can
  // still display it via a raw JSON view rather than silently dropping it.
  raw?: unknown;
};

// Every variant separates its discriminant (`type`) from its payload (`data`)
// so a generic fallback renderer can walk `Object.entries(data)` for a
// section type it doesn't have a specific case for.
//
// `sources` records, per value read from a name other than the one the OTel GenAI
// conventions define, which attribute it came from, so the view can say so.
export type GenAiSection =
  | { type: 'agent'; data: GenAiAgent }
  // The operation that the span performed, such as "chat" or "execute_tool". It is a section of
  // its own because it describes the span and not the agent, the model or the tool.
  | { type: 'operation'; data: { name: string } }
  | { type: 'meta'; data: { provider?: string; model?: string } }
  | {
      type: 'tokens';
      // The counts that the span has, in the order of TOKEN_FIELDS. Never empty.
      data: GenAiTokenCount[];
    }
  | {
      type: 'conversation';
      data: { systemInstructions?: string; inputMessages: GenAiMessage[]; outputMessages: GenAiMessage[] };
      sources: { input?: GenAiAttributeSource; output?: GenAiAttributeSource };
    }
  | { type: 'tools'; data: { tools: GenAiToolDefinition[] } }
  | { type: 'toolCall'; data: GenAiToolCall }
  | { type: 'retrieval'; data: GenAiRetrieval }
  | { type: 'memory'; data: GenAiMemory }
  | { type: 'other'; data: { attributes: IAttributes } };

function asString(value: AttributeValue | undefined): string | undefined {
  if (typeof value === 'string') return value;
  if (value == null) return undefined;
  return String(value);
}

function asNumber(value: AttributeValue | undefined): number | undefined {
  if (typeof value === 'number' && !Number.isNaN(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isNaN(parsed) ? undefined : parsed;
  }
  return undefined;
}

function isNumeric(value: AttributeValue): boolean {
  return asNumber(value) !== undefined;
}

function stringifyValue(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

/**
 * gen_ai.system_instructions is a JSON array of `{ type: "text", content: "..." }`
 * parts per the OTel spec, though instrumentation MAY emit a single part object
 * (not array-wrapped) or a raw string instead. Handle all three so a
 * non-array-but-otherwise-valid value doesn't get silently dropped.
 */
function parseSystemInstructions(value: AttributeValue | undefined): string | undefined {
  if (value == null) return undefined;
  let parsed: unknown = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch {
      return value;
    }
  }
  const parts = Array.isArray(parsed) ? parsed : [parsed];
  const text = parts
    .map(part =>
      typeof part === 'object' && part !== null ? (part as Record<string, unknown>).content : part
    )
    .filter(content => content != null)
    .map(stringifyValue)
    .join('\n\n');
  return text || undefined;
}

/**
 * Normalises one entry from a gen_ai.tool.definitions array into the
 * canonical GenAiToolDefinition shape, accommodating the three shapes
 * seen in the wild:
 *
 *  1. OTel FunctionToolDefinition / LangChain / Google ADK  — flat object
 *     with top-level `name`, optional `type`, `description`, `parameters`.
 *  2. OpenAI API wire format — `{ type: "function", function: { name, … } }`.
 *  3. Everything else — stored as `raw` so the UI can still display it.
 *
 * Only one `name` or `parameters` field is required to consider an entry
 * "recognised"; entries with neither fall back to `raw`.
 */
function unhandledFields(
  record: Record<string, unknown>,
  handled: readonly string[]
): Record<string, unknown> | undefined {
  const fields = Object.fromEntries(Object.entries(record).filter(([key]) => !handled.includes(key)));
  return Object.keys(fields).length > 0 ? fields : undefined;
}

function mergeMetadata(
  outer: Record<string, unknown> | undefined,
  inner: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  const metadata = { ...outer };
  for (const [key, value] of Object.entries(inner ?? {})) {
    if (!Object.prototype.hasOwnProperty.call(metadata, key)) {
      metadata[key] = value;
      continue;
    }

    // A provider can define the same extension key on the OpenAI wrapper and
    // its nested function. Keep the wrapper's original key and namespace the
    // nested one so neither value is hidden in the metadata table.
    const nestedKey = `function.${key}`;
    let uniqueKey = nestedKey;
    let suffix = 2;
    while (Object.prototype.hasOwnProperty.call(metadata, uniqueKey)) {
      uniqueKey = `${nestedKey} (${suffix})`;
      suffix += 1;
    }
    metadata[uniqueKey] = value;
  }
  return Object.keys(metadata).length > 0 ? metadata : undefined;
}

function normaliseToolEntry(entry: unknown): GenAiToolDefinition {
  if (typeof entry !== 'object' || entry === null) {
    return { raw: entry };
  }
  const rec = entry as Record<string, unknown>;

  // OpenAI wire format: { type: "function", function: { name, description, parameters } }
  const nested = rec.function;
  if (typeof nested === 'object' && nested !== null) {
    const fn = nested as Record<string, unknown>;
    const name = typeof fn.name === 'string' ? fn.name : undefined;
    const description = typeof fn.description === 'string' ? fn.description : undefined;
    const parameters = fn.parameters !== undefined ? fn.parameters : undefined;
    if (name !== undefined || parameters !== undefined) {
      const outerHandled = ['function'];
      if (typeof rec.type === 'string') outerHandled.push('type');
      const innerHandled = ['parameters'];
      if (name !== undefined) innerHandled.push('name');
      if (description !== undefined) innerHandled.push('description');
      const metadata = mergeMetadata(unhandledFields(rec, outerHandled), unhandledFields(fn, innerHandled));
      return {
        type: typeof rec.type === 'string' ? rec.type : undefined,
        name,
        description,
        parameters,
        ...(metadata && { metadata }),
      };
    }
  }

  // Flat OTel / LangChain / Google ADK format
  const name = typeof rec.name === 'string' ? rec.name : undefined;
  const description = typeof rec.description === 'string' ? rec.description : undefined;
  const parameters = rec.parameters !== undefined ? rec.parameters : undefined;
  const type = typeof rec.type === 'string' ? rec.type : undefined;

  if (name !== undefined || parameters !== undefined) {
    const handled = ['parameters'];
    if (type !== undefined) handled.push('type');
    if (name !== undefined) handled.push('name');
    if (description !== undefined) handled.push('description');
    const metadata = unhandledFields(rec, handled);
    return { type, name, description, parameters, ...(metadata && { metadata }) };
  }

  // Unrecognised — surface the whole entry as a raw JSON view.
  return { raw: entry };
}

/**
 * Parses gen_ai.tool.definitions. The attribute may arrive as:
 *  - An already-parsed array of tool definition objects.
 *  - A JSON-encoded string of the same array.
 *  - A single object (not array-wrapped) from lenient instrumentation.
 * Returns undefined only when the attribute is absent.
 */
export function parseToolDefinitions(value: AttributeValue | undefined): GenAiToolDefinition[] | undefined {
  if (value == null) return undefined;
  let parsed: unknown = value;
  if (typeof value === 'string') {
    parsed = tryParseJson(value);
    // This builder claims gen_ai.tool.definitions before parsing it. Preserve a
    // malformed or custom string as a raw tool entry instead of hiding it.
    if (typeof parsed === 'string') return [{ raw: value }];
  }
  const entries = Array.isArray(parsed) ? parsed : [parsed];
  const tools = entries.map(normaliseToolEntry);
  return tools;
}

const jsonObjectOrArrayStartRegex = /^\s*[[{]/;

/**
 * Only attempts JSON.parse when the string looks like an object/array literal,
 * a similar guard to tryParseJson in SpanDetail/valueRenderer.tsx - avoids relying on
 * try/catch exceptions for control flow on the common case of plain, non-JSON strings.
 * Unlike that guard, leading whitespace is tolerated here so
 * pretty-printed/indented JSON (e.g. "\n{...}") is still detected - JSON.parse
 * itself already ignores it.
 */
export function tryParseJson(value: string): unknown {
  try {
    return jsonObjectOrArrayStartRegex.test(value) ? JSON.parse(value) : value;
  } catch {
    return value;
  }
}

/**
 * Walks an already-parsed JSON value and replaces every string that itself parses as a
 * JSON object or array with the parsed value, repeating until no such string remains.
 * Instrumentation that stringifies a payload before putting it inside another payload
 * (a chat message whose `content` is itself a serialized `{role, parts}` message, whose
 * `content` is in turn a serialized tool result, and so on) produces values that the tree
 * view otherwise shows as one escaped string per level. The walk is lossy by design: a
 * string that merely looks like JSON is unwrapped too, so the reader can switch back to
 * the plain tree.
 *
 * Returns the input itself (same reference) when no string was unwrapped, so a caller can
 * tell by identity whether the walk found anything, without a second traversal. The same
 * happens for a value nested too deeply to walk: JSON.parse accepts thousands of levels,
 * and a recursive walk over them would overflow the stack, so the overflow is caught and
 * the value is treated as having nothing to unwrap rather than failing the render.
 */
export function deepParseJson(value: unknown): unknown {
  try {
    return walkJson(value);
  } catch {
    return value;
  }
}

function walkJson(value: unknown): unknown {
  if (typeof value === 'string') {
    const parsed = tryParseJson(value);
    return parsed === value ? value : walkJson(parsed);
  }
  if (Array.isArray(value)) {
    const items = value.map(walkJson);
    return items.some((item, i) => item !== value[i]) ? items : value;
  }
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value);
    const walked = entries.map(([k, v]) => [k, walkJson(v)] as const);
    return walked.some(([, v], i) => v !== entries[i][1]) ? Object.fromEntries(walked) : value;
  }
  return value;
}

/**
 * Instrumentation commonly emits tool-call arguments/results as an
 * already-JSON-encoded string rather than a parsed object. Parse-then-restringify
 * so the output isn't double-encoded (`"{\"city\":\"Paris\"}"` instead of
 * `{"city":"Paris"}`); non-JSON strings are kept as-is. Mirrors JsonBlock's
 * handling of the same shape for the top-level gen_ai.tool.call.* attributes.
 */
function stringifyToolValue(value: unknown): string {
  if (typeof value === 'string') {
    const parsed = tryParseJson(value);
    return parsed === value ? value : JSON.stringify(parsed);
  }
  // Not routed through stringifyValue: it pretty-prints with 2-space
  // indentation, which would break the single-line "-> name(args)" format
  // this value renders into. Same try/catch safety against malformed,
  // non-serializable data, just without the formatting change.
  try {
    return JSON.stringify(value ?? {});
  } catch {
    return String(value);
  }
}

/**
 * Makes a part out of text alone, and notices when the whole of that text is a media link.
 *
 * This is how a plain URL sent as message text becomes an image: nothing in the message
 * declares a type, so the value itself is all there is to go on.
 */
function textPart(text: string): GenAiPart {
  const src = text.trim();
  const type = detectMediaType(src);
  return type ? { text, media: { src, type } } : { text };
}

/**
 * Names an attachment, e.g. "image/png attachment" or "image file abc123".
 *
 * A blob, file or uri part is required to carry a modality and may also carry a mime_type,
 * which is the more precise of the two and so preferred. Nothing enforces either, and a
 * part that names neither is still worth describing by what it is.
 */
function describeAttachment(rec: Record<string, unknown>, noun: string): string {
  const kind = typeof rec.mime_type === 'string' ? rec.mime_type : rec.modality;
  return typeof kind === 'string' && kind ? `${kind} ${noun}` : noun;
}

// A blob's mime_type is only usable in a data: URI if it is a bare type/subtype with
// optional parameters. A data: URI ends its metadata at the first comma, so a mime_type
// containing one - which instrumentation has no reason to send but nothing prevents -
// would redefine where the payload starts and produce a broken image.
const MEDIA_MIME_TYPE = /^(image|audio)\/[\w.+-]+(?:;[\w.+-]+=[\w.+-]+)*$/i;

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

// A uri part may name a location only the provider can resolve - the spec's own example is
// gs://bucket/object.png - so only these two schemes give the browser something to load.
const LOADABLE_SCHEME = /^(?:https?|data):/i;

/**
 * What an attachment part says it carries, or null if nothing renderable is named.
 *
 * The part is asked before its URL is: a uri part is required to carry a `modality` and
 * may carry a `mime_type`, so an instrumentation that says "image" is believed even when
 * the URL has no extension to read, as `/render?id=5` does not. Sniffing the URL is the
 * last resort, for a part that declares neither.
 */
function attachmentMediaType(rec: Record<string, unknown>, uri: string): MediaType | null {
  const mimeType = typeof rec.mime_type === 'string' ? rec.mime_type : '';
  if (MEDIA_MIME_TYPE.test(mimeType)) return mimeType.split('/')[0].toLowerCase() as MediaType;
  const modality = typeof rec.modality === 'string' ? rec.modality.toLowerCase() : '';
  if (modality === 'image' || modality === 'audio') return modality;
  return detectMediaType(uri);
}

/**
 * Returns a blob part's content as base64 with any wrapping whitespace removed, or an
 * empty string if it is not base64 at all.
 *
 * Whitespace is not part of the encoding, so line-wrapped base64 is accepted and
 * unwrapped. Padding alone is not: `====` carries no bytes, and passing it through would
 * offer the reader an image that cannot decode.
 */
function base64Payload(value: unknown): string {
  if (typeof value !== 'string') return '';
  const packed = value.replace(/\s+/g, '');
  return BASE64.test(packed) ? packed : '';
}

/**
 * Describes a blob part by its type and payload size, e.g. "image/png attachment, 42 KB".
 *
 * Base64 encodes three bytes as four characters, so the decoded size is the length times
 * 3/4, less one byte per trailing '=' pad. Sizes are approximate by one or two bytes at
 * worst, which is what a reader wants from them.
 */
function blobSummary(rec: Record<string, unknown>): string {
  const label = describeAttachment(rec, 'attachment');
  const content = base64Payload(rec.content);
  if (!content) return label;
  const padding = (content.match(/=*$/)?.[0] ?? '').length;
  const bytes = Math.max(0, Math.floor((content.length * 3) / 4) - padding);
  const size = bytes < 1024 ? `${bytes} B` : `${Math.round(bytes / 1024)} KB`;
  return `${label}, ${size}`;
}

/**
 * Renders one ChatMessage part per the OTel GenAI parts schema (text,
 * tool_call, tool_call_response, reasoning, blob/file/uri, compaction,
 * server_tool_call(_response)). Unrecognized/future part types fall back to
 * a JSON dump so nothing is silently dropped.
 */
function toPart(part: unknown): GenAiPart {
  if (typeof part !== 'object' || part === null) return textPart(String(part));
  const rec = part as Record<string, unknown>;
  switch (rec.type) {
    // Conversation history the provider replaced with a summary. The summary is
    // optional and usually absent, so the part says what happened when there is
    // nothing of it to read.
    case 'compaction':
      return typeof rec.content === 'string' && rec.content
        ? textPart(rec.content)
        : { text: 'Conversation compacted' };
    case 'text':
      return textPart(typeof rec.content === 'string' ? rec.content : stringifyValue(rec.content ?? rec));
    // Reasoning is the model's thinking, not its reply, so it keeps its type instead of
    // collapsing into the text branch. It goes through the same content handling, but not
    // textPart: a reasoning text that happens to look like a media link is still prose.
    case 'reasoning':
      return {
        text: typeof rec.content === 'string' ? rec.content : stringifyValue(rec.content ?? rec),
        reasoning: true,
      };
    case 'tool_call':
    case 'server_tool_call': {
      const name = typeof rec.name === 'string' ? rec.name : 'unknown_tool';
      // Field name genuinely differs by part type, not a typo: per the OTel
      // GenAI parts schema, ToolCallRequestPart carries its payload under
      // `arguments`, while ServerToolCallPart carries it under a same-named
      // `server_tool_call` field (a polymorphic, provider-specific object).
      const args = rec.type === 'tool_call' ? rec.arguments : rec.server_tool_call;
      return { text: `\u2192 ${name}(${stringifyToolValue(args)})` };
    }
    case 'tool_call_response':
      return { text: `\u2190 ${stringifyToolValue(rec.response)}` };
    case 'server_tool_call_response':
      return { text: `\u2190 ${stringifyToolValue(rec.server_tool_call_response)}` };
    // The three attachment part types, worked through with examples at
    // https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/non-normative/examples-llm-calls.md#multimodal-chat-completion
    //
    // A uri part reads as its URI, and carries it as a source when a browser could
    // actually fetch it. A file part has only an opaque provider id, which is worth
    // showing and impossible to load.
    case 'uri': {
      if (typeof rec.uri !== 'string') return { text: stringifyValue(rec) };
      const uri = rec.uri.trim();
      if (!LOADABLE_SCHEME.test(uri)) return { text: uri };
      const type = attachmentMediaType(rec, uri);
      return type ? { text: uri, media: { src: uri, type } } : { text: uri };
    }
    case 'file':
      return {
        text:
          typeof rec.file_id === 'string'
            ? describeAttachment(rec, `file ${rec.file_id}`)
            : stringifyValue(rec),
      };
    // A blob is the one part whose bytes cannot be read in place: thousands of base64
    // characters would bury the rest of the message. So its text describes it while its
    // source carries the payload, and the media view renders the image either way.
    case 'blob': {
      const mimeType = typeof rec.mime_type === 'string' ? rec.mime_type : '';
      const content = base64Payload(rec.content);
      if (!content || !MEDIA_MIME_TYPE.test(mimeType)) return { text: blobSummary(rec) };
      return {
        text: blobSummary(rec),
        media: {
          src: `data:${mimeType};base64,${content}`,
          type: mimeType.split('/')[0].toLowerCase() as MediaType,
        },
      };
    }
    default:
      return { text: stringifyValue(rec) };
  }
}

function toParts(parts: unknown): GenAiPart[] {
  if (!Array.isArray(parts)) return [textPart(stringifyValue(parts))];
  return parts.map(toPart);
}

function message(role: GenAiRole, parts: GenAiPart[]): GenAiMessage {
  return { role, content: parts.map(part => part.text).join('\n\n'), parts };
}

/**
 * OTel GenAI message attributes may arrive already parsed (array/object,
 * per the IAttribute value type) or as a JSON-encoded string, depending on
 * the instrumentation. Handle both, including a single already-parsed
 * message object that isn't array-wrapped - wrapping it in a one-element
 * array preserves it instead of silently returning no messages for it.
 *
 * Current spec (gen_ai.input.messages/output.messages): each ChatMessage is
 * `{ role, parts: [...] }` - `role` and `parts` are the required properties and
 * there is no top-level `content` field, so message text, tool calls and media
 * all live inside `parts`. The deprecated gen_ai.prompt/gen_ai.completion
 * attributes instead used a flat `{ role, content }` shape - kept as a fallback
 * for older instrumentation.
 *
 * The GenAI conventions now live in their own repository, which has yet to cut a release
 * and has no rendered docs site, so these link to markdown on its main branch:
 * https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/registry/attributes/gen-ai.md#gen-ai-input-messages
 * https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/gen-ai-spans.md#capturing-instructions-inputs-and-outputs
 */
function parseMessages(value: AttributeValue | undefined): GenAiMessage[] {
  if (value == null) return [];
  let parsed: unknown = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch {
      // Not JSON - treat the whole string as a single message with no role.
      return [message(undefined, [textPart(value)])];
    }
  }
  const entries = Array.isArray(parsed) ? parsed : [parsed];
  return entries.map((entry): GenAiMessage => {
    if (typeof entry !== 'object' || entry === null) {
      return message(undefined, [textPart(String(entry))]);
    }
    const rec = entry as Record<string, unknown>;
    const role = asRole(rec.role);
    if (Array.isArray(rec.parts)) return message(role, toParts(rec.parts));
    const content = rec.content;
    const contentStr =
      typeof content === 'string'
        ? content
        : content !== undefined
          ? stringifyValue(content)
          : stringifyValue(rec);
    return message(role, [textPart(contentStr)]);
  });
}

/**
 * Parses gen_ai.retrieval.documents / gen_ai.memory.records: a JSON-encoded string or an
 * already-parsed array/object, each entry a `{content, ...}` object per the retrieval-documents
 * and memory-records schemas (a document may also carry a score, a record an id and
 * metadata, and either may carry fields neither schema anticipates). `content` is split out
 * so a renderer can show it prominently; every other field is kept under `rest` rather than
 * assumed away, so nothing about an entry is silently dropped.
 */
function parseContentEntries(value: AttributeValue | undefined): GenAiContentEntry[] | undefined {
  if (value == null) return undefined;
  let parsed: unknown = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch {
      // Not JSON - treat the whole string as a single entry with no other fields.
      return [{ content: value, rest: {} }];
    }
    // A JSON null records nothing, the same as an absent attribute.
    if (parsed === null) return undefined;
  }
  const entries = Array.isArray(parsed) ? parsed : [parsed];
  return entries.map((entry): GenAiContentEntry => {
    if (typeof entry !== 'object' || entry === null) {
      return { content: stringifyValue(entry), rest: {} };
    }
    const { content, ...rest } = entry as Record<string, unknown>;
    return {
      content: content == null ? '' : typeof content === 'string' ? content : stringifyValue(content),
      rest,
    };
  });
}

// A documents/records value that parses to nothing (a JSON null) is left unclaimed, so its raw
// value stays visible in "Other GenAI Attributes" rather than rendering as a card.
function hasContentEntries(value: AttributeValue): boolean {
  return parseContentEntries(value) !== undefined;
}

type Read = { value: AttributeValue | undefined; source?: GenAiAttributeSource };

/**
 * Reads the spec name, then each fallback in turn, stopping at the first one that is
 * present, so a fallback is read, and claimed, only when every name before it is absent.
 * The result names the fallback it came from, if any.
 */
function readFirst(get: GetAttr, spec: string, ...fallbacks: string[]): Read {
  const value = get(spec);
  if (value !== undefined) return { value };
  for (const key of fallbacks) {
    const fallback = get(key);
    if (fallback !== undefined) {
      return { value: fallback, source: { key, spec } };
    }
  }
  return { value: undefined };
}

function readTokenCounts(get: GetAttr): GenAiTokenCount[] {
  const counts: GenAiTokenCount[] = [];
  for (const { field, label, attribute, fallbacks } of TOKEN_FIELDS) {
    const { value, source } = readFirst(get, attribute, ...fallbacks);
    const count = asNumber(value);
    if (count !== undefined) counts.push({ field, label, count, source });
  }
  return counts;
}

/**
 * Reads the input and output token totals of a span, for the span filter and the trace
 * summary. It reads only those two counts, because it runs for every span of a trace.
 */
export function getGenAiTokenTotals(attributes: IAttributes): GenAiTokenTotals {
  const readTotal = ({ attribute, fallbacks }: { attribute: string; fallbacks: readonly string[] }) =>
    asNumber(readFirst(key => attributes.getValue(key), attribute, ...fallbacks).value);
  return {
    inputTokens: readTotal(INPUT_TOKENS_FIELD),
    outputTokens: readTotal(OUTPUT_TOKENS_FIELD),
  };
}

export function formatTokenCount(value: number | undefined): string | undefined {
  if (value == null) return undefined;
  return new Intl.NumberFormat('en-US').format(value);
}

// get() claims a key as a side effect of reading it (removes it from the
// shared pool). A build function's "owned keys" are exactly the keys it
// happens to call get() on - nothing is declared twice, so there is no
// separate allowlist that can drift out of sync with what's actually read.
// `accept`, when given, claims the value only if it returns true; a rejected value stays
// unclaimed so it still shows up in "Other GenAI Attributes" instead of being dropped.
type GetAttr = (key: string, accept?: (value: AttributeValue) => boolean) => AttributeValue | undefined;
type SectionBuilder = (get: GetAttr) => GenAiSection | undefined;

// Array order IS render order - no separate rank field to keep in sync with
// position; the loop below walks this array (developer-controlled, fixed
// order), not the span's attributes (whose order is instrumentation-dependent).
const REGISTRY: SectionBuilder[] = [
  get => {
    const name = asString(get(GEN_AI_OPERATION_NAME));
    return name !== undefined ? { type: 'operation', data: { name } } : undefined;
  },
  get => {
    const id = asString(get(GEN_AI_AGENT_ID));
    const name = asString(get(GEN_AI_AGENT_NAME));
    const version = asString(get(GEN_AI_AGENT_VERSION));
    const description = asString(get(GEN_AI_AGENT_DESCRIPTION));
    // Presence, not truthiness: get() already claimed these keys, so a
    // legitimate empty-string value must still produce a section - otherwise
    // it's dropped here AND excluded from "Other GenAI Attributes" (already
    // claimed), silently losing the attribute entirely.
    return id !== undefined || name !== undefined || version !== undefined || description !== undefined
      ? { type: 'agent', data: { id, name, version, description } }
      : undefined;
  },
  get => {
    // gen_ai.provider.name/gen_ai.system is a genuine current/deprecated pair -
    // `||` short-circuits so gen_ai.system is only read (and claimed) when
    // gen_ai.provider.name is absent/empty, leaving a disagreeing legacy value
    // unclaimed so it surfaces in "Other GenAI Attributes" instead of being
    // silently discarded.
    const provider = asString(get(GEN_AI_PROVIDER_NAME)) || asString(get(GEN_AI_SYSTEM));

    // gen_ai.request.model/gen_ai.response.model are NOT a current/deprecated
    // pair per the OTel spec - both are current, and they record different
    // things: which model was requested vs. which model actually served the
    // response (a provider substituting a pinned version, e.g. request
    // "gpt-4" / response "gpt-4-0613", is the expected case, not a conflict).
    // Show both rather than collapsing one into a fallback for the other.
    const requestModel = asString(get(GEN_AI_REQUEST_MODEL));
    const responseModel = asString(get(GEN_AI_RESPONSE_MODEL));
    const model =
      responseModel && requestModel && responseModel !== requestModel
        ? `${responseModel} (requested: ${requestModel})`
        : responseModel || requestModel;

    return provider || model ? { type: 'meta', data: { provider, model } } : undefined;
  },
  get => {
    const counts = readTokenCounts(get);
    return counts.length > 0 ? { type: 'tokens', data: counts } : undefined;
  },
  get => {
    const queryText = asString(get(GEN_AI_RETRIEVAL_QUERY_TEXT));
    const topK = asNumber(get(GEN_AI_RETRIEVAL_TOP_K, isNumeric));
    const documents = parseContentEntries(get(GEN_AI_RETRIEVAL_DOCUMENTS, hasContentEntries));
    // gen_ai.data_source.id also appears on agent spans that never retrieved anything, so it
    // only joins a section that has a retrieval attribute; otherwise it stays in "other".
    if (queryText === undefined && topK === undefined && documents === undefined) return undefined;
    const dataSourceId = asString(get(GEN_AI_DATA_SOURCE_ID));
    return { type: 'retrieval', data: { queryText, topK, dataSourceId, documents } };
  },
  get => {
    const queryText = asString(get(GEN_AI_MEMORY_QUERY_TEXT));
    const storeId = asString(get(GEN_AI_MEMORY_STORE_ID));
    const recordCount = asNumber(get(GEN_AI_MEMORY_RECORD_COUNT, isNumeric));
    const records = parseContentEntries(get(GEN_AI_MEMORY_RECORDS, hasContentEntries));
    return queryText !== undefined ||
      storeId !== undefined ||
      recordCount !== undefined ||
      records !== undefined
      ? { type: 'memory', data: { queryText, storeId, recordCount, records } }
      : undefined;
  },
  get => {
    // Same short-circuit-on-purpose rule as the meta builder above: only fall
    // back to the next key when the preferred one is absent, so a value that
    // disagrees with the preferred one is left unclaimed and surfaces in
    // "Other GenAI Attributes" instead of being silently dropped.
    //
    // gen_ai.prompt/gen_ai.completion are the deprecated spec names. Bare
    // gen_ai.input/gen_ai.output are not in any spec version; some
    // instrumentations emit them on a single LLM call span, holding the one
    // input and the one output rather than a message array. Unprefixed
    // input/output come from span models in which every GenAI span carries
    // its input and output under those two names. parseMessages wraps a
    // scalar or object into a one-element list, so the value renders as the
    // span's only message.
    const input = readFirst(get, GEN_AI_INPUT_MESSAGES, GEN_AI_PROMPT, GEN_AI_INPUT, UNPREFIXED_INPUT);
    const output = readFirst(
      get,
      GEN_AI_OUTPUT_MESSAGES,
      GEN_AI_COMPLETION,
      GEN_AI_OUTPUT,
      UNPREFIXED_OUTPUT
    );
    const inputMessages = parseMessages(input.value);
    const outputMessages = parseMessages(output.value);
    const systemInstructions = parseSystemInstructions(get(GEN_AI_SYSTEM_INSTRUCTIONS));
    return inputMessages.length || outputMessages.length || systemInstructions
      ? {
          type: 'conversation',
          data: { inputMessages, outputMessages, systemInstructions },
          sources: { input: input.source, output: output.source },
        }
      : undefined;
  },
  get => {
    const tools = parseToolDefinitions(get(GEN_AI_TOOL_DEFINITIONS));
    return tools ? { type: 'tools', data: { tools } } : undefined;
  },
  get => {
    const id = asString(get(GEN_AI_TOOL_CALL_ID));
    const name = asString(get(GEN_AI_TOOL_NAME));
    const args = get(GEN_AI_TOOL_CALL_ARGUMENTS);
    const result = get(GEN_AI_TOOL_CALL_RESULT);
    // Presence, not truthiness, as in the agent builder above.
    return id !== undefined || name !== undefined || args !== undefined || result !== undefined
      ? { type: 'toolCall', data: { id, name, arguments: args, result } }
      : undefined;
  },
];

// A "GenAI section key" is a gen_ai.* key that a builder of REGISTRY reads into a section of
// its own. Only such a key makes a span a GenAI span (see classifySpan). The set is recorded
// from the builders, so it cannot name a key that no builder reads or miss a key that a
// builder gains.
//
// Each builder is run on a span that has no attributes. A key that a builder reads only after
// it found another one, such as gen_ai.data_source.id, is therefore not in the set. The
// unprefixed input and output are left out because a span of any kind may carry them.
export const GEN_AI_SECTION_KEYS: ReadonlySet<string> = (() => {
  const keys = new Set<string>();
  const recordKey: GetAttr = key => {
    if (key.startsWith(GEN_AI_KEY_PREFIX)) keys.add(key);
    return undefined;
  };
  REGISTRY.forEach(build => build(recordKey));
  return keys;
})();

/**
 * Extracts GenAI span data as a single-pass registry of section builders:
 * each builder above reads whichever keys it needs through get() (which
 * claims an attribute the moment it's read), and whatever's left unclaimed
 * afterward automatically becomes the generic "other" section. There is no
 * second, separately maintained key list to keep in sync with what each
 * builder reads.
 *
 * indicesByKey is built once, up front, mapping each key to the (ordered)
 * list of indices where it appears - a repeated gen_ai.* key is not
 * collapsed into a single entry the way a plain Map<key, value> would
 * collapse it (silently keeping only the last value and losing any earlier
 * occurrence before a builder ever saw it, with no path to "Other GenAI
 * Attributes" either, since the key would already read as claimed). get()
 * then does an O(1) map lookup plus popping the front of a short
 * (typically single-element) per-key list, rather than re-scanning the
 * whole attributes array on every call.
 */
export function extractGenAiSections(attributes: IAttributes): GenAiSection[] {
  // This builder genuinely needs every attribute (it claims keys and buckets
  // the leftovers), so entries() is the sanctioned whole-collection access.
  const entries = attributes.entries();
  const indicesByKey = new Map<string, number[]>();
  entries.forEach((a, i) => {
    const indices = indicesByKey.get(a.key);
    if (indices) indices.push(i);
    else indicesByKey.set(a.key, [i]);
  });

  const claimed = new Set<number>();
  const get: GetAttr = (key, accept) => {
    const indices = indicesByKey.get(key);
    const index = indices?.[0];
    if (index === undefined) return undefined;
    const { value } = entries[index];
    if (accept && !accept(value)) return undefined;
    indices!.shift();
    claimed.add(index);
    return value;
  };

  const sections = REGISTRY.map(build => build(get)).filter((s): s is GenAiSection => s !== undefined);

  const other = entries
    .filter((a, i) => !claimed.has(i) && a.key.startsWith(GEN_AI_KEY_PREFIX))
    .map(({ key, value }) => ({ key, value }));
  if (other.length) sections.push({ type: 'other', data: { attributes: makeAttributes(other) } });

  return sections;
}
