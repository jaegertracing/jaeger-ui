// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { render, screen, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import copy from 'copy-to-clipboard';

import GenAITab, { GenAITabLabel } from '.';
import { extractGenAiSections } from '../../../../../utils/genai/sections';
import { useMessageFormatStore } from './message-format-store';
import type { IAttribute, AttributeValue } from '../../../../../types/otel';
import { makeAttributes } from '../../../../../model/attributes';
import { classifySpan } from '../../../../../utils/genai/detect';
import { makeOtelSpan } from '../../../../../utils/test/makeOtelSpan';

vi.mock('copy-to-clipboard');

// genAIKind is always attribute-derived in production (OtelSpanFacade computes it via
// classifySpan, never set independently) - deriving it here the same way keeps these
// tests from silently diverging from real span behavior.
function makeSpan(attributes: IAttribute[]) {
  const spanAttributes = makeAttributes(attributes);
  return makeOtelSpan({
    spanID: 'abc123',
    attributes: spanAttributes,
    genAIKind: classifySpan({ attributes: spanAttributes }),
  });
}

// The view control is an antd Select, so it shows the chosen view as text rather than
// carrying it as a form value, and choosing one means opening the list and clicking an
// item. These read and drive it the way a reader would.
function viewControl(scope: { getByLabelText: typeof screen.getByLabelText } = screen): HTMLElement {
  return scope.getByLabelText(/Content format/);
}

function shownView(control: HTMLElement): string | null | undefined {
  return control.closest('.ant-select')?.querySelector('.ant-select-content')?.getAttribute('title');
}

function openViewList(control: HTMLElement): void {
  fireEvent.mouseDown(control);
}

// The item for one view in the list this control just opened. Every control's list is
// portaled to the body and stays there once opened, so the newest match is this one's:
// reopening a control reuses its list, and opening another appends after it.
function viewItem(control: HTMLElement, label: string): HTMLElement {
  openViewList(control);
  const items = screen.getAllByTitle(label).filter(item => item.classList.contains('ant-select-item-option'));
  return items[items.length - 1];
}

function chooseView(control: HTMLElement, label: string): void {
  fireEvent.click(viewItem(control, label));
}

