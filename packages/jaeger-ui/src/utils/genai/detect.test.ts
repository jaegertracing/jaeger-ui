// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { classifySpan, isGenAISpan, isGenAITrace } from './detect';
import type { IAttribute, IAttributes } from '../../types/otel';
import { makeAttributes } from '../../model/attributes';

function makeSpan(attrs: IAttribute[]): { attributes: IAttributes } {
  return { attributes: makeAttributes(attrs) };
}

describe('classifySpan', () => {
  it('classifies chat as LLM_CALL', () => {
    expect(classifySpan(makeSpan([{ key: 'gen_ai.operation.name', value: 'chat' }]))).toBe('LLM_CALL');
  });

  it('classifies text_completion as LLM_CALL', () => {
    expect(classifySpan(makeSpan([{ key: 'gen_ai.operation.name', value: 'text_completion' }]))).toBe(
      'LLM_CALL'
    );
  });

  it('classifies generate_content as LLM_CALL', () => {
    expect(classifySpan(makeSpan([{ key: 'gen_ai.operation.name', value: 'generate_content' }]))).toBe(
      'LLM_CALL'
    );
  });

  it('classifies embeddings as LLM_CALL', () => {
    expect(classifySpan(makeSpan([{ key: 'gen_ai.operation.name', value: 'embeddings' }]))).toBe('LLM_CALL');
  });

  it('classifies execute_tool as TOOL_CALL', () => {
    expect(classifySpan(makeSpan([{ key: 'gen_ai.operation.name', value: 'execute_tool' }]))).toBe(
      'TOOL_CALL'
    );
  });

  it('classifies invoke_agent as AGENT', () => {
    expect(classifySpan(makeSpan([{ key: 'gen_ai.operation.name', value: 'invoke_agent' }]))).toBe('AGENT');
  });

  it('classifies create_agent as AGENT', () => {
    expect(classifySpan(makeSpan([{ key: 'gen_ai.operation.name', value: 'create_agent' }]))).toBe('AGENT');
  });

  it('classifies invoke_workflow as AGENT', () => {
    expect(classifySpan(makeSpan([{ key: 'gen_ai.operation.name', value: 'invoke_workflow' }]))).toBe(
      'AGENT'
    );
  });

  it('classifies retrieval as RETRIEVAL', () => {
    expect(classifySpan(makeSpan([{ key: 'gen_ai.operation.name', value: 'retrieval' }]))).toBe('RETRIEVAL');
  });

  it('classifies realtime_inference as LLM_CALL', () => {
    expect(classifySpan(makeSpan([{ key: 'gen_ai.operation.name', value: 'realtime_inference' }]))).toBe(
      'LLM_CALL'
    );
  });

  it('classifies plan as AGENT', () => {
    expect(classifySpan(makeSpan([{ key: 'gen_ai.operation.name', value: 'plan' }]))).toBe('AGENT');
  });

  it('classifies search_memory as RETRIEVAL', () => {
    expect(classifySpan(makeSpan([{ key: 'gen_ai.operation.name', value: 'search_memory' }]))).toBe(
      'RETRIEVAL'
    );
  });

  it.each([
    'user_speech',
    'fetch_response',
    'invoke_runner',
    'create_memory',
    'update_memory',
    'upsert_memory',
    'delete_memory',
    'create_memory_store',
    'delete_memory_store',
  ])('keeps the spec operation %s, which has no matching kind, as UNKNOWN_GENAI', operation => {
    expect(classifySpan(makeSpan([{ key: 'gen_ai.operation.name', value: operation }]))).toBe(
      'UNKNOWN_GENAI'
    );
  });

  it('returns UNKNOWN_GENAI for an unrecognized gen_ai.operation.name', () => {
    expect(classifySpan(makeSpan([{ key: 'gen_ai.operation.name', value: 'some_new_op' }]))).toBe(
      'UNKNOWN_GENAI'
    );
  });

  it('returns UNKNOWN_GENAI for a span with a GenAI section key but no operation.name', () => {
    expect(classifySpan(makeSpan([{ key: 'gen_ai.system', value: 'openai' }]))).toBe('UNKNOWN_GENAI');
  });

  it.each([
    'gen_ai.provider.name',
    'gen_ai.system_instructions',
    'gen_ai.request.model',
    'gen_ai.response.model',
    'gen_ai.usage.input_tokens',
    'gen_ai.agent.name',
    'gen_ai.tool.definitions',
    'gen_ai.input',
    'gen_ai.input.messages',
    'gen_ai.output',
    'gen_ai.output.messages',
    'gen_ai.prompt',
    'gen_ai.completion',
    'gen_ai.retrieval.query.text',
    'gen_ai.memory.store.id',
  ])('returns UNKNOWN_GENAI for a span whose only gen_ai.* attribute is %s', key => {
    expect(classifySpan(makeSpan([{ key, value: 'x' }]))).toBe('UNKNOWN_GENAI');
  });

  it('returns undefined for a span that has no GenAI section key among its gen_ai.* attributes', () => {
    const span = makeSpan([
      { key: 'http.method', value: 'POST' },
      { key: 'gen_ai.sdk_version', value: '1.2.3' },
      { key: 'gen_ai.request.temperature', value: 0.2 },
      { key: 'gen_ai.output.type', value: 'json' },
      { key: 'gen_ai.agent.sdk', value: 'an-sdk' },
      { key: 'gen_ai.usage.unit', value: 'tokens' },
      { key: 'gen_ai.data_source.id', value: 'a-source' },
    ]);
    expect(classifySpan(span)).toBeUndefined();
  });

  it('returns UNKNOWN_GENAI when a marker attribute accompanies a GenAI section key', () => {
    const span = makeSpan([
      { key: 'gen_ai.sdk_version', value: '1.2.3' },
      { key: 'gen_ai.agent.name', value: 'planner' },
    ]);
    expect(classifySpan(span)).toBe('UNKNOWN_GENAI');
  });

  it('returns undefined for a span with no gen_ai.* attrs', () => {
    expect(classifySpan(makeSpan([{ key: 'http.method', value: 'GET' }]))).toBeUndefined();
  });

  it('returns undefined for a span with empty attributes', () => {
    expect(classifySpan(makeSpan([]))).toBeUndefined();
  });

  it('uses the first value of a repeated gen_ai.operation.name', () => {
    const span = makeSpan([
      { key: 'gen_ai.operation.name', value: 'chat' },
      { key: 'gen_ai.operation.name', value: 'execute_tool' },
    ]);
    expect(classifySpan(span)).toBe('LLM_CALL');
  });

  it('ignores a later string gen_ai.operation.name when the first value is not a string', () => {
    const span = makeSpan([
      { key: 'gen_ai.operation.name', value: 7 },
      { key: 'gen_ai.operation.name', value: 'chat' },
    ]);
    expect(classifySpan(span)).toBe('UNKNOWN_GENAI');
  });

  it('classifies a span without a lookup by key, which would build the index', () => {
    const failLookup = () => {
      throw new Error('classifySpan looked an attribute up by key');
    };
    const entries: IAttribute[] = [
      { key: 'http.method', value: 'GET' },
      { key: 'gen_ai.operation.name', value: 'chat' },
    ];
    const attributes: IAttributes = {
      getValue: failLookup,
      has: failLookup,
      keys: failLookup,
      entries: () => entries,
      size: entries.length,
    };
    expect(classifySpan({ attributes })).toBe('LLM_CALL');
  });

  it('classifies gen_ai.tool.name as TOOL_CALL when operation.name is absent', () => {
    expect(classifySpan(makeSpan([{ key: 'gen_ai.tool.name', value: 'get_weather' }]))).toBe('TOOL_CALL');
  });

  it('lets a recognized operation.name win over gen_ai.tool.name', () => {
    const span = makeSpan([
      { key: 'gen_ai.tool.name', value: 'get_weather' },
      { key: 'gen_ai.operation.name', value: 'chat' },
    ]);
    expect(classifySpan(span)).toBe('LLM_CALL');
  });

  it('classifies an unrecognized operation.name with gen_ai.tool.name as TOOL_CALL', () => {
    const span = makeSpan([
      { key: 'gen_ai.operation.name', value: 'some_new_op' },
      { key: 'gen_ai.tool.name', value: 'get_weather' },
    ]);
    expect(classifySpan(span)).toBe('TOOL_CALL');
  });

  it('returns UNKNOWN_GENAI for gen_ai.tool.call.id alone', () => {
    expect(classifySpan(makeSpan([{ key: 'gen_ai.tool.call.id', value: 'abc-123' }]))).toBe('UNKNOWN_GENAI');
  });

  it('returns undefined for gen_ai.data_source.id alone', () => {
    expect(classifySpan(makeSpan([{ key: 'gen_ai.data_source.id', value: 'a-source' }]))).toBeUndefined();
  });

  it.each(['input', 'output'])('returns undefined for an unprefixed %s alone', key => {
    expect(classifySpan(makeSpan([{ key, value: 'some text' }]))).toBeUndefined();
  });

  it('returns TOOL_CALL when gen_ai.tool.call.id is paired with gen_ai.tool.name', () => {
    const span = makeSpan([
      { key: 'gen_ai.tool.call.id', value: 'abc-123' },
      { key: 'gen_ai.tool.name', value: 'get_weather' },
    ]);
    expect(classifySpan(span)).toBe('TOOL_CALL');
  });

  it('returns UNKNOWN_GENAI when tool.call.id accompanies another GenAI section key', () => {
    const span = makeSpan([
      { key: 'gen_ai.tool.call.id', value: 'abc-123' },
      { key: 'gen_ai.system', value: 'openai' },
    ]);
    expect(classifySpan(span)).toBe('UNKNOWN_GENAI');
  });
});

