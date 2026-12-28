// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import {
  extractGenAiSections,
  formatTokenCount,
  getGenAiTokenTotals,
  tryParseJson,
  deepParseJson,
  parseToolDefinitions,
  GenAiSection,
  GEN_AI_SECTION_KEYS,
} from './sections';
import type { IAttribute, IAttributes, AttributeValue } from '../../types/otel';
import { makeAttributes } from '../../model/attributes';

function attrs(pairs: Record<string, unknown>): IAttributes {
  return makeAttributes(Object.entries(pairs).map(([key, value]) => ({ key, value }) as IAttribute));
}

type SectionDataMap = { [S in GenAiSection as S['type']]: S['data'] };

// These tests assert role and text; the parts array is asserted where parts are the point.
function roleAndText(messages: { role: unknown; content: string }[] | undefined) {
  return (messages ?? []).map(({ role, content }) => ({ role, content }));
}

function conversationSources(sections: GenAiSection[]) {
  const found = sections.find(s => s.type === 'conversation');
  return found && 'sources' in found ? found.sources : undefined;
}

function tokenUsage(sections: GenAiSection[]) {
  const counts = section(sections, 'tokens');
  return counts && Object.fromEntries(counts.map(({ field, count }) => [field, count]));
}

function tokenSources(sections: GenAiSection[]) {
  const counts = section(sections, 'tokens');
  return counts && Object.fromEntries(counts.filter(c => c.source).map(c => [c.field, c.source]));
}

function section<T extends keyof SectionDataMap>(
  sections: GenAiSection[],
  type: T
): SectionDataMap[T] | undefined {
  return sections.find(s => s.type === type)?.data as SectionDataMap[T] | undefined;
}