describe('GenAITab', () => {
  beforeEach(() => {
    localStorage.clear();
    // useMessageFormatStore is a module-level singleton, so its in-memory overrides
    // outlive any single render() and must be reset explicitly - clearing localStorage
    // alone only affects what a *future* store creation would hydrate from.
    useMessageFormatStore.setState({ overrides: {} });
  });

  it('renders provider and model when present', () => {
    render(
      <GenAITab
        span={makeSpan([
          { key: 'gen_ai.provider.name', value: 'openai' },
          { key: 'gen_ai.response.model', value: 'gpt-4o' },
        ])}
      />
    );
    expect(screen.getByText('openai')).toBeInTheDocument();
    expect(screen.getByText('gpt-4o')).toBeInTheDocument();
  });

  it('captions the provider/model section "LLM" on an actual LLM call, using the shared accordion like Agent does (#4237, @yurishkuro review on #4244)', () => {
    render(
      <GenAITab
        span={makeSpan([
          { key: 'gen_ai.operation.name', value: 'chat' },
          { key: 'gen_ai.provider.name', value: 'openai' },
          { key: 'gen_ai.response.model', value: 'gpt-4o' },
        ])}
      />
    );
    // Collapsed by default: the label has its trailing colon and a one-line key=value
    // preview stands in for the table, same behavior as the Agent accordion.
    expect(screen.getByText('LLM:')).toBeInTheDocument();
    expect(screen.getByText((_, element) => element?.textContent === 'Provider=openai')).toBeInTheDocument();
    expect(screen.queryByText('Copy')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('LLM:'));
    // Open: header shows the bare label, table is visible.
    expect(screen.getByText('LLM')).toBeInTheDocument();
    expect(screen.getByText('openai')).toBeInTheDocument();
    expect(screen.getByText('gpt-4o')).toBeInTheDocument();
    expect(screen.getAllByText('Copy').length).toBeGreaterThan(0);
  });

  it('captions the provider/model section "Model" instead of "LLM" on a non-LLM span that also reports a provider, without hiding the provider itself (Ansh review on #4244)', () => {
    render(
      <GenAITab
        span={makeSpan([
          { key: 'gen_ai.operation.name', value: 'invoke_agent' },
          { key: 'gen_ai.provider.name', value: 'anthropic' },
        ])}
      />
    );
    // classifySpan() resolves this to AGENT, not LLM_CALL - captioning it "LLM" would
    // misrepresent an agent invocation as an LLM call, per Ansh's review on #4244.
    expect(screen.queryByText('LLM')).not.toBeInTheDocument();
    expect(screen.queryByText('LLM:')).not.toBeInTheDocument();
    expect(screen.getByText('Model:')).toBeInTheDocument();
    expect(screen.getByText('anthropic')).toBeInTheDocument();
  });

  it('shows the operation in the tab label, with the icon of the span, and not in the tab', () => {
    const span = makeSpan([
      { key: 'gen_ai.agent.name', value: 'planner' },
      { key: 'gen_ai.operation.name', value: 'execute_tool' },
    ]);
    const sections = extractGenAiSections(span.attributes);
    const label = render(<GenAITabLabel span={span} sections={sections} />).container;
    expect(label).toHaveTextContent(/^GenAI: execute_tool$/);
    expect(within(label).getByRole('img', { name: 'MCP Tool call' })).toBeInTheDocument();

    const tab = render(<GenAITab span={span} />).container;
    expect(tab).toHaveTextContent('planner');
    expect(tab).not.toHaveTextContent('Operation');
    expect(tab).not.toHaveTextContent('execute_tool');
  });

  it('shows a tab label without an operation on a span that names none', () => {
    const span = makeSpan([{ key: 'gen_ai.agent.name', value: 'planner' }]);
    const sections = extractGenAiSections(span.attributes);
    const label = render(<GenAITabLabel span={span} sections={sections} />).container;
    expect(label).toHaveTextContent(/^GenAI$/);
    expect(within(label).getByRole('img')).toBeInTheDocument();
  });

  it('shows a tab label without a colon on a span whose operation name is empty', () => {
    const span = makeSpan([
      { key: 'gen_ai.agent.name', value: 'planner' },
      { key: 'gen_ai.operation.name', value: '' },
    ]);
    const sections = extractGenAiSections(span.attributes);
    const label = render(<GenAITabLabel span={span} sections={sections} />).container;
    expect(label.textContent).toBe('GenAI');
  });

  it('shows no provider and model section on a span that has neither', () => {
    render(
      <GenAITab
        span={makeSpan([
          { key: 'gen_ai.agent.name', value: 'planner' },
          { key: 'gen_ai.operation.name', value: 'execute_tool' },
        ])}
      />
    );
    expect(screen.queryByText('Model:')).not.toBeInTheDocument();
    expect(screen.queryByText('LLM:')).not.toBeInTheDocument();
    expect(screen.getByText('Agent:')).toBeInTheDocument();
  });

  it('elevates gen_ai.agent.* attributes into their own Agent section instead of the raw Other GenAI Attributes dump (#4237)', () => {
    render(
      <GenAITab
        span={makeSpan([
          { key: 'gen_ai.agent.name', value: 'jaeger-gemini-sidecar' },
          { key: 'gen_ai.agent.version', value: '0.1.0' },
        ])}
      />
    );
    expect(screen.getByText('Agent:')).toBeInTheDocument();
    expect(screen.getByText('Name')).toBeInTheDocument();
    expect(screen.getByText('jaeger-gemini-sidecar')).toBeInTheDocument();
    expect(screen.getByText('Version')).toBeInTheDocument();
    expect(screen.getByText('0.1.0')).toBeInTheDocument();
    // The claimed keys must not also appear as raw gen_ai.agent.name / gen_ai.agent.version
    // rows in the Other GenAI Attributes accordion.
    expect(screen.queryByText('gen_ai.agent.name')).not.toBeInTheDocument();
    expect(screen.queryByText('gen_ai.agent.version')).not.toBeInTheDocument();
  });

  it('renders an Agent section from gen_ai.agent.id and gen_ai.agent.description too', () => {
    render(
      <GenAITab
        span={makeSpan([
          { key: 'gen_ai.agent.id', value: 'asst_5j66UpCpwteGg4YSxUnt7lPY' },
          { key: 'gen_ai.agent.description', value: 'Helps with math problems' },
        ])}
      />
    );
    expect(screen.getByText('ID')).toBeInTheDocument();
    expect(screen.getByText('asst_5j66UpCpwteGg4YSxUnt7lPY')).toBeInTheDocument();
    expect(screen.getByText('Description')).toBeInTheDocument();
    expect(screen.getByText('Helps with math problems')).toBeInTheDocument();
  });

  it('uses the shared accordion for Agent, collapsible like Other GenAI Attributes, per @yurishkuro review on #4244', () => {
    render(
      <GenAITab
        span={makeSpan([
          { key: 'gen_ai.agent.name', value: 'jaeger-gemini-sidecar' },
          { key: 'gen_ai.agent.version', value: '0.1.0' },
        ])}
      />
    );
    // Agent starts collapsed: no table (the per-row copy button is a marker only the open
    // table renders), and name-first ordering gives a high-signal one-line preview
    // without expanding - exactly what the review comment asked for.
    expect(screen.queryByText('Copy')).not.toBeInTheDocument();
    expect(
      screen.getByText((_, element) => element?.textContent === 'Name=jaeger-gemini-sidecar')
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText('Agent:'));
    // Open: the table is visible.
    expect(screen.getByText('jaeger-gemini-sidecar')).toBeInTheDocument();
    expect(screen.getAllByText('Copy').length).toBeGreaterThan(0);
  });

  it('renders token usage including cached and reasoning tokens', () => {
    render(
      <GenAITab
        span={makeSpan([
          { key: 'gen_ai.usage.input_tokens', value: 100 },
          { key: 'gen_ai.usage.output_tokens', value: 50 },
          { key: 'gen_ai.usage.cache_read.input_tokens', value: 80 },
          { key: 'gen_ai.usage.reasoning.output_tokens', value: 20 },
        ])}
      />
    );
    expect(screen.getByText('100')).toBeInTheDocument();
    expect(screen.getByText('50')).toBeInTheDocument();
    expect(screen.getByText('80')).toBeInTheDocument();
    expect(screen.getByText('20')).toBeInTheDocument();
  });

  it('labels the Tokens section "Tokens:" ahead of the counts (#4219)', () => {
    render(
      <GenAITab
        span={makeSpan([
          { key: 'gen_ai.usage.input_tokens', value: 100 },
          { key: 'gen_ai.usage.output_tokens', value: 50 },
        ])}
      />
    );
    const header = screen.getByText('Tokens:').closest('[role="switch"]');
    // The label leads the header, and the counts follow it on the summary line.
    expect(header).toHaveTextContent('Tokens:Input=100Output=50');
  });

  it('shows the token counts in a section that opens into a table, like the LLM section', () => {
    render(
      <GenAITab
        span={makeSpan([
          { key: 'gen_ai.usage.input_tokens', value: 1840 },
          { key: 'gen_ai.usage.output_tokens', value: 312 },
        ])}
      />
    );
    const header = screen.getByText('Tokens:').closest('[role="switch"]') as HTMLElement;
    expect(header).toHaveAttribute('aria-checked', 'false');
    // The digits are grouped on the summary line.
    expect(header).toHaveTextContent('Input=1,840');
    // The summary line keeps its own font: the markup of a table value is for the table only.
    expect(header.querySelector('.json-markup')).toBeNull();
    expect(screen.queryByText('Copy')).not.toBeInTheDocument();

    fireEvent.click(header);

    expect(header).toHaveAttribute('aria-checked', 'true');
    const row = screen.getByText('Input').closest('tr') as HTMLElement;
    // The digits are grouped in the table as well, in the default markup of the table.
    expect(within(row).getByText('1,840').closest('.json-markup')).not.toBeNull();
    // The attribute holds the count as a number, so the copy button gives it without the grouping.
    fireEvent.click(within(row).getByText('Copy'));
    expect(copy).toHaveBeenCalledWith('1840');
  });

  it('renders a zero input token count, not treating it as missing', () => {
    render(<GenAITab span={makeSpan([{ key: 'gen_ai.usage.input_tokens', value: 0 }])} />);
    expect(screen.getByText('Input')).toBeInTheDocument();
    expect(screen.getByText('0')).toBeInTheDocument();
  });

  describe('non-standard attribute names', () => {
    const markName = (key: string, spec: string) =>
      `Non-standard attribute name ${key}; the OTel GenAI conventions define ${spec}`;

    it('marks a token count read from a deprecated name, and not one read from the spec name', () => {
      render(
        <GenAITab
          span={makeSpan([
            { key: 'gen_ai.usage.input_tokens', value: 100 },
            { key: 'gen_ai.usage.completion_tokens', value: 50 },
          ])}
        />
      );
      const marks = screen.getAllByRole('img', { name: /attribute name/ });
      expect(marks).toHaveLength(1);
      expect(marks[0]).toHaveAccessibleName(
        markName('gen_ai.usage.completion_tokens', 'gen_ai.usage.output_tokens')
      );
      // The mark belongs to the item it describes, after that item's value.
      expect(marks[0].closest('.AccordionAttributes--summaryItem')).toHaveTextContent('Output=50');
    });

    it('keeps the mark of a token count when the section is open, and a click on it does not toggle the section', () => {
      render(<GenAITab span={makeSpan([{ key: 'gen_ai.usage.completion_tokens', value: 50 }])} />);
      const header = screen.getByText('Tokens:').closest('[role="switch"]') as HTMLElement;

      fireEvent.click(screen.getByRole('img', { name: /attribute name/ }));
      expect(header).toHaveAttribute('aria-checked', 'false');

      fireEvent.click(header);
      const mark = screen.getByRole('img', { name: /attribute name/ });
      expect(mark.closest('tr')).toHaveTextContent('Output');
    });

    it('names both attributes in the tooltip', async () => {
      render(<GenAITab span={makeSpan([{ key: 'output', value: 'Sunny.' }])} />);

      fireEvent.mouseOver(screen.getByRole('img', { name: /Non-standard attribute name/ }));

      const tooltip = await screen.findByRole('tooltip');
      expect(tooltip).toHaveTextContent('Non-standard attribute name');
      expect(tooltip).toHaveTextContent('Read from output');
      expect(tooltip).toHaveTextContent('OTel GenAI conventions: gen_ai.output.messages');
    });

    it('opens the tooltip on keyboard focus as well as on hover', async () => {
      render(<GenAITab span={makeSpan([{ key: 'output', value: 'Sunny.' }])} />);

      fireEvent.focus(screen.getByRole('img', { name: /Non-standard attribute name/ }));

      expect(await screen.findByRole('tooltip')).toHaveTextContent('Read from output');
    });

    it('marks every message read from a non-spec name in its header', () => {
      render(
        <GenAITab
          span={makeSpan([
            {
              key: 'gen_ai.input.messages',
              value: [{ role: 'user', content: 'What is the weather?' }],
            },
            {
              key: 'output',
              value: JSON.stringify([
                { role: 'assistant', content: 'Sunny.' },
                { role: 'assistant', content: 'Bring sunglasses.' },
              ]),
            },
          ])}
        />
      );
      const marks = screen.getAllByRole('img', { name: /Non-standard attribute name/ });
      expect(marks).toHaveLength(2);
      marks.forEach(mark => {
        expect(mark).toHaveAccessibleName(markName('output', 'gen_ai.output.messages'));
        expect(mark.closest('.GenAITab--messageHeader')).toHaveTextContent('assistant');
      });
      expect(screen.getByText('user').closest('.GenAITab--messageHeader')).not.toContainElement(marks[0]);
    });

    it('keeps the mark out of the toggle button, so clicking it does not collapse the message', () => {
      render(<GenAITab span={makeSpan([{ key: 'output', value: 'Sunny.' }])} />);
      const toggle = screen.getByRole('button', { name: 'Message 1 (assistant)' });
      const mark = screen.getByRole('img', { name: /Non-standard attribute name/ });
      expect(toggle).not.toContainElement(mark);
      fireEvent.click(mark);
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
    });

    it('shows no mark when every attribute carries its spec name', () => {
      render(
        <GenAITab
          span={makeSpan([
            { key: 'gen_ai.usage.input_tokens', value: 100 },
            { key: 'gen_ai.input.messages', value: [{ role: 'user', content: 'Hi' }] },
          ])}
        />
      );
      expect(screen.queryByRole('img', { name: /attribute name/ })).toBeNull();
    });

    it('remembers a format under the spec name even for messages read from a fallback name', () => {
      render(
        <GenAITab
          span={makeSpan([{ key: 'input', value: JSON.stringify([{ role: 'user', content: 'Hi' }]) }])}
        />
      );
      chooseView(viewControl(), 'Markdown');
      expect(useMessageFormatStore.getState().overrides).toEqual({ 'gen_ai.input.messages': 'markdown' });
    });
  });

  it('renders conversation messages with role labels, visible by default', () => {
    render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.input.messages',
            value: [{ role: 'user', content: 'What is the weather?' }],
          },
          {
            key: 'gen_ai.output.messages',
            value: [{ role: 'assistant', content: 'It is sunny.' }],
          },
        ])}
      />
    );
    expect(screen.getByText('user')).toBeInTheDocument();
    expect(screen.getByText('What is the weather?')).toBeInTheDocument();
    expect(screen.getByText('assistant')).toBeInTheDocument();
    expect(screen.getByText('It is sunny.')).toBeInTheDocument();
  });

  it('defaults message content to plain text, showing markdown syntax literally', () => {
    const { container } = render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.output.messages',
            value: [{ role: 'assistant', content: 'Here is **bold** and a list:\n- one\n- two' }],
          },
        ])}
      />
    );
    expect(screen.getByText(/\*\*bold\*\*/)).toBeInTheDocument();
    const content = container.querySelector('.GenAITab--messageContent-plain');
    expect(content?.tagName).toBe('PRE');
    expect(content?.querySelector('strong')).toBeNull();
  });

  it('labels a reasoning part as reasoning beside its position, styled apart from the reply', () => {
    const { container } = render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.output.messages',
            value: [
              {
                role: 'assistant',
                parts: [
                  { type: 'reasoning', content: 'The user asks how many regions Ethiopia has.' },
                  { type: 'tool_call', id: 'c9', name: 'list_regions', arguments: {} },
                ],
              },
            ],
          },
        ])}
      />
    );
    expect(screen.getByText('Part 1 of 2 · Reasoning')).toBeInTheDocument();
    expect(screen.getByText('Part 2 of 2')).toBeInTheDocument();
    const reasoningPart = container.querySelector('.GenAITab--messagePart-reasoning');
    expect(reasoningPart).not.toBeNull();
    expect(reasoningPart).toHaveTextContent('The user asks how many regions Ethiopia has.');
    // The class is what the muted-italic styling in index.css keys off; the stylesheet
    // itself is not loaded here, so the class is the render contract under test.
    expect(container.querySelectorAll('.GenAITab--messagePart-reasoning')).toHaveLength(1);
  });

  it('labels a message whose only part is reasoning simply "Reasoning"', () => {
    render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.output.messages',
            value: [{ role: 'assistant', parts: [{ type: 'reasoning', content: 'Thinking it over.' }] }],
          },
        ])}
      />
    );
    expect(screen.getByText('Reasoning')).toBeInTheDocument();
    expect(screen.queryByText(/Part 1 of 1/)).not.toBeInTheDocument();
  });

  it('renders reasoning text muted and italic in the JSON view, unlike a plain text part', () => {
    const { container } = render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.output.messages',
            value: [
              {
                role: 'assistant',
                parts: [
                  { type: 'reasoning', content: '{"answer": "thinking"}' },
                  { type: 'text', content: '{"answer": "reply"}' },
                ],
              },
            ],
          },
        ])}
      />
    );
    const controls = screen.getAllByLabelText(/Content format/);
    expect(controls).toHaveLength(2);
    chooseView(controls[0], 'JSON');
    chooseView(controls[1], 'JSON');

    const [reasoningPart, controlPart] = Array.from(container.querySelectorAll('.GenAITab--messagePart'));
    expect(reasoningPart).toHaveClass('GenAITab--messagePart-reasoning');
    expect(controlPart).not.toHaveClass('GenAITab--messagePart-reasoning');
    // The JSON tree renders inside the reasoning part, which is what the muted-italic
    // rules in index.css key off.
    expect(reasoningPart.querySelector('.GenAITab--json .json-markup-string')).not.toBeNull();

    // Vitest does not load stylesheets, so inject the real ones (theme tokens, the JSON
    // token colours, then this tab's own rules) and assert on the computed styles. This
    // fails if the token-colour overrides or the italic rule are removed.
    const here = import.meta.dirname;
    const style = document.createElement('style');
    style.textContent = [
      readFileSync(path.resolve(here, '../../../../common/vars.css'), 'utf8'),
      readFileSync(path.resolve(here, '../../index.css'), 'utf8'),
      readFileSync(path.resolve(here, 'index.css'), 'utf8'),
    ].join('\n');
    document.head.append(style);
    try {
      const reasoningToken = reasoningPart.querySelector('.json-markup-string')!;
      const controlToken = controlPart.querySelector('.json-markup-string')!;
      expect(getComputedStyle(reasoningToken).color).toBe('var(--text-muted)');
      expect(getComputedStyle(controlToken).color).toBe('var(--syntax-string)');
      expect(getComputedStyle(reasoningToken).fontStyle).toBe('italic');
      expect(getComputedStyle(controlToken).fontStyle).toBe('normal');
    } finally {
      style.remove();
    }
  });

  it('renders markdown formatting once the user switches the format dropdown to Markdown', () => {
    const { container } = render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.output.messages',
            value: [{ role: 'assistant', content: 'Here is **bold** and a list:\n- one\n- two' }],
          },
        ])}
      />
    );
    chooseView(screen.getByLabelText(/Content format/), 'Markdown');
    const content = container.querySelector('.GenAITab--messageContent');
    expect(content?.querySelector('strong')).toHaveTextContent('bold');
    expect(content?.querySelectorAll('li')).toHaveLength(2);
    expect(content?.textContent).not.toContain('**bold**');
  });

  it('wraps a single-sentence markdown message in a real block element, not a bare inline span', () => {
    // Regression test: markdown-to-jsx only wraps its compiled output in a block
    // element once there is more than one top-level node. A short, single-sentence
    // message with no other markdown formatting compiles to exactly one inline node,
    // and without forceBlock the message content class lands on a bare <span> -
    // padding on that inline element only shows at the start/end of the whole run,
    // not around each wrapped line, producing an indented first line with no padding
    // on the rest of the paragraph once it wraps.
    const { container } = render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.output.messages',
            value: [
              { role: 'assistant', content: 'A single plain sentence with no markdown syntax at all.' },
            ],
          },
        ])}
      />
    );
    chooseView(screen.getByLabelText(/Content format/), 'Markdown');
    const content = container.querySelector('.GenAITab--messageContent');
    expect(content?.tagName).toBe('DIV');
    expect(content?.querySelector('p')).toHaveTextContent(
      'A single plain sentence with no markdown syntax at all.'
    );
  });

  it('renders truncated markdown with an unclosed emphasis marker without swallowing the text after it', () => {
    // Span attributes can be cut off at ingestion. The Markdown view uses
    // sharedMarkdownOptions, so an unclosed ** must not throw or hide the rest.
    const { container } = render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.output.messages',
            value: [{ role: 'assistant', content: 'span attribute cut at **bold\nfollowing text stays' }],
          },
        ])}
      />
    );
    chooseView(screen.getByLabelText(/Content format/), 'Markdown');
    const content = container.querySelector('.GenAITab--messageContent');
    expect(content).not.toBeNull();
    expect(content?.querySelector('strong')).toBeNull();
    expect(content?.textContent).toContain('**bold');
    expect(content?.textContent).toContain('following text stays');
  });

  it('renders a fenced code block once switched to Markdown, with the shared code styling', () => {
    const { container } = render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.output.messages',
            value: [{ role: 'assistant', content: '```js\nconst x = 1;\n```' }],
          },
        ])}
      />
    );
    chooseView(screen.getByLabelText(/Content format/), 'Markdown');
    const content = container.querySelector('.GenAITab--messageContent');
    expect(content?.querySelector('pre code')).toHaveTextContent('const x = 1;');
  });

  it('offers the Markdown view for an oversized message instead of refusing it, parsing on request', () => {
    const oversizedContent = `**bold** ${'x'.repeat(150_001)}`;
    const { container } = render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.output.messages',
            value: [{ role: 'assistant', content: oversizedContent }],
          },
        ])}
      />
    );
    const select = screen.getByLabelText(/Content format/) as HTMLElement;
    chooseView(select, 'Markdown');

    // The view stays selected - the size defers the parse rather than denying the view.
    expect(shownView(select)).toBe('Markdown');
    expect(viewItem(select, 'Markdown')).not.toHaveAttribute('aria-disabled', 'true');
    expect(container.querySelector('.GenAITab--messageContent strong')).toBeNull();
    expect(screen.getByText('Content appears to be Markdown (150KB).')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show text' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Show Markdown' }));

    expect(container.querySelector('.GenAITab--messageContent strong')).toHaveTextContent('bold');
  });

  it('drops an oversized message to plain text when the reader asks for the text instead', () => {
    const oversizedContent = `**bold** ${'x'.repeat(150_001)}`;
    const { container } = render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.output.messages',
            value: [{ role: 'assistant', content: oversizedContent }],
          },
        ])}
      />
    );
    chooseView(screen.getByLabelText(/Content format/), 'Markdown');

    fireEvent.click(screen.getByRole('button', { name: 'Show text' }));

    expect(shownView(screen.getByLabelText(/Content format/))).toBe('Plain text');
    expect(container.querySelector('.GenAITab--messageContent-plain')?.textContent).toBe(oversizedContent);
  });

  it('defaults message content that parses as JSON to the interactive tree view, not plain or markdown', () => {
    const { container } = render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.output.messages',
            value: [{ role: 'assistant', content: JSON.stringify({ answer: 42 }) }],
          },
        ])}
      />
    );
    expect(container.querySelector('.GenAITab--json .json-markup-key')?.textContent).toContain('answer');
    expect(shownView(screen.getByLabelText(/Content format/))).toBe('JSON');
  });

  it('defaults pretty-printed JSON with leading whitespace to the interactive tree view, not plain text', () => {
    const { container } = render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.output.messages',
            value: [{ role: 'assistant', content: `\n${JSON.stringify({ answer: 42 }, null, 2)}` }],
          },
        ])}
      />
    );
    expect(container.querySelector('.GenAITab--json .json-markup-key')?.textContent).toContain('answer');
    expect(shownView(screen.getByLabelText(/Content format/))).toBe('JSON');
  });

  it('defaults JSON that holds JSON strings to the JSON (deep) view, and switching to JSON shows them escaped', () => {
    const nested = JSON.stringify({ message: JSON.stringify({ verdict: 'true' }) });
    const { container } = render(
      <GenAITab
        span={makeSpan([{ key: 'gen_ai.output.messages', value: [{ role: 'assistant', content: nested }] }])}
      />
    );
    const keys = () =>
      Array.from(container.querySelectorAll('.GenAITab--json .json-markup-key')).map(k => k.textContent);
    expect(shownView(viewControl())).toBe('JSON (deep)');
    expect(keys()).toEqual(['message:', 'verdict:']);
    chooseView(viewControl(), 'JSON');
    expect(shownView(viewControl())).toBe('JSON');
    expect(keys()).toEqual(['message:']);
  });

  it('disables the JSON (deep) option on JSON with no JSON strings inside, keeping JSON as the default', () => {
    render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.output.messages',
            value: [{ role: 'assistant', content: JSON.stringify({ answer: 42 }) }],
          },
        ])}
      />
    );
    expect(shownView(viewControl())).toBe('JSON');
    expect(viewItem(viewControl(), 'JSON (deep)')).toHaveAttribute('aria-disabled', 'true');
  });

  it('disables the JSON (deep) option, like JSON, on a message whose content does not parse as JSON', () => {
    render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.output.messages',
            value: [{ role: 'assistant', content: 'Just a plain sentence, no JSON here.' }],
          },
        ])}
      />
    );
    expect(viewItem(viewControl(), 'JSON (deep)')).toHaveAttribute('aria-disabled', 'true');
  });

  it('keeps a remembered JSON preference on JSON that could unwrap, instead of upgrading it to JSON (deep)', () => {
    useMessageFormatStore.setState({ overrides: { 'gen_ai.output.messages': 'json' } });
    const nested = JSON.stringify({ message: JSON.stringify({ verdict: 'true' }) });
    const { container } = render(
      <GenAITab
        span={makeSpan([{ key: 'gen_ai.output.messages', value: [{ role: 'assistant', content: nested }] }])}
      />
    );
    expect(shownView(viewControl())).toBe('JSON');
    expect(
      Array.from(container.querySelectorAll('.GenAITab--json .json-markup-key')).map(k => k.textContent)
    ).toEqual(['message:']);
  });

  it('shows the JSON tree, not plain text, when the remembered preference is JSON (deep) but this JSON has nothing to unwrap', () => {
    useMessageFormatStore.setState({ overrides: { 'gen_ai.output.messages': 'json-deep' } });
    const { container } = render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.output.messages',
            value: [{ role: 'assistant', content: JSON.stringify({ answer: 42 }) }],
          },
        ])}
      />
    );
    expect(shownView(viewControl())).toBe('JSON');
    expect(container.querySelector('.GenAITab--json .json-markup-key')?.textContent).toContain('answer');
  });

  it('disables the JSON option on a message whose content does not parse as JSON', () => {
    render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.output.messages',
            value: [{ role: 'assistant', content: 'Just a plain sentence, no JSON here.' }],
          },
        ])}
      />
    );
    expect(viewItem(viewControl(), 'JSON')).toHaveAttribute('aria-disabled', 'true');
  });

  it('falls back to plain text on a message whose content is not valid JSON, even when the attribute-level preference is JSON, keeping the dropdown in sync', () => {
    const { container } = render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.output.messages',
            value: [
              { role: 'assistant', content: JSON.stringify({ answer: 42 }) },
              { role: 'assistant', content: 'This is plain prose, not JSON.' },
            ],
          },
        ])}
      />
    );
    const [firstSelect, secondSelect] = screen.getAllByLabelText(/Content format/) as HTMLElement[];
    // The format preference is stored per attribute name, not per message - explicitly
    // selecting JSON on the first (valid-JSON) message sets that attribute-level
    // preference, which the second message also picks up despite its own content not
    // being JSON.
    chooseView(firstSelect, 'JSON');

    expect(shownView(secondSelect)).toBe('Plain text');
    expect(viewItem(secondSelect, 'JSON')).toHaveAttribute('aria-disabled', 'true');
    const secondBlock = screen.getByText('This is plain prose, not JSON.').closest('.GenAITab--message');
    expect(secondBlock?.querySelector('.GenAITab--messageContent-plain')).toBeInTheDocument();
    expect(container.querySelectorAll('.GenAITab--json')).toHaveLength(1);
  });

  it('persists the chosen format per attribute name, applying it to a later message from the same attribute', () => {
    const { unmount } = render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.output.messages',
            value: [{ role: 'assistant', content: 'Here is **bold** text.' }],
          },
        ])}
      />
    );
    chooseView(screen.getByLabelText(/Content format/), 'Markdown');
    unmount();

    const { container } = render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.output.messages',
            value: [{ role: 'assistant', content: 'A second, unrelated **bold** message.' }],
          },
        ])}
      />
    );
    expect(shownView(screen.getByLabelText(/Content format/))).toBe('Markdown');
    expect(container.querySelector('.GenAITab--messageContent strong')).toBeInTheDocument();
  });

  it('changes only the message whose dropdown was used, leaving its neighbours alone', () => {
    const { container } = render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.output.messages',
            value: [
              { role: 'assistant', content: 'First **bold** message.' },
              { role: 'assistant', content: 'Second **bold** message.' },
            ],
          },
        ])}
      />
    );
    const [firstSelect, secondSelect] = screen.getAllByLabelText(/Content format/);

    chooseView(firstSelect, 'Markdown');

    expect(shownView(firstSelect)).toBe('Markdown');
    expect(shownView(secondSelect)).toBe('Plain text');
    expect(container.querySelectorAll('.GenAITab--messageContent strong')).toHaveLength(1);
  });

  it('gives each format dropdown a distinct accessible name including role and position, not a shared generic label', () => {
    render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.input.messages',
            value: [{ role: 'user', content: 'What is the weather?' }],
          },
          {
            key: 'gen_ai.output.messages',
            value: [{ role: 'assistant', content: 'It is sunny.' }],
          },
        ])}
      />
    );
    expect(screen.getByLabelText('Content format for message 1 (user)')).toBeInTheDocument();
    expect(screen.getByLabelText('Content format for message 2 (assistant)')).toBeInTheDocument();
  });

  it('keeps the format preference scoped per attribute name, not shared across attributes', () => {
    const { container } = render(
      <GenAITab
        span={makeSpan([
          { key: 'gen_ai.output.messages', value: [{ role: 'assistant', content: 'Output text.' }] },
          { key: 'gen_ai.input.messages', value: [{ role: 'user', content: 'Input text.' }] },
        ])}
      />
    );
    const outputBlock = screen.getByText('Output text.').closest('.GenAITab--message');
    const inputBlock = screen.getByText('Input text.').closest('.GenAITab--message');
    const outputSelect = outputBlock?.querySelector('.GenAITab--formatSelect') as HTMLElement;
    const inputSelect = inputBlock?.querySelector('.GenAITab--formatSelect') as HTMLElement;

    chooseView(outputSelect, 'Markdown');
    expect(shownView(inputSelect)).toBe('Plain text');
    expect(container.querySelectorAll('.GenAITab--formatSelect')).toHaveLength(2);
  });

  it('renders system instructions as a system-role message, visible by default', () => {
    render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.system_instructions',
            value: [{ type: 'text', content: 'You are a helpful assistant.' }],
          },
        ])}
      />
    );
    expect(screen.getByText('system')).toBeInTheDocument();
    expect(screen.getByText('You are a helpful assistant.')).toBeInTheDocument();
  });

  it('renders a tool call with arguments and result together', () => {
    const { container } = render(
      <GenAITab
        span={makeSpan([
          { key: 'gen_ai.tool.name', value: 'get_weather' },
          { key: 'gen_ai.tool.call.arguments', value: { city: 'NYC' } },
          { key: 'gen_ai.tool.call.result', value: { tempF: 72 } },
        ])}
      />
    );
    const header = screen.getByText('Tool Call: get_weather').closest('[role="switch"]');
    expect(header).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Arguments')).toBeInTheDocument();
    expect(screen.getByText('Result')).toBeInTheDocument();

    fireEvent.click(header!);
    expect(header).toHaveAttribute('aria-checked', 'false');
    expect(container.querySelector('.KeyValueTable')).not.toBeInTheDocument();
  });

  it('serializes object-valued tool call data before rendering the attribute table', () => {
    const { container } = render(
      <GenAITab
        span={makeSpan([
          { key: 'gen_ai.tool.call.arguments', value: { toString: 'literal' } },
          { key: 'gen_ai.tool.call.result', value: { toString: 'literal' } },
        ])}
      />
    );

    const jsonKeys = [...container.querySelectorAll('.json-markup-key')];
    expect(jsonKeys).toHaveLength(2);
    expect(jsonKeys.every(key => key.textContent === 'toString:')).toBe(true);
  });

  it('renders the tool call ID when present', () => {
    render(<GenAITab span={makeSpan([{ key: 'gen_ai.tool.call.id', value: 'call_1' }])} />);
    expect(screen.getByText('ID')).toBeInTheDocument();
    expect(screen.getByText('call_1')).toBeInTheDocument();
  });

  it('renders an empty tool call ID and an empty tool name as rows', () => {
    render(
      <GenAITab
        span={makeSpan([
          { key: 'gen_ai.tool.call.id', value: '' },
          { key: 'gen_ai.tool.name', value: '' },
        ])}
      />
    );
    expect(screen.getByText('Tool Call')).toBeInTheDocument();
    expect(screen.getByText('ID')).toBeInTheDocument();
    expect(screen.getByText('Name')).toBeInTheDocument();
  });

  it('parses tool call arguments given as a JSON-encoded string into the interactive tree, not raw text', () => {
    const { container } = render(
      <GenAITab
        span={makeSpan([
          { key: 'gen_ai.tool.name', value: 'get_weather' },
          { key: 'gen_ai.tool.call.arguments', value: JSON.stringify({ city: 'NYC' }) },
        ])}
      />
    );
    expect(container.querySelector('.json-markup-key')?.textContent).toContain('city');
    expect(container.querySelector('.json-markup-string')?.textContent).toBe('"NYC"');
  });

  it('renders tool call arguments that fail to parse as JSON as plain text, not a crash', () => {
    render(
      <GenAITab
        span={makeSpan([
          { key: 'gen_ai.tool.name', value: 'get_weather' },
          { key: 'gen_ai.tool.call.arguments', value: 'not valid json' },
        ])}
      />
    );
    expect(screen.getByText('not valid json')).toBeInTheDocument();
  });

  it('renders a Retrieved documents section with its meta fields and one card per document (#4434)', () => {
    render(
      <GenAITab
        span={makeSpan([
          { key: 'gen_ai.operation.name', value: 'retrieval' },
          { key: 'gen_ai.data_source.id', value: 'weather-knowledge-base' },
          { key: 'gen_ai.retrieval.query.text', value: 'What is the weather in Seattle?' },
          { key: 'gen_ai.retrieval.top_k', value: 3 },
          {
            key: 'gen_ai.retrieval.documents',
            value: JSON.stringify([
              { content: 'Seattle weather is rainy and cool.', source_id: 'weather-knowledge-base' },
            ]),
          },
        ])}
      />
    );
    expect(screen.getByText('Retrieved documents')).toBeInTheDocument();
    expect(screen.getByText('What is the weather in Seattle?')).toBeInTheDocument();
    // "weather-knowledge-base" appears twice: as the data source and again as the
    // document's own source_id, which must still surface even though it duplicates it.
    expect(screen.getAllByText('weather-knowledge-base')).toHaveLength(2);
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('Document 1')).toBeInTheDocument();
    expect(screen.getByText('Seattle weather is rainy and cool.')).toBeInTheDocument();
    // source_id isn't a field the renderer fixes in advance - it must still surface.
    expect(screen.getByText('source_id')).toBeInTheDocument();
  });

  it('does not hide retrieval documents behind Other GenAI Attributes (#4434)', () => {
    render(
      <GenAITab
        span={makeSpan([
          { key: 'gen_ai.retrieval.documents', value: [{ content: 'doc one' }, { content: 'doc two' }] },
        ])}
      />
    );
    expect(screen.getByText('Document 1')).toBeInTheDocument();
    expect(screen.getByText('doc one')).toBeInTheDocument();
    expect(screen.getByText('Document 2')).toBeInTheDocument();
    expect(screen.getByText('doc two')).toBeInTheDocument();
    expect(screen.queryByText('Other GenAI Attributes')).not.toBeInTheDocument();
  });

  it('renders a document field that is explicitly null instead of crashing (#4437)', () => {
    render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.retrieval.documents',
            value: JSON.stringify([{ content: 'doc one', score: null }]),
          },
        ])}
      />
    );
    expect(screen.getByText('doc one')).toBeInTheDocument();
    expect(screen.getByText('score')).toBeInTheDocument();
    expect(screen.getByText('null')).toBeInTheDocument();
  });

  it('renders a Retrieved documents section for an explicitly empty documents array (#4437)', () => {
    render(<GenAITab span={makeSpan([{ key: 'gen_ai.retrieval.documents', value: [] }])} />);
    expect(screen.getByText('Retrieved documents')).toBeInTheDocument();
    expect(screen.getByText('No documents returned.')).toBeInTheDocument();
    expect(screen.queryByText('Other GenAI Attributes')).not.toBeInTheDocument();
  });

  it('renders a Memory section for an explicitly empty records array (#4437)', () => {
    render(<GenAITab span={makeSpan([{ key: 'gen_ai.memory.records', value: [] }])} />);
    expect(screen.getByText('Memory')).toBeInTheDocument();
    expect(screen.getByText('No records returned.')).toBeInTheDocument();
    expect(screen.queryByText('Other GenAI Attributes')).not.toBeInTheDocument();
  });

  it('does not claim no documents were returned for a query-only retrieval span', () => {
    render(
      <GenAITab
        span={makeSpan([
          { key: 'gen_ai.retrieval.query.text', value: 'find docs' },
          { key: 'gen_ai.retrieval.top_k', value: 3 },
        ])}
      />
    );
    expect(screen.getByText('Retrieved documents')).toBeInTheDocument();
    expect(screen.getByText('find docs')).toBeInTheDocument();
    expect(screen.queryByText('No documents returned.')).not.toBeInTheDocument();
  });

  it('does not claim no records were returned for a count-only memory span', () => {
    render(<GenAITab span={makeSpan([{ key: 'gen_ai.memory.record.count', value: 3 }])} />);
    expect(screen.getByText('Memory')).toBeInTheDocument();
    expect(screen.getByText('Record count')).toBeInTheDocument();
    expect(screen.queryByText('No records returned.')).not.toBeInTheDocument();
  });

  it('does not render the text "null" for a record whose content is null', () => {
    render(
      <GenAITab
        span={makeSpan([
          { key: 'gen_ai.memory.records', value: JSON.stringify([{ content: null, id: 'r1' }]) },
        ])}
      />
    );
    expect(screen.getByText('Record 1')).toBeInTheDocument();
    expect(screen.getByText('r1')).toBeInTheDocument();
    expect(screen.queryByText('null')).not.toBeInTheDocument();
  });

  it('renders object- and array-valued entry fields as JSON instead of breaking the table', () => {
    render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.retrieval.documents',
            value: JSON.stringify([
              {
                content: 'doc one',
                metadata: { author: 'user', page: 3 },
                'http.request.header.x-trace': [{ a: 1 }],
              },
            ]),
          },
        ])}
      />
    );
    expect(screen.getByText('doc one')).toBeInTheDocument();
    expect(screen.getByText('metadata')).toBeInTheDocument();
    expect(screen.getByText('http.request.header.x-trace')).toBeInTheDocument();
    expect(screen.queryByText('[object Object]')).not.toBeInTheDocument();
  });

  it('does not show a Retrieved documents section for an agent span with only a data source', () => {
    render(
      <GenAITab
        span={makeSpan([
          { key: 'gen_ai.operation.name', value: 'invoke_agent' },
          { key: 'gen_ai.data_source.id', value: 'kb-1' },
        ])}
      />
    );
    expect(screen.queryByText('Retrieved documents')).not.toBeInTheDocument();
    expect(screen.getByText(/Other GenAI Attributes/)).toBeInTheDocument();
  });

  it('does not show the empty line once there is at least one document or record', () => {
    render(
      <GenAITab
        span={makeSpan([
          { key: 'gen_ai.retrieval.documents', value: [{ content: 'doc one' }] },
          { key: 'gen_ai.memory.records', value: [{ content: 'record one' }] },
        ])}
      />
    );
    expect(screen.queryByText('No documents returned.')).not.toBeInTheDocument();
    expect(screen.queryByText('No records returned.')).not.toBeInTheDocument();
  });

  it('renders a memory record whose id is null without crashing', () => {
    render(
      <GenAITab
        span={makeSpan([
          { key: 'gen_ai.memory.records', value: JSON.stringify([{ content: 'r', id: null }]) },
        ])}
      />
    );
    expect(screen.getByText('Record 1')).toBeInTheDocument();
    expect(screen.getByText('id')).toBeInTheDocument();
    expect(screen.getByText('null')).toBeInTheDocument();
  });

  it('renders a Memory section with its meta fields and one card per record (#4434)', () => {
    render(
      <GenAITab
        span={makeSpan([
          { key: 'gen_ai.operation.name', value: 'search_memory' },
          { key: 'gen_ai.memory.store.id', value: 'memory-store-1' },
          { key: 'gen_ai.memory.query.text', value: "What are the user's food preferences?" },
          { key: 'gen_ai.memory.record.count', value: 1 },
          {
            key: 'gen_ai.memory.records',
            value: JSON.stringify([
              {
                content: 'User prefers vegetarian meals and dark mode.',
                id: '90f1f094',
                metadata: { author: 'user' },
              },
            ]),
          },
        ])}
      />
    );
    expect(screen.getByText('Memory')).toBeInTheDocument();
    expect(screen.getByText('memory-store-1')).toBeInTheDocument();
    expect(screen.getByText("What are the user's food preferences?")).toBeInTheDocument();
    expect(screen.getByText('Record 1')).toBeInTheDocument();
    expect(screen.getByText('User prefers vegetarian meals and dark mode.')).toBeInTheDocument();
    // metadata isn't a field the renderer fixes in advance - it must still surface.
    expect(screen.getByText('metadata')).toBeInTheDocument();
  });

  it('shows an empty state when the span has no gen_ai attributes', () => {
    render(<GenAITab span={makeSpan([{ key: 'http.method', value: 'GET' }])} />);
    expect(screen.getByText('No GenAI-specific attributes found on this span.')).toBeInTheDocument();
  });

  it('auto-expands Other GenAI Attributes when it is the only section', () => {
    render(<GenAITab span={makeSpan([{ key: 'gen_ai.conversation.id', value: 'conv-1' }])} />);
    expect(screen.getByText('Other GenAI Attributes').closest('[role="switch"]')).toHaveAttribute(
      'aria-checked',
      'true'
    );
    expect(screen.getByText('gen_ai.conversation.id')).toBeInTheDocument();
    expect(screen.getByText('conv-1')).toBeInTheDocument();
    expect(screen.queryByText('No GenAI-specific attributes found on this span.')).not.toBeInTheDocument();
  });

  it('keeps Other GenAI Attributes collapsed when another section is present and expands it on click', () => {
    render(
      <GenAITab
        span={makeSpan([
          { key: 'gen_ai.provider.name', value: 'openai' },
          { key: 'gen_ai.conversation.id', value: 'conv-1' },
        ])}
      />
    );
    const header = screen.getByText((_, element) => element?.textContent === 'Other GenAI Attributes:');
    expect(header.closest('[role="switch"]')).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(header);
    expect(screen.getByText('Other GenAI Attributes').closest('[role="switch"]')).toHaveAttribute(
      'aria-checked',
      'true'
    );
  });

  describe('ToolsSection', () => {
    it('renders a Tools section and sub-table for a flat OTel FunctionToolDefinition', () => {
      render(
        <GenAITab
          span={makeSpan([
            {
              key: 'gen_ai.tool.definitions',
              value: [{ type: 'function', name: 'get_weather', description: 'Get the current weather.' }],
            },
          ])}
        />
      );
      expect(screen.getByText('Tools')).toBeInTheDocument();
      expect(screen.getByText('get_weather')).toBeInTheDocument();
      expect(screen.getByText('Type')).toBeInTheDocument();
      expect(screen.getByText('function')).toBeInTheDocument();
      expect(screen.getByText('Description')).toBeInTheDocument();
      expect(screen.getByText('Get the current weather.')).toBeInTheDocument();
    });

    it('renders parameter metadata in a structured table', () => {
      const { container } = render(
        <GenAITab
          span={makeSpan([
            {
              key: 'gen_ai.tool.definitions',
              value: [
                {
                  type: 'function',
                  name: 'get_weather',
                  parameters: {
                    type: 'object',
                    properties: {
                      location: { type: 'string', description: 'City to look up' },
                      unit: { type: 'string', enum: ['celsius', 'fahrenheit'] },
                    },
                    required: ['location'],
                  },
                },
              ],
            },
          ])}
        />
      );
      const parameterTable = container.querySelector<HTMLTableElement>('.GenAITab--paramTable');
      expect(parameterTable).toBeInTheDocument();
      expect(parameterTable).toHaveAccessibleName('Parameters for get_weather');
      expect(within(parameterTable!).getByRole('columnheader', { name: 'Parameter' })).toBeInTheDocument();
      expect(within(parameterTable!).getByRole('columnheader', { name: 'Type' })).toBeInTheDocument();
      expect(within(parameterTable!).getByRole('columnheader', { name: 'Required' })).toBeInTheDocument();
      expect(within(parameterTable!).getByRole('columnheader', { name: 'Description' })).toBeInTheDocument();
      expect(screen.getByText('location')).toBeInTheDocument();
      expect(screen.getByText('City to look up')).toBeInTheDocument();
      expect(screen.getByText('Yes')).toBeInTheDocument();
      expect(screen.getByText('No')).toBeInTheDocument();
      expect(screen.getByText('celsius, fahrenheit')).toBeInTheDocument();
      expect(screen.getByText('Full schema').closest('details')).not.toHaveAttribute('open');
    });

    it('falls back to JSON instead of indexing array-valued schema properties as parameter rows', () => {
      const { container } = render(
        <GenAITab
          span={makeSpan([
            {
              key: 'gen_ai.tool.definitions',
              value: [
                { name: 'configure', parameters: { type: 'object', properties: [{ type: 'string' }] } },
              ],
            },
          ])}
        />
      );

      expect(container.querySelector('.GenAITab--paramTable')).not.toBeInTheDocument();
      expect(container.querySelector('.GenAITab--json')).toBeInTheDocument();
    });

    it('serializes non-string enum values without losing their values or crashing', () => {
      render(
        <GenAITab
          span={makeSpan([
            {
              key: 'gen_ai.tool.definitions',
              value: [
                {
                  name: 'configure',
                  parameters: {
                    type: 'object',
                    properties: {
                      value: { enum: [null, { toString: 'literal' }, true, 7] },
                    },
                  },
                },
              ] as unknown as AttributeValue,
            },
          ])}
        />
      );

      expect(screen.getByText('null, {"toString":"literal"}, true, 7')).toBeInTheDocument();
    });

    it('handles enum members that fail JSON serialization without crashing', () => {
      const unserializable = {
        toJSON: () => {
          throw new Error('cannot serialize');
        },
      };
      render(
        <GenAITab
          span={makeSpan([
            {
              key: 'gen_ai.tool.definitions',
              value: [
                {
                  name: 'configure',
                  parameters: { type: 'object', properties: { value: { enum: [unserializable] } } },
                },
              ] as unknown as AttributeValue,
            },
          ])}
        />
      );

      expect(screen.getByText('[unserializable]')).toBeInTheDocument();
    });

    it('keeps an inspectable full schema beside the structured parameter table without mounting it eagerly', async () => {
      const user = userEvent.setup();
      const { container } = render(
        <GenAITab
          span={makeSpan([
            {
              key: 'gen_ai.tool.definitions',
              value: [
                {
                  name: 'search',
                  parameters: {
                    type: 'object',
                    properties: {
                      filter: {
                        anyOf: [{ $ref: '#/$defs/tag' }, { type: 'array', items: { type: 'string' } }],
                      },
                    },
                    required: ['filter'],
                  },
                },
              ],
            },
          ])}
        />
      );

      const fullSchema = screen.getByText('Full schema').closest('details');
      expect(fullSchema).not.toHaveAttribute('open');
      expect(fullSchema?.querySelector('.GenAITab--json')).not.toBeInTheDocument();
      expect(container.querySelector('.GenAITab--paramTable')).toBeInTheDocument();

      await user.click(screen.getByText('Full schema'));

      expect(fullSchema).toHaveAttribute('open');
      expect(fullSchema?.querySelector('.GenAITab--json .json-markup-key')?.textContent).toContain('type');
    });

    it('renders recognised tool configuration fields instead of dropping them', () => {
      render(
        <GenAITab
          span={makeSpan([
            {
              key: 'gen_ai.tool.definitions',
              value: [{ type: 'function', name: 'search', strict: true, max_uses: 2 }],
            },
          ])}
        />
      );

      expect(screen.getByText('strict')).toBeInTheDocument();
      expect(screen.getByText('max_uses')).toBeInTheDocument();
      expect(screen.getByText('true')).toBeInTheDocument();
      expect(screen.getByText('2')).toBeInTheDocument();
    });

    it('safely renders JSON-encoded object-valued metadata and raw fields', () => {
      render(
        <GenAITab
          span={makeSpan([
            {
              key: 'gen_ai.tool.definitions',
              value: JSON.stringify([
                { name: 'configure', custom: { toString: 'literal' } },
                { shape: { toString: 'literal' } },
              ]),
            },
          ])}
        />
      );

      expect(screen.getByText('custom')).toBeInTheDocument();
      expect(screen.getByText('shape')).toBeInTheDocument();
    });

    it('shows a safe placeholder when object-valued metadata cannot be serialized', () => {
      const unserializable = {
        toJSON: () => {
          throw new Error('cannot serialize');
        },
      };
      render(
        <GenAITab
          span={makeSpan([
            {
              key: 'gen_ai.tool.definitions',
              value: [{ name: 'configure', custom: unserializable }] as unknown as AttributeValue,
            },
          ])}
        />
      );

      expect(screen.getByText('[unserializable]')).toBeInTheDocument();
    });

    it('renders colliding nested and outer configuration fields without dropping either one', () => {
      render(
        <GenAITab
          span={makeSpan([
            {
              key: 'gen_ai.tool.definitions',
              value: [
                {
                  type: 'function',
                  strict: false,
                  function: { name: 'search', strict: true },
                },
              ],
            },
          ])}
        />
      );

      expect(screen.getByText('strict')).toBeInTheDocument();
      expect(screen.getByText('function.strict')).toBeInTheDocument();
      expect(screen.getByText('false')).toBeInTheDocument();
      expect(screen.getByText('true')).toBeInTheDocument();
    });

    it('renders tool name and parameters for the OpenAI nested-function format', () => {
      const { container } = render(
        <GenAITab
          span={makeSpan([
            {
              key: 'gen_ai.tool.definitions',
              value: [
                {
                  type: 'function',
                  function: {
                    name: 'get_weather',
                    description: 'Get the current weather',
                    parameters: { type: 'object', properties: { location: { type: 'string' } } },
                  },
                },
              ],
            },
          ])}
        />
      );
      expect(screen.getByText('get_weather')).toBeInTheDocument();
      expect(screen.getByText('Get the current weather')).toBeInTheDocument();
      expect(container.querySelector('.GenAITab--paramTableContainer')).toBeInTheDocument();
    });

    it('renders a tool with no Type row when the type field is absent', () => {
      render(
        <GenAITab
          span={makeSpan([
            {
              key: 'gen_ai.tool.definitions',
              value: [{ name: 'get_weather', description: 'Get weather.', parameters: { type: 'OBJECT' } }],
            },
          ])}
        />
      );
      expect(screen.getByText('get_weather')).toBeInTheDocument();
      expect(screen.queryByText('Type')).not.toBeInTheDocument();
    });

    it('renders Google ADK uppercase OBJECT parameters as a structured table', () => {
      const { container } = render(
        <GenAITab
          span={makeSpan([
            {
              key: 'gen_ai.tool.definitions',
              value: [
                {
                  name: 'get_weather',
                  parameters: {
                    type: 'OBJECT',
                    properties: { location: { type: 'STRING' } },
                  },
                },
              ],
            },
          ])}
        />
      );
      expect(container.querySelector('.GenAITab--paramTable')).toBeInTheDocument();
      expect(screen.getByText('location')).toBeInTheDocument();
    });

    it('renders multiple tools as separate sub-tables', () => {
      render(
        <GenAITab
          span={makeSpan([
            {
              key: 'gen_ai.tool.definitions',
              value: [
                { type: 'function', name: 'get_weather' },
                { type: 'function', name: 'send_email' },
              ],
            },
          ])}
        />
      );
      expect(screen.getByText('get_weather')).toBeInTheDocument();
      expect(screen.getByText('send_email')).toBeInTheDocument();
    });

    it('renders an unrecognised tool entry as key/value rows without a made-up name', () => {
      render(
        <GenAITab
          span={makeSpan([
            {
              key: 'gen_ai.tool.definitions',
              value: [{ something_custom: 'opaque_value' }],
            },
          ])}
        />
      );
      expect(screen.getByText('something_custom')).toBeInTheDocument();
      expect(screen.getByText('opaque_value')).toBeInTheDocument();
      expect(screen.queryByText('Tool', { exact: true })).not.toBeInTheDocument();
    });

    it('keeps an empty raw object inspectable instead of rendering a blank card', () => {
      render(
        <GenAITab span={makeSpan([{ key: 'gen_ai.tool.definitions', value: [{}] as AttributeValue }])} />
      );

      expect(screen.getByText('Value')).toBeInTheDocument();
      expect(screen.queryByText('Tool', { exact: true })).not.toBeInTheDocument();
    });

    it('renders null raw entries without crashing', () => {
      render(
        <GenAITab
          span={makeSpan([{ key: 'gen_ai.tool.definitions', value: [null] as unknown as AttributeValue }])}
        />
      );
      expect(screen.getByText('Value')).toBeInTheDocument();
      expect(screen.getByText('null')).toBeInTheDocument();
      expect(screen.queryByText('Tool', { exact: true })).not.toBeInTheDocument();
    });

    it('lists unnamed tools as Tool in the collapsed summary and supports keyboard toggling', async () => {
      const user = userEvent.setup();
      const getSelection = vi
        .spyOn(window, 'getSelection')
        .mockReturnValue({ isCollapsed: false, toString: () => 'selected tool name' } as Selection);
      render(
        <GenAITab
          span={makeSpan([
            {
              key: 'gen_ai.tool.definitions',
              value: [{ name: 'get_weather' }, { something_custom: 'opaque_value' }],
            },
          ])}
        />
      );
      const toggle = screen.getByRole('button', { name: 'Tools' });
      toggle.focus();
      await user.keyboard('{Enter}');

      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(screen.getByText('get_weather, Tool')).toBeInTheDocument();
      getSelection.mockRestore();
    });

    it('toggles when text is selected elsewhere on the page', async () => {
      const user = userEvent.setup();
      const getSelection = vi
        .spyOn(window, 'getSelection')
        .mockReturnValue({ isCollapsed: false, toString: () => 'selected description' } as Selection);
      render(
        <GenAITab span={makeSpan([{ key: 'gen_ai.tool.definitions', value: [{ name: 'get_weather' }] }])} />
      );

      const toggle = screen.getByRole('button', { name: 'Tools' });
      await user.click(toggle);

      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      getSelection.mockRestore();
    });

    it('shows a useful empty Tools state both open and collapsed', async () => {
      const user = userEvent.setup();
      render(<GenAITab span={makeSpan([{ key: 'gen_ai.tool.definitions', value: [] }])} />);

      const toggle = screen.getByRole('button', { name: 'Tools' });
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByText('No tools defined.')).toBeInTheDocument();
      expect(screen.queryByText('No GenAI-specific attributes found on this span.')).not.toBeInTheDocument();

      await user.click(toggle);

      expect(screen.getByText('No tools defined', { exact: true })).toBeInTheDocument();
    });

    it('bounds a long collapsed summary instead of building an oversized text node', async () => {
      const user = userEvent.setup();
      render(
        <GenAITab
          span={makeSpan([
            {
              key: 'gen_ai.tool.definitions',
              value: [{ name: 'x'.repeat(201) }, { name: 'short_name' }],
            },
          ])}
        />
      );

      await user.click(screen.getByRole('button', { name: 'Tools' }));

      expect(screen.getByText('2 tools')).toBeInTheDocument();
    });

    it('renders malformed tool definitions as raw values instead of hiding them', () => {
      render(<GenAITab span={makeSpan([{ key: 'gen_ai.tool.definitions', value: 'not json at all' }])} />);

      expect(screen.getByText('Value')).toBeInTheDocument();
      expect(screen.getByText('not json at all')).toBeInTheDocument();
    });

    it('does not show gen_ai.tool.definitions in Other GenAI Attributes, proving it is claimed', () => {
      render(
        <GenAITab
          span={makeSpan([
            {
              key: 'gen_ai.tool.definitions',
              value: [{ type: 'function', name: 'ping' }],
            },
          ])}
        />
      );
      expect(
        screen.queryByText((_, element) => element?.textContent === 'Other GenAI Attributes:')
      ).not.toBeInTheDocument();
    });

    it('renders a JSON-encoded string value of gen_ai.tool.definitions by parsing it first', () => {
      render(
        <GenAITab
          span={makeSpan([
            {
              key: 'gen_ai.tool.definitions',
              value: JSON.stringify([{ type: 'function', name: 'get_weather', description: 'Get weather.' }]),
            },
          ])}
        />
      );
      expect(screen.getByText('get_weather')).toBeInTheDocument();
    });

    it('keeps a null description as metadata rather than dropping it', () => {
      render(
        <GenAITab
          span={makeSpan([
            {
              key: 'gen_ai.tool.definitions',
              value: [{ type: 'function', name: 'ping', description: null }] as unknown as AttributeValue,
            },
          ])}
        />
      );
      expect(screen.queryByText('Description')).not.toBeInTheDocument();
      expect(screen.getByText('description')).toBeInTheDocument();
      expect(screen.getByText('null')).toBeInTheDocument();
    });
  });
});