describe('isGenAISpan', () => {
  it('returns true for a span with a GenAI section key', () => {
    expect(isGenAISpan(makeSpan([{ key: 'gen_ai.system', value: 'openai' }]))).toBe(true);
  });

  it('returns true for a span with gen_ai.operation.name', () => {
    expect(isGenAISpan(makeSpan([{ key: 'gen_ai.operation.name', value: 'chat' }]))).toBe(true);
  });

  it('returns false for a span with no gen_ai.* attribute', () => {
    expect(isGenAISpan(makeSpan([{ key: 'http.method', value: 'GET' }]))).toBe(false);
  });

  it('returns false for a span with empty attributes', () => {
    expect(isGenAISpan(makeSpan([]))).toBe(false);
  });

  it('does not match keys that merely contain "gen_ai" in the middle', () => {
    expect(isGenAISpan(makeSpan([{ key: 'custom.gen_ai.tag', value: 'x' }]))).toBe(false);
  });
});

describe('isGenAITrace', () => {
  it('returns true when at least one span is a GenAI span', () => {
    const spans = [
      makeSpan([{ key: 'http.method', value: 'GET' }]),
      makeSpan([{ key: 'gen_ai.operation.name', value: 'chat' }]),
    ];
    expect(isGenAITrace(spans)).toBe(true);
  });

  it('returns false when no span is a GenAI span', () => {
    const spans = [
      makeSpan([{ key: 'http.method', value: 'GET' }]),
      makeSpan([{ key: 'db.system', value: 'postgresql' }]),
    ];
    expect(isGenAITrace(spans)).toBe(false);
  });

  it('returns false for an empty span list', () => {
    expect(isGenAITrace([])).toBe(false);
  });
});