describe('extractGenAiSections', () => {
  describe('agent section', () => {
    it('extracts all four gen_ai.agent.* fields', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.agent.id': 'asst_5j66UpCpwteGg4YSxUnt7lPY',
          'gen_ai.agent.name': 'Math Tutor',
          'gen_ai.agent.version': '1.0.0',
          'gen_ai.agent.description': 'Helps with math problems',
        })
      );
      expect(section(sections, 'agent')).toEqual({
        id: 'asst_5j66UpCpwteGg4YSxUnt7lPY',
        name: 'Math Tutor',
        version: '1.0.0',
        description: 'Helps with math problems',
      });
    });

    it('extracts an agent section from gen_ai.agent.name alone', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.agent.name': 'Math Tutor' }));
      expect(section(sections, 'agent')).toEqual({
        id: undefined,
        name: 'Math Tutor',
        version: undefined,
        description: undefined,
      });
    });

    it('produces no agent section when no gen_ai.agent.* attribute is present', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.provider.name': 'openai' }));
      expect(section(sections, 'agent')).toBeUndefined();
    });

    it('excludes claimed gen_ai.agent.* attributes from the other section', () => {
      const sections = extractGenAiSections(
        attrs({ 'gen_ai.agent.name': 'Math Tutor', 'gen_ai.conversation.id': 'conv-1' })
      );
      expect(section(sections, 'other')?.attributes.entries()).toEqual([
        { key: 'gen_ai.conversation.id', value: 'conv-1' },
      ]);
    });

    it('still produces an agent section for a legitimate empty-string field, instead of silently dropping it', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.agent.name': '' }));
      expect(section(sections, 'agent')).toEqual({
        id: undefined,
        name: '',
        version: undefined,
        description: undefined,
      });
      expect(section(sections, 'other')).toBeUndefined();
    });
  });

  describe('meta section (provider/model)', () => {
    it('prefers current provider attribute names over deprecated one when they disagree', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.provider.name': 'openai',
          'gen_ai.system': 'anthropic',
          'gen_ai.response.model': 'gpt-4o',
        })
      );
      expect(section(sections, 'meta')).toEqual({ provider: 'openai', model: 'gpt-4o' });
    });

    it('falls back to deprecated attribute names when current ones are absent', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.system': 'anthropic',
          'gen_ai.request.model': 'claude-3-opus',
        })
      );
      expect(section(sections, 'meta')).toEqual({ provider: 'anthropic', model: 'claude-3-opus' });
    });

    it('stringifies a non-string, non-null model attribute value', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.request.model': 12345 }));
      expect(section(sections, 'meta')?.model).toBe('12345');
    });

    it('shows both request and response model when they differ, since they record different things per spec', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.request.model': 'gpt-4',
          'gen_ai.response.model': 'gpt-4-0613',
        })
      );
      expect(section(sections, 'meta')?.model).toBe('gpt-4-0613 (requested: gpt-4)');
    });

    it('shows a single model value when request and response model agree', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.request.model': 'gpt-4o',
          'gen_ai.response.model': 'gpt-4o',
        })
      );
      expect(section(sections, 'meta')?.model).toBe('gpt-4o');
    });

    it('produces no meta section when neither provider nor model is present', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.usage.input_tokens': 1 }));
      expect(section(sections, 'meta')).toBeUndefined();
    });
  });

  describe('tokens section', () => {
    it('extracts every token count the conventions define, totals and per-modality alike', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.usage.input_tokens': 100,
          'gen_ai.usage.output_tokens': 50,
          'gen_ai.usage.reasoning.output_tokens': 30,
          'gen_ai.usage.cache_read.input_tokens': 80,
          'gen_ai.usage.cache_write.input_tokens': 20,
          'gen_ai.usage.text.input_tokens': 60,
          'gen_ai.usage.image.input_tokens': 25,
          'gen_ai.usage.audio.input_tokens': 15,
          'gen_ai.usage.text.output_tokens': 40,
          'gen_ai.usage.image.output_tokens': 6,
          'gen_ai.usage.audio.output_tokens': 4,
          'gen_ai.usage.text.cache_read.input_tokens': 50,
          'gen_ai.usage.image.cache_read.input_tokens': 20,
          'gen_ai.usage.audio.cache_read.input_tokens': 10,
        })
      );
      expect(tokenUsage(sections)).toEqual({
        inputTokens: 100,
        outputTokens: 50,
        reasoningOutputTokens: 30,
        cacheReadInputTokens: 80,
        cacheWriteInputTokens: 20,
        textInputTokens: 60,
        imageInputTokens: 25,
        audioInputTokens: 15,
        textOutputTokens: 40,
        imageOutputTokens: 6,
        audioOutputTokens: 4,
        textCacheReadInputTokens: 50,
        imageCacheReadInputTokens: 20,
        audioCacheReadInputTokens: 10,
      });
      // Nothing about token usage is left to the overflow section.
      expect(section(sections, 'other')).toBeUndefined();
    });

    it('parses numeric-string token counts, and ignores non-numeric strings', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.usage.input_tokens': '100',
          'gen_ai.usage.output_tokens': 'not a number',
        })
      );
      expect(tokenUsage(sections)?.inputTokens).toBe(100);
      expect(tokenUsage(sections)?.outputTokens).toBeUndefined();
    });

    it('handles zero-value token counts correctly, not treating them as missing', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.usage.input_tokens': 0,
          'gen_ai.usage.cache_read.input_tokens': 0,
        })
      );
      expect(tokenUsage(sections)?.inputTokens).toBe(0);
      expect(tokenUsage(sections)?.cacheReadInputTokens).toBe(0);
    });

    it('lists the counts in the declared order, each with its label and its fallback name', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.usage.reasoning.output_tokens': 30,
          'gen_ai.usage.completion_tokens': 50,
          'gen_ai.usage.input_tokens': 100,
        })
      );
      expect(section(sections, 'tokens')).toEqual([
        { field: 'inputTokens', label: 'Input', count: 100 },
        {
          field: 'outputTokens',
          label: 'Output',
          count: 50,
          source: { key: 'gen_ai.usage.completion_tokens', spec: 'gen_ai.usage.output_tokens' },
        },
        { field: 'reasoningOutputTokens', label: 'Reasoning', count: 30 },
      ]);
    });

    it('produces no tokens section when no usage attributes are present', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.provider.name': 'openai' }));
      expect(section(sections, 'tokens')).toBeUndefined();
    });

    it('falls back to the deprecated token count names', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.usage.prompt_tokens': 100,
          'gen_ai.usage.completion_tokens': 50,
          'gen_ai.usage.cache_creation.input_tokens': 20,
        })
      );
      expect(tokenUsage(sections)).toEqual({
        inputTokens: 100,
        outputTokens: 50,
        cacheWriteInputTokens: 20,
      });
      expect(section(sections, 'other')).toBeUndefined();
    });

    it.each([
      ['inputTokens', 'gen_ai.usage.input_tokens', 'gen_ai.usage.prompt_tokens'],
      ['outputTokens', 'gen_ai.usage.output_tokens', 'gen_ai.usage.completion_tokens'],
      [
        'cacheWriteInputTokens',
        'gen_ai.usage.cache_write.input_tokens',
        'gen_ai.usage.cache_creation.input_tokens',
      ],
    ] as const)(
      'leaves %s read from the current name, with the deprecated name unclaimed',
      (field, current, deprecated) => {
        const sections = extractGenAiSections(attrs({ [current]: 100, [deprecated]: 7 }));
        expect(tokenUsage(sections)?.[field]).toBe(100);
        expect(section(sections, 'other')?.attributes.entries()).toEqual([{ key: deprecated, value: 7 }]);
      }
    );

    it('records the attribute a count was read from when it is not the spec name', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.usage.input_tokens': 100,
          'gen_ai.usage.completion_tokens': 50,
          'gen_ai.usage.cache_creation.input_tokens': 20,
        })
      );
      expect(tokenSources(sections)).toEqual({
        outputTokens: { key: 'gen_ai.usage.completion_tokens', spec: 'gen_ai.usage.output_tokens' },
        cacheWriteInputTokens: {
          key: 'gen_ai.usage.cache_creation.input_tokens',
          spec: 'gen_ai.usage.cache_write.input_tokens',
        },
      });
    });
  });

  describe('conversation section - messages', () => {
    it('parses input/output messages from the spec-defined {role, parts} shape', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.input.messages': [
            { role: 'system', parts: [{ type: 'text', content: 'You are helpful.' }] },
            { role: 'user', parts: [{ type: 'text', content: 'Hi' }] },
          ],
        })
      );
      expect(roleAndText(section(sections, 'conversation')?.inputMessages)).toEqual([
        { role: 'system', content: 'You are helpful.' },
        { role: 'user', content: 'Hi' },
      ]);
    });

    it('parses input/output messages given as JSON-encoded strings', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.output.messages': JSON.stringify([
            { role: 'assistant', parts: [{ type: 'text', content: 'Hello!' }] },
          ]),
        })
      );
      expect(roleAndText(section(sections, 'conversation')?.outputMessages)).toEqual([
        { role: 'assistant', content: 'Hello!' },
      ]);
    });

    it('joins multiple parts within one message with a blank line', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.input.messages': [
            {
              role: 'assistant',
              parts: [
                { type: 'text', content: 'Let me check that.' },
                { type: 'reasoning', content: 'The user wants X, so I should call Y.' },
              ],
            },
          ],
        })
      );
      expect(section(sections, 'conversation')?.inputMessages[0].content).toBe(
        'Let me check that.\n\nThe user wants X, so I should call Y.'
      );
    });

    it('marks a reasoning part as reasoning, without changing the joined message content', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.output.messages': [
            {
              role: 'assistant',
              parts: [
                { type: 'reasoning', content: 'The user asks how many regions Ethiopia has.' },
                { type: 'tool_call', id: 'c9', name: 'list_regions', arguments: {} },
              ],
            },
          ],
        })
      );
      const message = section(sections, 'conversation')?.outputMessages[0];
      // The flag is what lets a view tell the model's thinking from its reply; the joined
      // content (Copy, previews) keeps reading exactly as the parts' text, flag or not.
      expect(message?.parts[0].reasoning).toBe(true);
      expect(message?.parts[1].reasoning).toBeUndefined();
      expect(message?.content).toBe('The user asks how many regions Ethiopia has.\n\n→ list_regions({})');
    });

    it('does not read a reasoning part that looks like a media link as an attachment', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.output.messages': [
            {
              role: 'assistant',
              parts: [{ type: 'reasoning', content: 'https://example.com/photo.png' }],
            },
          ],
        })
      );
      const part = section(sections, 'conversation')?.outputMessages[0].parts[0];
      expect(part?.reasoning).toBe(true);
      expect(part?.media).toBeUndefined();
      expect(part?.text).toBe('https://example.com/photo.png');
    });

    it('renders a tool_call part as a compact function-call string', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.output.messages': [
            {
              role: 'assistant',
              parts: [{ type: 'tool_call', id: 'call_1', name: 'get_weather', arguments: { city: 'Paris' } }],
            },
          ],
        })
      );
      expect(section(sections, 'conversation')?.outputMessages[0].content).toBe(
        '→ get_weather({"city":"Paris"})'
      );
    });

    it('renders a tool_call_response part with a plain-string response unquoted', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.input.messages': [
            { role: 'tool', parts: [{ type: 'tool_call_response', id: 'call_1', response: 'rainy, 57°F' }] },
          ],
        })
      );
      expect(section(sections, 'conversation')?.inputMessages[0].content).toBe('← rainy, 57°F');
    });

    it('renders a tool_call_response part with a JSON-encoded string response parsed, not double-encoded', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.input.messages': [
            {
              role: 'tool',
              parts: [{ type: 'tool_call_response', id: 'call_1', response: JSON.stringify({ tempF: 57 }) }],
            },
          ],
        })
      );
      expect(section(sections, 'conversation')?.inputMessages[0].content).toBe('← {"tempF":57}');
    });

    it('shows a uri part whose scheme no browser can fetch, rather than hiding it', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.input.messages': [
            { role: 'user', parts: [{ type: 'uri', modality: 'image', uri: 'gs://bucket/photo.png' }] },
          ],
        })
      );
      // detectMediaType will decline this, so it renders as text - which is the whole
      // value, and more than the reader had when it read "[image attached]".
      expect(section(sections, 'conversation')?.inputMessages[0].content).toBe('gs://bucket/photo.png');
    });

    it('shows a uri part as its URI, so a media view can offer to render it', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.output.messages': [
            {
              role: 'assistant',
              parts: [
                {
                  type: 'uri',
                  modality: 'image',
                  mime_type: 'image/png',
                  uri: 'https://example.com/chart.png',
                },
              ],
            },
          ],
        })
      );
      expect(section(sections, 'conversation')?.outputMessages[0].content).toBe(
        'https://example.com/chart.png'
      );
    });

    it('believes the modality a uri part declares, even when its URL names no type', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.output.messages': [
            {
              role: 'assistant',
              parts: [{ type: 'uri', modality: 'image', uri: 'https://example.com/render?id=5' }],
            },
          ],
        })
      );
      expect(section(sections, 'conversation')?.outputMessages[0].parts).toEqual([
        {
          text: 'https://example.com/render?id=5',
          media: { src: 'https://example.com/render?id=5', type: 'image' },
        },
      ]);
    });

    it("takes a uri part's mime_type over its modality", () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.output.messages': [
            {
              role: 'assistant',
              parts: [
                {
                  type: 'uri',
                  modality: 'image',
                  mime_type: 'audio/mpeg',
                  uri: 'https://example.com/clip',
                },
              ],
            },
          ],
        })
      );
      expect(section(sections, 'conversation')?.outputMessages[0].parts[0].media?.type).toBe('audio');
    });

    it('reads the URL of a uri part that declares nothing renderable', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.output.messages': [
            {
              role: 'assistant',
              parts: [
                { type: 'uri', modality: 'unknown', uri: 'https://example.com/chart.png' },
                { type: 'uri', modality: 'unknown', uri: 'https://example.com/report' },
              ],
            },
          ],
        })
      );
      const parts = section(sections, 'conversation')?.outputMessages[0].parts;
      expect(parts?.[0].media?.type).toBe('image');
      // Nothing says it is media and nothing about the URL suggests it, so no view offers
      // to render it and the reader still gets the link.
      expect(parts?.[1]).toEqual({ text: 'https://example.com/report' });
    });

    it('shows a uri part among text parts too, not only when it stands alone', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.output.messages': [
            {
              role: 'assistant',
              parts: [
                { type: 'text', content: 'Here is the chart you asked for:' },
                { type: 'uri', modality: 'image', uri: 'https://example.com/chart.png' },
              ],
            },
          ],
        })
      );
      expect(section(sections, 'conversation')?.outputMessages[0].content).toBe(
        'Here is the chart you asked for:\n\nhttps://example.com/chart.png'
      );
    });

    it('names an attachment by whatever type it carries, and by neither when it has none', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.output.messages': [
            {
              role: 'assistant',
              parts: [
                // mime_type is the more precise of the two, so it wins over the modality.
                { type: 'file', modality: 'image', mime_type: 'image/png', file_id: 'f1' },
                // A part naming neither is still described by what it is.
                { type: 'file', file_id: 'f2' },
                { type: 'blob', content: 'iVBORw0KGgo=' },
              ],
            },
          ],
        })
      );
      expect(section(sections, 'conversation')?.outputMessages[0].parts.map(part => part.text)).toEqual([
        'image/png file f1',
        'file f2',
        'attachment, 8 B',
      ]);
    });

    it('shows a file part as its file_id, the reference a provider API takes', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.output.messages': [
            { role: 'assistant', parts: [{ type: 'file', modality: 'image', file_id: 'file_abc123' }] },
          ],
        })
      );
      expect(section(sections, 'conversation')?.outputMessages[0].content).toBe('image file file_abc123');
    });

    it('gives a blob part a data URI to render from, and text that describes it', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.output.messages': [
            {
              role: 'assistant',
              parts: [{ type: 'blob', modality: 'image', mime_type: 'image/png', content: 'iVBORw0KGgo=' }],
            },
          ],
        })
      );
      expect(section(sections, 'conversation')?.outputMessages[0].parts).toEqual([
        {
          text: 'image/png attachment, 8 B',
          media: { src: 'data:image/png;base64,iVBORw0KGgo=', type: 'image' },
        },
      ]);
    });

    it('keeps a blob and the text sharing its message as separate parts', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.output.messages': [
            {
              role: 'assistant',
              parts: [
                { type: 'text', content: 'Here is the chart you asked for:' },
                { type: 'blob', modality: 'image', mime_type: 'image/png', content: 'iVBORw0KGgo=' },
              ],
            },
          ],
        })
      );
      // Both survive: the text is not lost to the attachment, and the attachment still
      // has somewhere to render from.
      expect(section(sections, 'conversation')?.outputMessages[0].parts).toEqual([
        { text: 'Here is the chart you asked for:' },
        {
          text: 'image/png attachment, 8 B',
          media: { src: 'data:image/png;base64,iVBORw0KGgo=', type: 'image' },
        },
      ]);
    });

    it('summarizes a blob with no mime type by its modality and size', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.output.messages': [
            { role: 'assistant', parts: [{ type: 'blob', modality: 'image', content: 'iVBORw0KGgo=' }] },
          ],
        })
      );
      // No mime_type means no data: URI to build, and "image" alone does not name a type.
      expect(section(sections, 'conversation')?.outputMessages[0].content).toBe('image attachment, 8 B');
    });

    it('summarizes a blob sharing a message with text, rather than burying the text in base64', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.output.messages': [
            {
              role: 'assistant',
              parts: [
                { type: 'text', content: 'Here is the chart you asked for:' },
                { type: 'blob', modality: 'image', mime_type: 'image/png', content: 'a'.repeat(60000) },
              ],
            },
          ],
        })
      );
      expect(section(sections, 'conversation')?.outputMessages[0].content).toBe(
        'Here is the chart you asked for:\n\nimage/png attachment, 44 KB'
      );
    });

    it('falls back to a JSON dump for unrecognized/future part types', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.input.messages': [{ role: 'user', parts: [{ type: 'some_future_part', foo: 'bar' }] }],
        })
      );
      expect(section(sections, 'conversation')?.inputMessages[0].content).toContain('some_future_part');
    });

    it('renders a server_tool_call_response part with its response value', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.output.messages': [
            {
              role: 'assistant',
              parts: [{ type: 'server_tool_call_response', server_tool_call_response: { status: 'ok' } }],
            },
          ],
        })
      );
      expect(section(sections, 'conversation')?.outputMessages[0].content).toBe('← {"status":"ok"}');
    });

    it('renders a tool_call part with no arguments as an empty call rather than "(undefined)"', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.output.messages': [{ role: 'assistant', parts: [{ type: 'tool_call', name: 'ping' }] }],
        })
      );
      expect(section(sections, 'conversation')?.outputMessages[0].content).toBe('→ ping({})');
    });

    it('parses string-encoded tool_call arguments instead of double-encoding them', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.output.messages': [
            {
              role: 'assistant',
              parts: [
                { type: 'tool_call', name: 'get_weather', arguments: JSON.stringify({ city: 'Paris' }) },
              ],
            },
          ],
        })
      );
      expect(section(sections, 'conversation')?.outputMessages[0].content).toBe(
        '→ get_weather({"city":"Paris"})'
      );
    });

    it('falls back to the raw string when tool_call arguments are a non-JSON string', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.output.messages': [
            { role: 'assistant', parts: [{ type: 'tool_call', name: 'get_weather', arguments: 'Paris' }] },
          ],
        })
      );
      expect(section(sections, 'conversation')?.outputMessages[0].content).toBe('→ get_weather(Paris)');
    });

    it('falls back to the raw string when tool_call arguments look like JSON but fail to parse', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.output.messages': [
            {
              role: 'assistant',
              parts: [{ type: 'tool_call', name: 'get_weather', arguments: '{not valid json' }],
            },
          ],
        })
      );
      expect(section(sections, 'conversation')?.outputMessages[0].content).toBe(
        '→ get_weather({not valid json)'
      );
    });

    it('reads server_tool_call args from the server_tool_call field, not arguments (per the OTel spec, this differs from tool_call by design)', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.output.messages': [
            {
              role: 'assistant',
              parts: [
                {
                  type: 'server_tool_call',
                  name: 'web_search',
                  server_tool_call: { query: 'weather in Paris' },
                },
              ],
            },
          ],
        })
      );
      expect(section(sections, 'conversation')?.outputMessages[0].content).toBe(
        '→ web_search({"query":"weather in Paris"})'
      );
    });

    it('falls back to String() instead of throwing when tool_call arguments are circular and cannot be JSON.stringify-d', () => {
      const circularArgs: Record<string, unknown> = {};
      circularArgs.self = circularArgs;
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.output.messages': [
            {
              role: 'assistant',
              parts: [{ type: 'tool_call', name: 'get_weather', arguments: circularArgs }],
            },
          ],
        })
      );
      expect(section(sections, 'conversation')?.outputMessages[0].content).toBe(
        `→ get_weather(${String(circularArgs)})`
      );
    });

    it('drops an unrecognized role to undefined instead of trusting an arbitrary string', () => {
      const sections = extractGenAiSections(
        attrs({ 'gen_ai.input.messages': [{ role: 'developer', parts: [{ type: 'text', content: 'hi' }] }] })
      );
      expect(section(sections, 'conversation')?.inputMessages[0].role).toBeUndefined();
    });

    it('treats a non-object entry in a messages array as a roleless message', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.input.messages': ['just a string entry'] }));
      expect(roleAndText(section(sections, 'conversation')?.inputMessages)).toEqual([
        { role: undefined, content: 'just a string entry' },
      ]);
    });

    it('handles a single already-parsed message object that is not array-wrapped, instead of silently dropping it', () => {
      const sections = extractGenAiSections(
        attrs({ 'gen_ai.input.messages': { role: 'user', parts: [{ type: 'text', content: 'Hi' }] } })
      );
      expect(roleAndText(section(sections, 'conversation')?.inputMessages)).toEqual([
        { role: 'user', content: 'Hi' },
      ]);
    });

    it('falls back to deprecated prompt/completion when input/output messages are absent', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.prompt': JSON.stringify([{ role: 'user', content: 'legacy prompt' }]),
          'gen_ai.completion': JSON.stringify([{ role: 'assistant', content: 'legacy completion' }]),
        })
      );
      expect(roleAndText(section(sections, 'conversation')?.inputMessages)).toEqual([
        { role: 'user', content: 'legacy prompt' },
      ]);
      expect(roleAndText(section(sections, 'conversation')?.outputMessages)).toEqual([
        { role: 'assistant', content: 'legacy completion' },
      ]);
    });

    it('falls back to bare gen_ai.input/gen_ai.output, rendering each as a single message', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.input': 'What is the capital of France?',
          'gen_ai.output': { role: 'assistant', content: 'Paris.' },
        })
      );
      expect(roleAndText(section(sections, 'conversation')?.inputMessages)).toEqual([
        { role: undefined, content: 'What is the capital of France?' },
      ]);
      expect(roleAndText(section(sections, 'conversation')?.outputMessages)).toEqual([
        { role: 'assistant', content: 'Paris.' },
      ]);
    });

    it('leaves a bare gen_ai.input unclaimed when gen_ai.input.messages is present', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.input.messages': [{ role: 'user', parts: [{ type: 'text', content: 'current' }] }],
          'gen_ai.input': 'stale',
        })
      );
      expect(roleAndText(section(sections, 'conversation')?.inputMessages)).toEqual([
        { role: 'user', content: 'current' },
      ]);
      expect(section(sections, 'other')?.attributes.entries()).toEqual([
        { key: 'gen_ai.input', value: 'stale' },
      ]);
    });

    it('falls back to unprefixed input/output, rendering each as a single message', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.operation.name': 'chat',
          input: 'What is the capital of France?',
          output: { role: 'assistant', content: 'Paris.' },
        })
      );
      expect(roleAndText(section(sections, 'conversation')?.inputMessages)).toEqual([
        { role: undefined, content: 'What is the capital of France?' },
      ]);
      expect(roleAndText(section(sections, 'conversation')?.outputMessages)).toEqual([
        { role: 'assistant', content: 'Paris.' },
      ]);
    });

    it.each([
      ['inputMessages', 'gen_ai.input', 'input'],
      ['outputMessages', 'gen_ai.output', 'output'],
    ] as const)('shows %s from the gen_ai.* name rather than the unprefixed one', (side, prefixed, bare) => {
      const sections = extractGenAiSections(attrs({ [prefixed]: 'current', [bare]: 'stale' }));
      expect(section(sections, 'conversation')?.[side].map(m => m.content)).toEqual(['current']);
    });

    it('records the attribute each side was read from when it is not the spec name', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.input.messages': [{ role: 'user', parts: [{ type: 'text', content: 'Hi' }] }],
          output: 'Hello.',
        })
      );
      expect(conversationSources(sections)).toEqual({
        input: undefined,
        output: { key: 'output', spec: 'gen_ai.output.messages' },
      });
    });

    it('treats an unparseable message string as a single roleless message', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.input.messages': 'not json' }));
      expect(roleAndText(section(sections, 'conversation')?.inputMessages)).toEqual([
        { role: undefined, content: 'not json' },
      ]);
    });

    it('stringifies non-string content on the deprecated flat {role, content} shape', () => {
      const sections = extractGenAiSections(
        attrs({ 'gen_ai.input.messages': [{ role: 'user', content: { foo: 'a', bar: 'b' } }] })
      );
      const message = section(sections, 'conversation')?.inputMessages[0];
      expect(message?.role).toBe('user');
      expect(message?.content).toContain('foo');
    });

    it('produces no conversation section when there are no messages or system instructions', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.usage.input_tokens': 1 }));
      expect(section(sections, 'conversation')).toBeUndefined();
    });
  });

  describe('conversation section - system instructions', () => {
    it('parses system instructions from the spec-defined array of {type, content} parts', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.system_instructions': [
            { type: 'text', content: 'You are a helpful assistant.' },
            { type: 'text', content: 'Always answer in French.' },
          ],
        })
      );
      expect(section(sections, 'conversation')?.systemInstructions).toBe(
        'You are a helpful assistant.\n\nAlways answer in French.'
      );
    });

    it('parses system instructions given as a JSON-encoded string of the same array format', () => {
      const sections = extractGenAiSections(
        attrs({ 'gen_ai.system_instructions': JSON.stringify([{ type: 'text', content: 'Be concise.' }]) })
      );
      expect(section(sections, 'conversation')?.systemInstructions).toBe('Be concise.');
    });

    it('handles a single system-instruction part object that is not array-wrapped, instead of silently dropping it', () => {
      const sections = extractGenAiSections(
        attrs({ 'gen_ai.system_instructions': { type: 'text', content: 'Be concise.' } })
      );
      expect(section(sections, 'conversation')?.systemInstructions).toBe('Be concise.');
    });

    it('falls back to the raw string for system instructions that are not JSON', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.system_instructions': 'Be concise.' }));
      expect(section(sections, 'conversation')?.systemInstructions).toBe('Be concise.');
    });

    it("falls back to String() instead of throwing when a system-instruction part's content is circular and cannot be JSON.stringify-d", () => {
      const circularContent: Record<string, unknown> = {};
      circularContent.self = circularContent;
      const sections = extractGenAiSections(
        attrs({ 'gen_ai.system_instructions': [{ type: 'text', content: circularContent }] })
      );
      expect(section(sections, 'conversation')?.systemInstructions).toBe(String(circularContent));
    });
  });

  describe('retrieval section', () => {
    it('extracts query, top_k, data source and documents from the langchain reference scenario shape', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.operation.name': 'retrieval',
          'gen_ai.data_source.id': 'weather-knowledge-base',
          'gen_ai.retrieval.query.text': 'What is the weather in Seattle?',
          'gen_ai.retrieval.top_k': 3,
          'gen_ai.retrieval.documents': JSON.stringify([
            { content: 'Seattle weather is rainy and cool.', source_id: 'weather-knowledge-base' },
          ]),
        })
      );
      expect(section(sections, 'retrieval')).toEqual({
        queryText: 'What is the weather in Seattle?',
        topK: 3,
        dataSourceId: 'weather-knowledge-base',
        documents: [
          { content: 'Seattle weather is rainy and cool.', rest: { source_id: 'weather-knowledge-base' } },
        ],
      });
    });

    it('accepts documents already parsed into an array, and keeps an unrecognized field (e.g. score) reachable', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.retrieval.documents': [
            { content: 'first doc', score: 0.92 },
            { content: 'second doc', score: 0.81 },
          ],
        })
      );
      expect(section(sections, 'retrieval')?.documents).toEqual([
        { content: 'first doc', rest: { score: 0.92 } },
        { content: 'second doc', rest: { score: 0.81 } },
      ]);
    });

    it('wraps a single, non-array-wrapped document object instead of dropping it', () => {
      const sections = extractGenAiSections(
        attrs({ 'gen_ai.retrieval.documents': { content: 'lone document' } })
      );
      expect(section(sections, 'retrieval')?.documents).toEqual([{ content: 'lone document', rest: {} }]);
    });

    it('falls back to the raw string as content when a document is not valid JSON', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.retrieval.documents': 'not json' }));
      expect(section(sections, 'retrieval')?.documents).toEqual([{ content: 'not json', rest: {} }]);
    });

    it('treats a JSON-encoded "[]" documents string as an empty documents list', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.retrieval.documents': '[]' }));
      expect(section(sections, 'retrieval')?.documents).toEqual([]);
    });

    it('produces a retrieval section from the query text alone, leaving documents undefined', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.retrieval.query.text': 'find docs' }));
      expect(section(sections, 'retrieval')).toEqual({
        queryText: 'find docs',
        topK: undefined,
        dataSourceId: undefined,
        documents: undefined,
      });
    });

    it('leaves an unparseable top_k unclaimed so it shows in the other section', () => {
      const sections = extractGenAiSections(
        attrs({ 'gen_ai.retrieval.query.text': 'q', 'gen_ai.retrieval.top_k': 'all' })
      );
      expect(section(sections, 'retrieval')?.topK).toBeUndefined();
      expect(section(sections, 'other')?.attributes.entries()).toEqual([
        { key: 'gen_ai.retrieval.top_k', value: 'all' },
      ]);
    });

    it('treats a document with null content like one with no content', () => {
      const sections = extractGenAiSections(
        attrs({ 'gen_ai.retrieval.documents': JSON.stringify([{ content: null, score: 0.5 }]) })
      );
      expect(section(sections, 'retrieval')?.documents).toEqual([{ content: '', rest: { score: 0.5 } }]);
    });

    it('builds a retrieval section for an explicitly empty documents array, distinct from no attribute at all (#4437)', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.retrieval.documents': [] }));
      expect(section(sections, 'retrieval')).toEqual({
        queryText: undefined,
        topK: undefined,
        dataSourceId: undefined,
        documents: [],
      });
    });

    it('excludes claimed gen_ai.retrieval.*/gen_ai.data_source.id attributes from the other section', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.retrieval.query.text': 'q',
          'gen_ai.retrieval.top_k': 3,
          'gen_ai.data_source.id': 'kb-1',
          'gen_ai.retrieval.documents': [{ content: 'doc' }],
        })
      );
      expect(section(sections, 'other')).toBeUndefined();
    });

    it('leaves gen_ai.data_source.id alone in the other section on a span with no retrieval attribute', () => {
      const sections = extractGenAiSections(
        attrs({ 'gen_ai.operation.name': 'invoke_agent', 'gen_ai.data_source.id': 'kb-1' })
      );
      expect(section(sections, 'retrieval')).toBeUndefined();
      expect(section(sections, 'other')?.attributes.entries()).toEqual([
        { key: 'gen_ai.data_source.id', value: 'kb-1' },
      ]);
    });

    it('treats a "null" documents string like an absent attribute', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.retrieval.documents': 'null' }));
      expect(section(sections, 'retrieval')).toBeUndefined();
      expect(section(sections, 'other')?.attributes.entries()).toEqual([
        { key: 'gen_ai.retrieval.documents', value: 'null' },
      ]);
    });

    it('produces no retrieval section when no retrieval attributes are present', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.provider.name': 'openai' }));
      expect(section(sections, 'retrieval')).toBeUndefined();
    });
  });

  describe('memory section', () => {
    it('extracts store, query, record count and records from the google-adk reference scenario shape', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.operation.name': 'search_memory',
          'gen_ai.memory.store.id': 'memory-store-1',
          'gen_ai.memory.query.text': "What are the user's food preferences?",
          'gen_ai.memory.record.count': 1,
          'gen_ai.memory.records': JSON.stringify([
            {
              content: 'User prefers vegetarian meals and dark mode.',
              id: '90f1f094-8013-4318-9fae-ea944187d51c',
              metadata: { author: 'user', session_id: 'session_memory_1' },
            },
          ]),
        })
      );
      expect(section(sections, 'memory')).toEqual({
        queryText: "What are the user's food preferences?",
        storeId: 'memory-store-1',
        recordCount: 1,
        records: [
          {
            content: 'User prefers vegetarian meals and dark mode.',
            rest: {
              id: '90f1f094-8013-4318-9fae-ea944187d51c',
              metadata: { author: 'user', session_id: 'session_memory_1' },
            },
          },
        ],
      });
    });

    it('builds a memory section for an explicitly empty records array, distinct from no attribute at all (#4437)', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.memory.records': [] }));
      expect(section(sections, 'memory')).toEqual({
        queryText: undefined,
        storeId: undefined,
        recordCount: undefined,
        records: [],
      });
    });

    it('leaves records undefined for a count-only memory span', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.memory.record.count': 3 }));
      expect(section(sections, 'memory')).toEqual({
        queryText: undefined,
        storeId: undefined,
        recordCount: 3,
        records: undefined,
      });
    });

    it('leaves an unparseable record count unclaimed so it shows in the other section', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.memory.record.count': 'all' }));
      expect(section(sections, 'memory')).toBeUndefined();
      expect(section(sections, 'other')?.attributes.entries()).toEqual([
        { key: 'gen_ai.memory.record.count', value: 'all' },
      ]);
    });

    it('treats a "null" records string like an absent attribute', () => {
      const sections = extractGenAiSections(
        attrs({ 'gen_ai.memory.store.id': 'store-1', 'gen_ai.memory.records': 'null' })
      );
      expect(section(sections, 'memory')?.records).toBeUndefined();
      expect(section(sections, 'other')?.attributes.entries()).toEqual([
        { key: 'gen_ai.memory.records', value: 'null' },
      ]);
    });

    it('treats a JSON-encoded "[]" records string as an empty records list', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.memory.records': '[]' }));
      expect(section(sections, 'memory')?.records).toEqual([]);
    });

    it('keeps a null record id as a field instead of dropping it', () => {
      const sections = extractGenAiSections(
        attrs({ 'gen_ai.memory.records': JSON.stringify([{ content: 'r', id: null }]) })
      );
      expect(section(sections, 'memory')?.records).toEqual([{ content: 'r', rest: { id: null } }]);
    });

    it('falls back to a single entry for records that are not valid JSON', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.memory.records': '[{"content": "r"' }));
      expect(section(sections, 'memory')?.records).toEqual([{ content: '[{"content": "r"', rest: {} }]);
    });

    it('produces no memory section when no memory attributes are present', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.provider.name': 'openai' }));
      expect(section(sections, 'memory')).toBeUndefined();
    });

    it('excludes claimed gen_ai.memory.* attributes from the other section', () => {
      const sections = extractGenAiSections(
        attrs({ 'gen_ai.memory.store.id': 'store-1', 'gen_ai.memory.records': [{ content: 'r' }] })
      );
      expect(section(sections, 'other')).toBeUndefined();
    });
  });

  describe('toolCall section', () => {
    it('extracts a tool call when any tool attribute is present', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.tool.name': 'get_weather',
          'gen_ai.tool.call.id': 'call_1',
          'gen_ai.tool.call.arguments': { city: 'NYC' },
          'gen_ai.tool.call.result': { tempF: 72 },
        })
      );
      expect(section(sections, 'toolCall')).toEqual({
        id: 'call_1',
        name: 'get_weather',
        arguments: { city: 'NYC' },
        result: { tempF: 72 },
      });
    });

    it('produces a toolCall section from gen_ai.tool.call.id alone, fixing the previous drop-to-nowhere bug', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.tool.call.id': 'call_1' }));
      expect(section(sections, 'toolCall')).toEqual({
        id: 'call_1',
        name: undefined,
        arguments: undefined,
        result: undefined,
      });
      // Since gen_ai.tool.call.id is claimed by the toolCall builder, it must
      // not also appear in "other" - otherwise it would show up twice.
      expect(section(sections, 'other')).toBeUndefined();
    });

    it('reads the operation into a section of its own, ahead of every other section', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.agent.name': 'planner',
          'gen_ai.request.model': 'gpt-4o',
          'gen_ai.operation.name': 'chat',
        })
      );
      expect(sections.map(s => s.type)).toEqual(['operation', 'agent', 'meta']);
      expect(section(sections, 'operation')).toEqual({ name: 'chat' });
      expect(section(sections, 'meta')).toEqual({ provider: undefined, model: 'gpt-4o' });
      expect(section(sections, 'other')).toBeUndefined();
    });

    it('builds no provider and model section for a span that has the operation alone', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.operation.name': 'execute_tool' }));
      expect(sections.map(s => s.type)).toEqual(['operation']);
    });

    it('keeps an empty operation name as a section', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.operation.name': '' }));
      expect(section(sections, 'operation')).toEqual({ name: '' });
    });

    it('reads a compaction part as what happened to the conversation', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.output.messages': [
            // The shape real instrumentation sends: the marker alone, no summary.
            { role: 'assistant', parts: [{ type: 'compaction' }], finish_reason: 'compaction' },
          ],
          'gen_ai.input.messages': [
            { role: 'assistant', parts: [{ type: 'compaction', content: 'Earlier turns, summarized.' }] },
          ],
        })
      );
      const conversation = section(sections, 'conversation');
      expect(conversation?.outputMessages[0].content).toBe('Conversation compacted');
      expect(conversation?.inputMessages[0].content).toBe('Earlier turns, summarized.');
    });

    it('keeps a toolCall section for an empty-string tool name or call id', () => {
      for (const key of ['gen_ai.tool.name', 'gen_ai.tool.call.id']) {
        const sections = extractGenAiSections(attrs({ [key]: '' }));
        expect(section(sections, 'toolCall')).toBeDefined();
        expect(section(sections, 'other')).toBeUndefined();
      }
    });

    it('produces no toolCall section when no tool attributes are present', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.usage.input_tokens': 10 }));
      expect(section(sections, 'toolCall')).toBeUndefined();
    });
  });

  describe('other section', () => {
    it('surfaces unhandled gen_ai.* attributes via the other section', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.operation.name': 'chat',
          'gen_ai.conversation.id': 'conv-1',
          'http.method': 'GET',
        })
      );
      expect(section(sections, 'other')?.attributes.entries()).toEqual([
        { key: 'gen_ai.conversation.id', value: 'conv-1' },
      ]);
    });

    it('excludes attributes already claimed by a builder from the other section', () => {
      const sections = extractGenAiSections(
        attrs({ 'gen_ai.provider.name': 'openai', 'gen_ai.usage.input_tokens': 10 })
      );
      expect(section(sections, 'other')).toBeUndefined();
    });

    it('excludes non-gen_ai attributes from the other section', () => {
      const sections = extractGenAiSections(attrs({ 'http.method': 'GET' }));
      expect(section(sections, 'other')).toBeUndefined();
    });

    it('preserves a repeated attribute key instead of dropping the earlier occurrence, since attributes are tracked by index, not name', () => {
      const duplicateKeyAttrs: IAttribute[] = [
        { key: 'gen_ai.tool.name', value: 'first_call' },
        { key: 'gen_ai.tool.name', value: 'second_call' },
      ];
      const sections = extractGenAiSections(makeAttributes(duplicateKeyAttrs));
      // The first occurrence is claimed by the toolCall builder.
      expect(section(sections, 'toolCall')?.name).toBe('first_call');
      // The second occurrence is not claimed by anything, so it must still
      // surface under "other" rather than being silently discarded by a
      // name-keyed Map that would have kept only the last value.
      expect(section(sections, 'other')?.attributes.entries()).toEqual([
        { key: 'gen_ai.tool.name', value: 'second_call' },
      ]);
    });
  });

  // Message attributes are instrumentation output, so any field can be missing or be of
  // the wrong type. Every read in sections.ts is typeof-guarded for that reason; these
  // tests hold that line, and pin the two cases where a malformed value used to produce
  // a data: URI that no browser could decode.
  describe('malformed messages', () => {
    const messageContent = (value: unknown) =>
      section(extractGenAiSections(attrs({ 'gen_ai.output.messages': value })), 'conversation')
        ?.outputMessages;

    it.each([
      ['parts is not an array', [{ role: 'assistant', parts: 'nope' }]],
      ['parts is null', [{ role: 'assistant', parts: null }]],
      ['parts is empty', [{ role: 'assistant', parts: [] }]],
      ['a part is null', [{ role: 'assistant', parts: [null] }]],
      ['a part is a number', [{ role: 'assistant', parts: [42] }]],
      ['a part is an array', [{ role: 'assistant', parts: [[]] }]],
      ['a part has no type', [{ role: 'assistant', parts: [{}] }]],
      ['a message entry is null', [null]],
      ['a message entry is a number', [7]],
      ['the value is truncated JSON', '{"broken'],
      ['the value is a number', 42],
      [
        'a part nests 200 deep',
        [{ role: 'assistant', parts: [JSON.parse('['.repeat(200) + ']'.repeat(200))] }],
      ],
    ])('yields a string rather than throwing when %s', (_case, value) => {
      const messages = messageContent(value);
      (messages ?? []).forEach(m => expect(typeof m.content).toBe('string'));
    });

    it('shows the raw part when the field it renders from is the wrong type', () => {
      // Falling back to the JSON dump keeps the part visible, which is the whole point
      // of not stubbing these out.
      expect(messageContent([{ role: 'assistant', parts: [{ type: 'uri', uri: null }] }])?.[0].content).toBe(
        '{\n  "type": "uri",\n  "uri": null\n}'
      );
      expect(
        messageContent([{ role: 'assistant', parts: [{ type: 'file', file_id: 3 }] }])?.[0].content
      ).toBe('{\n  "type": "file",\n  "file_id": 3\n}');
    });

    it('refuses a mime_type carrying a comma, which would move where the payload starts', () => {
      expect(
        messageContent([
          { role: 'assistant', parts: [{ type: 'blob', mime_type: 'image/png,x', content: 'AAAA' }] },
        ])?.[0].content
      ).toBe('image/png,x attachment, 3 B');
    });

    it('refuses base64 that is only padding, which decodes to nothing', () => {
      expect(
        messageContent([
          { role: 'assistant', parts: [{ type: 'blob', mime_type: 'image/png', content: '====' }] },
        ])?.[0].content
      ).toBe('image/png attachment');
    });

    it('accepts line-wrapped base64, unwrapping it into the data URI', () => {
      expect(
        messageContent([
          {
            role: 'assistant',
            parts: [{ type: 'blob', mime_type: 'image/png', content: 'iVBO\nRw0K\nGgo=' }],
          },
        ])?.[0].parts[0].media?.src
      ).toBe('data:image/png;base64,iVBORw0KGgo=');
    });
  });

  it('returns an empty section list for a span with no gen_ai attributes', () => {
    const sections = extractGenAiSections(attrs({ 'http.method': 'GET' }));
    expect(sections).toEqual([]);
  });
});