describe('GenAITab defensive fallback for an unrecognized section type', () => {
  // extractGenAiSections can never actually produce a section type outside
  // GenAiSection today - this is defensive code for if that invariant is
  // ever broken (e.g. a new section type added to the registry without a
  // matching case in the dispatcher). Force that path via vi.doMock (unlike
  // vi.mock, not hoisted module-wide) scoped to just this test, combined with
  // resetModules + a dynamic import so the rest of the file keeps using the
  // real extractor.
  afterEach(() => {
    vi.doUnmock('../../../../../utils/genai/sections');
    vi.resetModules();
  });

  it('renders a generic key/value dump instead of nothing for an unrecognized section type', async () => {
    vi.resetModules();
    vi.doMock('../../../../../utils/genai/sections', async () => {
      const actual = await vi.importActual<typeof import('../../../../../utils/genai/sections')>(
        '../../../../../utils/genai/sections'
      );
      return {
        ...actual,
        extractGenAiSections: vi.fn(() => [{ type: 'futureSectionType', data: { someField: 'someValue' } }]),
      };
    });
    const { default: GenAITabWithMock } = await import('.');
    render(<GenAITabWithMock span={makeSpan([])} />);
    expect(screen.getByText('futureSectionType')).toBeInTheDocument();
    expect(screen.getByText('someField')).toBeInTheDocument();
  });
});

