// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import type { IAttributes, GenAISpanKind } from '../../types/otel';
import { GEN_AI_OPERATION_NAME, GEN_AI_TOOL_NAME } from './attributes';
import { GEN_AI_SECTION_KEYS } from './sections';

type SpanAttrs = { attributes: IAttributes };

// Values of gen_ai.operation.name from the OpenTelemetry GenAI semantic conventions. The other values
// in the spec (user_speech, fetch_response, invoke_runner and the memory write and store operations)
// have no matching kind here, so those spans stay UNKNOWN_GENAI.
const OPERATION_TO_KIND: Partial<Record<string, GenAISpanKind>> = {
  chat: 'LLM_CALL',
  text_completion: 'LLM_CALL',
  generate_content: 'LLM_CALL',
  embeddings: 'LLM_CALL',
  realtime_inference: 'LLM_CALL',
  execute_tool: 'TOOL_CALL',
  invoke_agent: 'AGENT',
  create_agent: 'AGENT',
  invoke_workflow: 'AGENT',
  plan: 'AGENT',
  retrieval: 'RETRIEVAL',
  search_memory: 'RETRIEVAL',
};

// A span is a GenAI span only when it has a GenAI section key, because an SDK can stamp a
// marker under gen_ai.*, such as its version, on every span that it emits, plain HTTP spans
// included. A span with a GenAI section key but an unrecognized (or missing) operation name
// maps to UNKNOWN_GENAI instead of undefined.
//
// This function runs for every span while a trace loads, so it does not call getValue(),
// has() or keys(): the first call to any of them builds an index that the attributes keep, and
// the trace would hold one index per span. It reads entries() in one pass instead. For a
// repeated key the first value wins, as in getValue().
export function classifySpan(span: SpanAttrs): GenAISpanKind | undefined {
  let operation: unknown;
  let hasOperationName = false;
  let hasToolName = false;
  let hasSectionKey = false;
  for (const { key, value } of span.attributes.entries()) {
    if (key === GEN_AI_OPERATION_NAME) {
      if (!hasOperationName) operation = value;
      hasOperationName = true;
    } else if (key === GEN_AI_TOOL_NAME) {
      hasToolName = true;
    }
    if (GEN_AI_SECTION_KEYS.has(key)) hasSectionKey = true;
  }

  // The operation name is the discriminator of the specification, so a recognized value
  // wins over the tool name, which identifies the kind only when the operation name is
  // absent or not recognized.
  if (typeof operation === 'string') {
    return OPERATION_TO_KIND[operation] ?? (hasToolName ? 'TOOL_CALL' : 'UNKNOWN_GENAI');
  }
  if (hasToolName) return 'TOOL_CALL';
  return hasSectionKey ? 'UNKNOWN_GENAI' : undefined;
}

export function isGenAISpan(span: SpanAttrs): boolean {
  return classifySpan(span) !== undefined;
}

export function isGenAITrace(spans: ReadonlyArray<SpanAttrs>): boolean {
  return spans.some(s => classifySpan(s) !== undefined);
}