describe('GEN_AI_SECTION_KEYS', () => {
  // The value is a number because the builders of the numeric keys reject a string.
  it.each([...GEN_AI_SECTION_KEYS])('%s alone yields a section other than "other"', key => {
    const sections = extractGenAiSections(attrs({ [key]: 7 }));
    expect(sections.map(s => s.type)).not.toContain('other');
    expect(sections).toHaveLength(1);
  });

  it('holds a key that a builder reads for a section of its own', () => {
    expect(GEN_AI_SECTION_KEYS.has('gen_ai.tool.call.id')).toBe(true);
    expect(GEN_AI_SECTION_KEYS.has('gen_ai.usage.cache_creation.input_tokens')).toBe(true);
  });

  it('leaves out a key that a builder reads only beside another key', () => {
    expect(GEN_AI_SECTION_KEYS.has('gen_ai.data_source.id')).toBe(false);
  });

  it('leaves out the unprefixed keys that a builder reads', () => {
    expect(GEN_AI_SECTION_KEYS.has('input')).toBe(false);
    expect(GEN_AI_SECTION_KEYS.has('output')).toBe(false);
  });
});

describe('parseToolDefinitions', () => {
  describe('OTel flat FunctionToolDefinition (LangChain / Google ADK)', () => {
    it('extracts name, type, description, and parameters from a flat tool array', () => {
      const tools = parseToolDefinitions([
        {
          type: 'function',
          name: 'get_weather',
          description: 'Get the current weather.',
          parameters: { type: 'object', properties: { location: { type: 'string' } } },
        },
      ]);
      expect(tools).toHaveLength(1);
      expect(tools![0]).toEqual({
        type: 'function',
        name: 'get_weather',
        description: 'Get the current weather.',
        parameters: { type: 'object', properties: { location: { type: 'string' } } },
      });
    });

    it('extracts a flat entry without a type field (Google ADK style)', () => {
      const tools = parseToolDefinitions([
        {
          name: 'get_weather',
          description: 'Get the current weather.',
          parameters: {
            type: 'OBJECT',
            properties: { location: { type: 'STRING' } },
            required: ['location'],
          },
        },
      ]);
      expect(tools![0].name).toBe('get_weather');
      expect(tools![0].type).toBeUndefined();
      expect(tools![0].parameters).toBeDefined();
    });

    it('keeps a null description as metadata because it is not rendered specially', () => {
      const tools = parseToolDefinitions([
        { type: 'function', name: 'ping', description: null },
      ] as unknown as AttributeValue);
      expect(tools![0]).toMatchObject({ name: 'ping', metadata: { description: null } });
    });

    it('handles a tool entry with no description (description field absent)', () => {
      const tools = parseToolDefinitions([{ type: 'function', name: 'ping' }]);
      expect(tools![0].description).toBeUndefined();
      expect(tools![0].name).toBe('ping');
    });

    it('preserves provider-specific configuration alongside recognised fields', () => {
      const tools = parseToolDefinitions([
        { type: 'function', name: 'ping', strict: true, max_uses: 2 },
      ] as unknown as AttributeValue);
      expect(tools![0].metadata).toEqual({ strict: true, max_uses: 2 });
    });

    it('keeps non-string special fields as metadata instead of dropping them', () => {
      const tools = parseToolDefinitions([
        {
          type: { kind: 'function' },
          name: { value: 'ping' },
          description: { text: 'Ping' },
          parameters: {},
        },
      ] as unknown as AttributeValue);

      expect(tools![0]).toMatchObject({
        parameters: {},
        metadata: {
          type: { kind: 'function' },
          name: { value: 'ping' },
          description: { text: 'Ping' },
        },
      });
    });
  });

  describe('OpenAI nested-function format', () => {
    it('unwraps the nested function object and preserves the outer type field', () => {
      const tools = parseToolDefinitions([
        {
          type: 'function',
          function: {
            name: 'get_weather',
            description: 'Get the current weather',
            parameters: {
              type: 'object',
              properties: { location: { type: 'string' } },
              required: ['location'],
            },
          },
        },
      ]);
      expect(tools).toHaveLength(1);
      expect(tools![0].name).toBe('get_weather');
      expect(tools![0].type).toBe('function');
      expect(tools![0].description).toBe('Get the current weather');
      expect(tools![0].parameters).toBeDefined();
      // Ensure the raw field is not set for a recognised entry.
      expect(tools![0].raw).toBeUndefined();
    });

    it('preserves configuration from both nested and outer OpenAI tool objects', () => {
      const tools = parseToolDefinitions([
        {
          type: 'function',
          max_uses: 2,
          function: { name: 'get_weather', strict: true },
        },
      ] as unknown as AttributeValue);
      expect(tools![0].metadata).toEqual({ max_uses: 2, strict: true });
    });

    it('keeps non-string nested special fields as metadata instead of dropping them', () => {
      const tools = parseToolDefinitions([
        {
          type: { kind: 'function' },
          function: {
            name: { value: 'get_weather' },
            description: { text: 'Get weather' },
            parameters: {},
          },
        },
      ] as unknown as AttributeValue);

      expect(tools![0]).toMatchObject({
        parameters: {},
        metadata: {
          type: { kind: 'function' },
          name: { value: 'get_weather' },
          description: { text: 'Get weather' },
        },
      });
    });

    it('preserves colliding configuration keys from both nested and outer tool objects', () => {
      const tools = parseToolDefinitions([
        {
          type: 'function',
          strict: false,
          function: { name: 'get_weather', strict: true },
        },
      ] as unknown as AttributeValue);
      expect(tools![0].metadata).toEqual({ strict: false, 'function.strict': true });
    });

    it('preserves nested configuration when its namespaced label also exists on the wrapper', () => {
      const tools = parseToolDefinitions([
        {
          type: 'function',
          strict: false,
          'function.strict': 'wrapper value',
          function: { name: 'get_weather', strict: true },
        },
      ] as unknown as AttributeValue);
      expect(tools![0].metadata).toEqual({
        strict: false,
        'function.strict': 'wrapper value',
        'function.strict (2)': true,
      });
    });

    it('falls back to flat parsing when the nested function object has no name or parameters', () => {
      // Degenerate case: function: {} — not a valid OpenAI tool but should not crash.
      const tools = parseToolDefinitions([{ type: 'function', name: 'fallback', function: {} }]);
      // The nested function has no name/parameters, so flat extraction runs and picks up the outer name.
      expect(tools![0].name).toBe('fallback');
    });
  });

  describe('JSON-encoded string input', () => {
    it('parses a JSON-encoded string of the tool definitions array', () => {
      const raw = JSON.stringify([
        { type: 'function', name: 'get_weather', description: 'Get the weather.' },
      ]);
      const tools = parseToolDefinitions(raw);
      expect(tools).toHaveLength(1);
      expect(tools![0].name).toBe('get_weather');
    });

    it('preserves a plain non-JSON string as a raw tool entry', () => {
      expect(parseToolDefinitions('not json at all')).toEqual([{ raw: 'not json at all' }]);
    });

    it('preserves a JSON-encoded primitive as a raw tool entry', () => {
      expect(parseToolDefinitions('"just a string"')).toEqual([{ raw: '"just a string"' }]);
    });
  });

  describe('single non-array-wrapped object', () => {
    it('wraps a single tool object in an array instead of silently dropping it', () => {
      const tools = parseToolDefinitions({ type: 'function', name: 'ping' });
      expect(tools).toHaveLength(1);
      expect(tools![0].name).toBe('ping');
    });
  });

  describe('unrecognised / fallback entries', () => {
    it('preserves empty tool-definition lists as an empty Tools section', () => {
      expect(parseToolDefinitions([])).toEqual([]);
      expect(parseToolDefinitions('[]')).toEqual([]);
    });

    it('stores an entry with no name or parameters under raw for a JSON view fallback', () => {
      const entry = { something_custom: 42 };
      const tools = parseToolDefinitions([entry]);
      expect(tools![0].raw).toEqual(entry);
      expect(tools![0].name).toBeUndefined();
    });

    it('stores a non-object primitive entry under raw', () => {
      const tools = parseToolDefinitions([42]);
      expect(tools![0].raw).toBe(42);
    });

    it('preserves a malformed definition as a raw tools section instead of claiming and dropping it', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.tool.definitions': 'not json at all' }));
      expect(section(sections, 'tools')?.tools).toEqual([{ raw: 'not json at all' }]);
      expect(section(sections, 'other')).toBeUndefined();
    });
  });

  describe('absence of attribute', () => {
    it('returns undefined when the attribute value is undefined', () => {
      expect(parseToolDefinitions(undefined)).toBeUndefined();
    });

    it('returns undefined when the attribute value is null', () => {
      expect(parseToolDefinitions(null as unknown as undefined)).toBeUndefined();
    });
  });

  describe('integration with extractGenAiSections', () => {
    it('extracts an empty tools section instead of hiding a claimed empty definition list', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.tool.definitions': [] }));
      expect(section(sections, 'tools')?.tools).toEqual([]);
      expect(section(sections, 'other')).toBeUndefined();
    });

    it('extracts a tools section and removes gen_ai.tool.definitions from Other GenAI Attributes', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.provider.name': 'openai',
          'gen_ai.tool.definitions': [{ type: 'function', name: 'get_weather', description: 'Get weather.' }],
        })
      );
      expect(section(sections, 'tools')?.tools).toHaveLength(1);
      expect(section(sections, 'tools')?.tools[0].name).toBe('get_weather');
      // Must be claimed — must not also appear in 'other'.
      expect(section(sections, 'other')).toBeUndefined();
    });

    it('places tools after conversation and before toolCall in section order', () => {
      const sections = extractGenAiSections(
        attrs({
          'gen_ai.input.messages': [{ role: 'user', parts: [{ type: 'text', content: 'Hi' }] }],
          'gen_ai.tool.definitions': [{ type: 'function', name: 'ping' }],
          'gen_ai.tool.name': 'ping',
        })
      );
      const types = sections.map(s => s.type);
      const convIdx = types.indexOf('conversation');
      const toolsIdx = types.indexOf('tools');
      const toolCallIdx = types.indexOf('toolCall');
      expect(convIdx).toBeGreaterThanOrEqual(0);
      expect(toolsIdx).toBeGreaterThan(convIdx);
      expect(toolCallIdx).toBeGreaterThan(toolsIdx);
    });

    it('produces no tools section when gen_ai.tool.definitions is absent', () => {
      const sections = extractGenAiSections(attrs({ 'gen_ai.provider.name': 'openai' }));
      expect(section(sections, 'tools')).toBeUndefined();
    });
  });
});

