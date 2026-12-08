// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { create } from 'zustand';
import {
  GEN_AI_INPUT_MESSAGES,
  GEN_AI_OUTPUT_MESSAGES,
  GEN_AI_SYSTEM_INSTRUCTIONS,
} from '../../../../../utils/genai/attributes';
import storage from '../../../../../utils/storage';

// Message text has no declared format in the OTel GenAI conventions - it can be prose,
// Markdown, JSON, code, or a template. Per review discussion, the format is not assumed:
// content that parses as JSON defaults to the tree view (unwrapped when it holds JSON
// strings inside), everything else defaults to plain text, and the user can override it
// per message via the dropdown. The choice is remembered per attribute name (not
// globally), and seeds each message of that attribute as it mounts - so e.g. choosing
// Markdown for gen_ai.output.messages is how the next span's output messages open, while
// messages already on screen keep their own view.
export type MessageFormat = 'plain' | 'markdown' | 'json' | 'json-deep' | 'image' | 'audio';

const MESSAGE_FORMATS: readonly string[] = ['plain', 'markdown', 'json', 'json-deep', 'image', 'audio'];

const MESSAGE_FORMAT_STORAGE_PREFIX = 'jaeger.spanDetail.attributeFormat.';

// The closed set of attribute names ConversationDetails assigns a format preference to.
// Listed here (rather than derived at runtime) so the store can hydrate synchronously at
// creation, matching search-panel-store.ts / store.layout.ts.
const MESSAGE_FORMAT_ATTRIBUTE_KEYS = [
  GEN_AI_SYSTEM_INSTRUCTIONS,
  GEN_AI_INPUT_MESSAGES,
  GEN_AI_OUTPUT_MESSAGES,
] as const;

function readStoredFormat(attributeKey: string): MessageFormat | null {
  const stored = storage.getString(MESSAGE_FORMAT_STORAGE_PREFIX + attributeKey);
  return stored !== undefined && MESSAGE_FORMATS.includes(stored) ? (stored as MessageFormat) : null;
}

type MessageFormatStore = {
  // The user's chosen format per attribute name; a missing key means no override, so
  // callers fall back to the content-derived default. Populated at creation from
  // localStorage and kept in sync by setFormat - components read this directly instead
  // of separately merging in-memory and persisted state.
  overrides: Partial<Record<string, MessageFormat>>;
  setFormat: (attributeKey: string, format: MessageFormat) => void;
};

// Exported only so tests can exercise the localStorage hydration path directly:
// create() runs once at module load, so the initialization branch is otherwise
// hard to reach after seeding localStorage. The store itself uses it internally below.
export function getInitialState(): Pick<MessageFormatStore, 'overrides'> {
  const overrides: Partial<Record<string, MessageFormat>> = {};
  MESSAGE_FORMAT_ATTRIBUTE_KEYS.forEach(attributeKey => {
    const stored = readStoredFormat(attributeKey);
    if (stored) overrides[attributeKey] = stored;
  });
  return { overrides };
}

export const useMessageFormatStore = create<MessageFormatStore>()(set => ({
  ...getInitialState(),
  setFormat: (attributeKey: string, format: MessageFormat) => {
    storage.set(MESSAGE_FORMAT_STORAGE_PREFIX + attributeKey, format);
    set(state => ({ overrides: { ...state.overrides, [attributeKey]: format } }));
  },
}));