describe('GenAITab message collapsing', () => {
  beforeEach(() => {
    localStorage.clear();
    useMessageFormatStore.setState({ overrides: {} });
  });

  function renderConversation() {
    return render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.output.messages',
            value: [
              { role: 'assistant', content: 'First message, long enough to be worth folding.' },
              { role: 'assistant', content: 'Second message.' },
            ],
          },
        ])}
      />
    );
  }

  it('starts expanded, showing the content rather than a preview', () => {
    const { container } = renderConversation();
    expect(container.querySelector('.GenAITab--messagePreview')).toBeNull();
    expect(screen.getAllByRole('button', { expanded: true })).toHaveLength(2);
  });

  it('folds a message to a single identifiable line when collapsed', () => {
    const { container } = renderConversation();
    const messages = container.querySelectorAll('.GenAITab--message');

    fireEvent.click(within(messages[0] as HTMLElement).getByRole('button', { expanded: true }));

    expect(messages[0].querySelector('.GenAITab--messageContent-plain')).toBeNull();
    expect(messages[0].querySelector('.GenAITab--messagePreview')?.textContent).toBe(
      'First message, long enough to be worth folding.'
    );
    // The role stays legible, so a folded message is still placed in the conversation.
    expect(within(messages[0] as HTMLElement).getByText('assistant')).toBeInTheDocument();
  });

  it('collapses only the message whose toggle was used', () => {
    const { container } = renderConversation();
    const messages = container.querySelectorAll('.GenAITab--message');

    fireEvent.click(within(messages[0] as HTMLElement).getByRole('button', { expanded: true }));

    expect(messages[1].querySelector('.GenAITab--messageContent-plain')?.textContent).toBe('Second message.');
    expect(messages[1].querySelector('.GenAITab--messagePreview')).toBeNull();
  });

  it('expands a collapsed message again, restoring the chosen format', () => {
    const { container } = renderConversation();
    const message = container.querySelector('.GenAITab--message') as HTMLElement;
    chooseView(within(message).getByLabelText(/Content format/), 'Markdown');

    fireEvent.click(within(message).getByRole('button', { expanded: true }));
    fireEvent.click(within(message).getByRole('button', { expanded: false }));

    expect(message.querySelector('.GenAITab--messagePreview')).toBeNull();
    expect(shownView(within(message).getByLabelText(/Content format/))).toBe('Markdown');
  });
});