describe('tryParseJson', () => {
  it('parses a plain JSON object string', () => {
    expect(tryParseJson('{"a":1}')).toEqual({ a: 1 });
  });

  it('parses a JSON object with leading whitespace/newlines, not falling back to the raw string', () => {
    expect(tryParseJson('\n  {"a":1}')).toEqual({ a: 1 });
  });

  it('parses a JSON array with leading whitespace', () => {
    expect(tryParseJson('\n[1,2,3]')).toEqual([1, 2, 3]);
  });

  it('returns non-JSON strings unchanged, including ones with leading whitespace', () => {
    expect(tryParseJson('  hello world')).toBe('  hello world');
  });

  it('returns the original string unchanged when it looks like JSON but fails to parse', () => {
    expect(tryParseJson('{not valid json')).toBe('{not valid json');
  });
});

describe('deepParseJson', () => {
  it('unwraps JSON strings nested several levels deep, including inside arrays', () => {
    const inner = { verdict: { v: 'true', r: 'brief and generic' } };
    const middle = { role: 'assistant', parts: [{ type: 'text', content: JSON.stringify(inner) }] };
    const outer = { index: 0, message: JSON.stringify(middle) };
    expect(deepParseJson(outer)).toEqual({
      index: 0,
      message: { role: 'assistant', parts: [{ type: 'text', content: inner }] },
    });
  });

  it('unwraps a top-level JSON string', () => {
    expect(deepParseJson('{"a":"[1,2]"}')).toEqual({ a: [1, 2] });
  });

  it('returns the very same object when nothing inside it was unwrapped, so callers can detect a no-op by identity', () => {
    const value = {
      text: 'hello {world}',
      n: 1,
      ok: true,
      none: null,
      broken: '{not json',
      list: [1, 'two'],
    };
    expect(deepParseJson(value)).toBe(value);
  });

  it('treats a value nested too deeply to walk as having nothing to unwrap, instead of overflowing the stack', () => {
    const depth = 100000;
    const value = { payload: `${'['.repeat(depth)}0${']'.repeat(depth)}` };
    expect(deepParseJson(value)).toBe(value);
  });

  it('returns a new object when something inside it was unwrapped, leaving the input untouched', () => {
    const value = { a: '{"b":1}' };
    const result = deepParseJson(value);
    expect(result).not.toBe(value);
    expect(result).toEqual({ a: { b: 1 } });
    expect(value).toEqual({ a: '{"b":1}' });
  });
});

