// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import type { IAttributes, GenAISpanKind } from '../../types/otel';
import { GEN_AI_OPERATION_NAME, GEN_AI_TOOL_NAME } from '../../constants/span-attributes';
import { GEN_AI_SECTION_KEYS } from './sections';

type SpanAttrs = { attributes: IAttributes };

const OPERATION_TO_KIND: Partial<Record<string, GenAISpanKind>> = {
  chat: 'LLM_CALL',
  text_completion: 'LLM_CALL',
  generate_content: 'LLM_CALL',
  embeddings: 'LLM_CALL',
  execute_tool: 'TOOL_CALL',
  invoke_agent: 'AGENT',
  create_agent: 'AGENT',
  invoke_workflow: 'AGENT',
  retrieval: 'RETRIEVAL',
};

/**
 * Signals that identify a span kind when gen_ai.operation.name is absent or
 * carries a value we don't recognize. Deliberately consulted *after* the
 * operation name: that attribute is the spec's own discriminator, so a
 * recognized value always wins over these heuristics.
 */
function classifyBySecondarySignals(attributes: IAttributes): GenAISpanKind | undefined {
  if (attributes.has(GEN_AI_TOOL_NAME)) return 'TOOL_CALL';
  return undefined;
}

// A span is a GenAI span only when it has a GenAI section key, because an SDK can stamp a
// marker under gen_ai.*, such as its version, on every span that it emits, plain HTTP spans
// included. A span with a GenAI section key but an unrecognized (or missing) operation name
// maps to UNKNOWN_GENAI instead of undefined.
export function classifySpan(span: SpanAttrs): GenAISpanKind | undefined {
  const { attributes } = span;
  const operation = attributes.getValue(GEN_AI_OPERATION_NAME);
  if (typeof operation === 'string') {
    return OPERATION_TO_KIND[operation] ?? classifyBySecondarySignals(attributes) ?? 'UNKNOWN_GENAI';
  }

  const secondary = classifyBySecondarySignals(attributes);
  if (secondary) return secondary;

  return attributes.keys().some(key => GEN_AI_SECTION_KEYS.has(key)) ? 'UNKNOWN_GENAI' : undefined;
}

export function isGenAISpan(span: SpanAttrs): boolean {
  return classifySpan(span) !== undefined;
}

export function isGenAITrace(spans: ReadonlyArray<SpanAttrs>): boolean {
  return spans.some(s => classifySpan(s) !== undefined);
}