describe('GenAITab media rendering', () => {
  const DATA_URI = 'data:image/png;base64,iVBORw0KGgo=';

  beforeEach(() => {
    localStorage.clear();
    useMessageFormatStore.setState({ overrides: {} });
  });

  function renderMessage(content: string) {
    return render(
      <GenAITab
        span={makeSpan([{ key: 'gen_ai.output.messages', value: [{ role: 'assistant', content }] }])}
      />
    );
  }

  it('offers a remote image link instead of fetching it, and shows where it points', () => {
    const url = 'https://example.com/chart.png';
    const { container } = renderMessage(url);
    expect(shownView(screen.getByLabelText(/Content format/))).toBe('Image');
    expect(screen.getByText('Image link (maybe):')).toBeInTheDocument();
    expect(container.querySelector('img.GenAITab--media')).toBeNull();
    expect(screen.getByRole('button', { name: 'Show image' })).toBeInTheDocument();
    // The value is elided by CSS rather than cut down, so the full URL is in the DOM and
    // in the tooltip while only one line of it is on screen.
    expect(container.querySelector('.GenAITab--revealValue')).toHaveAttribute('title', url);
  });

  it('explains the view it chose on the control itself, without claiming certainty', async () => {
    renderMessage('https://example.com/chart.png');

    fireEvent.mouseOver(viewControl());

    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Image (maybe): recognized from the value alone'
    );
  });

  it('explains a view on its item in the list too', async () => {
    renderMessage('Just a sentence about a cat.png file.');

    fireEvent.mouseOver(
      viewItem(viewControl(), 'Image').querySelector('.GenAITab--formatOption') as HTMLElement
    );

    expect(await screen.findByRole('tooltip')).toHaveTextContent('This part carries no image to show');
  });

  it('renders the image with alt text and a no-referrer policy once the user asks for it', () => {
    const url = 'https://example.com/chart.png';
    const { container } = renderMessage(url);

    fireEvent.click(screen.getByRole('button', { name: 'Show image' }));

    const img = container.querySelector('img.GenAITab--media') as HTMLImageElement | null;
    expect(img?.getAttribute('src')).toBe(url);
    expect(img?.getAttribute('alt')).toBe('Image in message 1 (assistant)');
    expect(img?.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(container.querySelectorAll('.GenAITab--revealButton')).toHaveLength(0);
  });

  it('waits for a click before rendering a remote audio player, then gives it controls', () => {
    const { container } = renderMessage('https://example.com/reply.mp3');
    expect(screen.getByText('Audio clip link (maybe):')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Show audio clip' }));

    const audio = container.querySelector('audio.GenAITab--media');
    expect(audio?.hasAttribute('controls')).toBe(true);
    expect(audio?.getAttribute('aria-label')).toBe('Audio in message 1 (assistant)');
  });

  it('renders an embedded payload immediately, since showing it requests nothing', () => {
    const { container } = renderMessage(DATA_URI);
    expect(container.querySelector('img.GenAITab--media')?.getAttribute('src')).toBe(DATA_URI);
    expect(container.querySelectorAll('.GenAITab--revealButton')).toHaveLength(0);
  });

  it('keeps a data URI out of the Media view, where Plain text shows it in full', () => {
    const { container } = renderMessage(DATA_URI);
    expect(container.querySelector('.GenAITab--messageContent-plain')).toBeNull();

    chooseView(screen.getByLabelText(/Content format/), 'Plain text');

    expect(container.querySelector('.GenAITab--messageContent-plain')?.textContent).toBe(DATA_URI);
  });

  it('switches this message to Plain text when the reader asks for the text instead', () => {
    const url = 'https://example.com/chart.png';
    const { container } = renderMessage(url);

    fireEvent.click(screen.getByRole('button', { name: 'Show text' }));

    expect(shownView(screen.getByLabelText(/Content format/))).toBe('Plain text');
    expect(container.querySelector('.GenAITab--messageContent-plain')?.textContent).toBe(url);
  });

  it('remembers a link it already showed, so a trip through Plain text and back does not ask again', () => {
    const { container } = renderMessage('https://example.com/chart.png');
    fireEvent.click(screen.getByRole('button', { name: 'Show image' }));
    const select = screen.getByLabelText(/Content format/);

    chooseView(select, 'Plain text');
    chooseView(select, 'Image');

    expect(container.querySelector('img.GenAITab--media')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Show image' })).toBeNull();
  });

  it('leaves both media options disabled for a value that is not a media link', () => {
    const { container } = renderMessage('Just a sentence about a cat.png file.');
    expect(shownView(screen.getByLabelText(/Content format/))).toBe('Plain text');
    const control = viewControl();
    expect(viewItem(control, 'Image')).toHaveAttribute('aria-disabled', 'true');
    expect(viewItem(control, 'Audio')).toHaveAttribute('aria-disabled', 'true');
    expect(container.querySelector('.GenAITab--media')).toBeNull();
  });

  it('reports a load failure in place, offering the text as the way on', () => {
    const { container } = renderMessage('https://example.com/broken.png');
    fireEvent.click(screen.getByRole('button', { name: 'Show image' }));

    fireEvent.error(container.querySelector('img.GenAITab--media') as HTMLImageElement);

    expect(container.querySelector('img.GenAITab--media')).toBeNull();
    expect(screen.getByText('Image could not be loaded:')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show text' })).toBeInTheDocument();
  });

  it('does not load a different remote link that reuses the same position', () => {
    // Messages are keyed by position (output-0), so new content arrives at the same
    // component instance. A reader who chose to load one URL has not consented to
    // whatever replaces it, so the offer must come back.
    const { container, rerender } = render(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.output.messages',
            value: [{ role: 'assistant', content: 'https://example.com/first.png' }],
          },
        ])}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show image' }));
    expect(container.querySelector('img.GenAITab--media')).not.toBeNull();

    rerender(
      <GenAITab
        span={makeSpan([
          {
            key: 'gen_ai.output.messages',
            value: [{ role: 'assistant', content: 'https://example.com/second.png' }],
          },
        ])}
      />
    );

    expect(container.querySelector('img.GenAITab--media')).toBeNull();
    expect(screen.getByRole('button', { name: 'Show image' })).toBeInTheDocument();
  });
});