describe('getGenAiTokenTotals', () => {
  it('reads the input and output totals, and no other count', () => {
    expect(
      getGenAiTokenTotals(
        attrs({
          'gen_ai.usage.input_tokens': 100,
          'gen_ai.usage.output_tokens': 0,
          'gen_ai.usage.cache_read.input_tokens': 80,
        })
      )
    ).toEqual({ inputTokens: 100, outputTokens: 0 });
  });

  it('falls back to the deprecated names of the totals', () => {
    expect(
      getGenAiTokenTotals(attrs({ 'gen_ai.usage.prompt_tokens': 100, 'gen_ai.usage.completion_tokens': 50 }))
    ).toEqual({ inputTokens: 100, outputTokens: 50 });
  });

  it('leaves out a total that the span does not report', () => {
    expect(getGenAiTokenTotals(attrs({ 'gen_ai.usage.cache_read.input_tokens': 80 }))).toEqual({});
  });
});

describe('formatTokenCount', () => {
  it('formats large numbers with thousands separators', () => {
    expect(formatTokenCount(1234567)).toBe('1,234,567');
  });

  it('formats zero correctly rather than treating it as falsy', () => {
    expect(formatTokenCount(0)).toBe('0');
  });

  it('returns undefined for undefined input', () => {
    expect(formatTokenCount(undefined)).toBeUndefined();
  });
});
