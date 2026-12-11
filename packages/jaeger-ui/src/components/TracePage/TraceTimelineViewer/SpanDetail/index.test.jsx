// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

vi.mock('../utils');

import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom';

import DetailState from './DetailState';
import SpanDetail from './index';
import { formatDuration, formatDurationCompact } from '../utils';
import { makeAttributes } from '../../../../model/attributes';
import { specToTrace } from '../../../../model/test/materializer-otlp';

vi.mock('./AccordionAttributes', () => {
  return mockDefault(function MockAccordionAttributes({ data, isOpen, label, onToggle }) {
    return (
      <div
        data-testid={`accordian-keyvalues-${label.toLowerCase()}`}
        data-open={String(isOpen)}
        data-keys={data
          .entries()
          .map(entry => entry.key)
          .join(',')}
      >
        <button type="button" onClick={onToggle} data-testid={`toggle-${label.toLowerCase()}`}>
          Toggle {label}
        </button>
      </div>
    );
  });
});

vi.mock('./AccordionEvents', () => {
  return mockDefault(function MockAccordionEvents({ onToggle, onItemToggle }) {
    return (
      <div data-testid="accordian-logs">
        <button type="button" onClick={onToggle} data-testid="toggle-logs">
          Toggle Logs
        </button>
        <button type="button" onClick={() => onItemToggle('test-log')} data-testid="toggle-log-item">
          Toggle Log Item
        </button>
      </div>
    );
  });
});

vi.mock('./AccordionLinks', () => {
  return mockDefault(function MockAccordionLinks({ onToggle }) {
    return (
      <div data-testid="accordion-links">
        <button type="button" onClick={onToggle} data-testid="toggle-links">
          Toggle Links
        </button>
      </div>
    );
  });
});

vi.mock('./AccordionText', () => {
  return mockDefault(function MockAccordionText({ onToggle }) {
    return (
      <div data-testid="accordian-warnings">
        <button type="button" onClick={onToggle} data-testid="toggle-warnings">
          Toggle Warnings
        </button>
      </div>
    );
  });
});

// The mock replaces the tab and keeps the label of the tab.
vi.mock('./GenAITab', async importOriginal => ({
  ...(await importOriginal()),
  default: function MockGenAITab() {
    return <div data-testid="genai-tab">GenAI Tab</div>;
  },
}));

const { isGenAISpanMock } = vi.hoisted(() => ({
  isGenAISpanMock: vi.fn(() => false),
}));
vi.mock('../../../../utils/genai', () => ({
  isGenAISpan: isGenAISpanMock,
}));

const traceSpec = {
  traceID: 'abcdef0123456789abcdef0123456789',
  serviceName: 'frontend',
  spans: [
    {
      spanID: 'request',
      name: 'GET /orders',
      startTime: 5,
      duration: 1000,
      events: [{ name: 'request started', timestamp: 10 }],
      warnings: ['Warning 1'],
      links: [{ spanID: 'linked-span', traceID: '0123456789abcdef0123456789abcdef' }],
    },
  ],
};

describe('<SpanDetail>', () => {
  let props;
  let span;
  let detailState;

  beforeEach(() => {
    formatDuration.mockReset();
    formatDuration.mockImplementation(duration => `duration:${duration}`);
    formatDurationCompact.mockReset();
    formatDurationCompact.mockImplementation(duration => `compact:${duration}`);

    const trace = specToTrace(traceSpec);
    [span] = trace.spans;

    detailState = new DetailState().toggleEvents().toggleResource().toggleLinks().toggleAttributes();

    props = {
      detailState,
      span,
      traceStartTime: trace.startTime,
      currentViewRangeTime: [0, 100],
      traceDuration: trace.duration,
      eventItemToggle: jest.fn(),
      eventsToggle: jest.fn(),
      resourceToggle: jest.fn(),
      attributesToggle: jest.fn(),
      warningsToggle: jest.fn(),
      spanFieldsToggle: jest.fn(),
      scopeToggle: jest.fn(),
      linksToggle: jest.fn(),
      focusSpan: jest.fn(),
      linksGetter: jest.fn(),
    };
  });

  // The labels of the overview items, in the order of the line.
  const overviewLabels = () =>
    Array.from(
      screen.getByRole('group', { name: 'Span overview' }).querySelectorAll('.LabeledList--label'),
      label => label.textContent
    );

  // The first span of the trace of `traceSpec`, with the given fields of the spec changed.
  const spanWith = specFields =>
    specToTrace({ ...traceSpec, spans: [{ ...traceSpec.spans[0], ...specFields }] }).spans[0];

  it('renders no title of the span', () => {
    render(<SpanDetail {...props} />);
    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.queryByText(span.name)).toBeNull();
  });

  it('shows the start and the duration in the overview of a span without a kind or a status', () => {
    render(<SpanDetail {...props} />);

    expect(overviewLabels()).toEqual(['Start', 'Duration']);
    const overview = within(screen.getByRole('group', { name: 'Span overview' }));
    expect(overview.getByText(`+duration:${span.relativeStartTime}`)).toBeInTheDocument();
    expect(overview.getByText(`compact:${span.duration}`)).toBeInTheDocument();
  });

  it('shows the absolute start time when the pointer is over the start', async () => {
    const spanAtKnownTime = spanWith({ startTime: 1700000000123000 });
    render(<SpanDetail {...props} span={spanAtKnownTime} />);

    fireEvent.mouseEnter(screen.getByText(`+duration:${spanAtKnownTime.relativeStartTime}`));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('November 14 2023, 22:13:20.123');
  });

  it('shows the kind in lower case and the status after the duration', () => {
    render(<SpanDetail {...props} span={spanWith({ kind: 'client', status: { code: 'ok' } })} />);

    expect(overviewLabels()).toEqual(['Start', 'Duration', 'Kind', 'Status']);
    expect(within(screen.getByRole('group', { name: 'Span overview' })).getByText('client')).toBeVisible();
  });

  it.each(['error', 'ok'])('shows the %s status code of the span as a pill of that status', code => {
    render(<SpanDetail {...props} span={spanWith({ status: { code } })} />);

    expect(within(screen.getByRole('group', { name: 'Span overview' })).getByText(code)).toHaveClass(
      'StatusPill',
      `is-${code}`
    );
  });

  it('shows the status message on its own line under the overview items', () => {
    const status = { code: 'error', message: 'connection refused' };
    render(<SpanDetail {...props} span={spanWith({ status })} />);

    const message = within(screen.getByRole('group', { name: 'Span overview' })).getByText(status.message);
    expect(message.closest('.LabeledList')).toBeNull();
  });

  it('renders the span fields accordion below the scope and triggers toggle callback with span ID', () => {
    const spanWithFields = { ...spanWith({ scope: { name: 'library' } }), traceState: 'vendor=value' };
    render(<SpanDetail {...props} span={spanWithFields} />);

    const spanAccordion = screen.getByTestId('accordian-keyvalues-span');
    expect(spanAccordion).toHaveAttribute('data-keys', 'trace_state');
    expect(screen.getByTestId('accordian-keyvalues-scope').compareDocumentPosition(spanAccordion)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );

    fireEvent.click(screen.getByTestId('toggle-span'));
    expect(props.spanFieldsToggle).toHaveBeenCalledWith(span.spanID);
  });

  it('opens the span fields accordion when the detail state says so', () => {
    const spanWithFields = { ...span, traceState: 'vendor=value' };
    const { rerender } = render(<SpanDetail {...props} span={spanWithFields} />);
    expect(screen.getByTestId('accordian-keyvalues-span')).toHaveAttribute('data-open', 'false');

    rerender(
      <SpanDetail {...props} span={spanWithFields} detailState={props.detailState.toggleSpanFields()} />
    );
    expect(screen.getByTestId('accordian-keyvalues-span')).toHaveAttribute('data-open', 'true');
  });

  it('renders no span fields accordion for a span without a trace state or flags', () => {
    render(<SpanDetail {...props} span={spanWith({ kind: 'client', status: { code: 'error' } })} />);
    expect(screen.queryByTestId('accordian-keyvalues-span')).toBeNull();
  });

  it('renders span tags accordian and triggers toggle callback with span ID', () => {
    render(<SpanDetail {...props} />);

    const tagsAccordian = screen.getByTestId('accordian-keyvalues-tags');
    expect(tagsAccordian).toBeInTheDocument();

    const toggleButton = screen.getByTestId('toggle-tags');
    fireEvent.click(toggleButton);

    expect(props.attributesToggle).toHaveBeenCalledWith(span.spanID);
  });

  it('renders the scope accordion below the resource and triggers toggle callback with span ID', () => {
    const [scopedSpan] = specToTrace({
      ...traceSpec,
      spans: [{ ...traceSpec.spans[0], scope: { name: 'library', version: '1.2.3' } }],
    }).spans;
    render(<SpanDetail {...props} span={scopedSpan} />);

    const scopeAccordion = screen.getByTestId('accordian-keyvalues-scope');
    expect(scopeAccordion).toHaveAttribute('data-keys', 'name,version');
    expect(screen.getByTestId('accordian-keyvalues-process').compareDocumentPosition(scopeAccordion)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );

    fireEvent.click(screen.getByTestId('toggle-scope'));
    expect(props.scopeToggle).toHaveBeenCalledWith(scopedSpan.spanID);
  });

  it('renders no scope accordion for a span without a scope', () => {
    render(<SpanDetail {...props} />);
    expect(screen.queryByTestId('accordian-keyvalues-scope')).toBeNull();
  });

  it('renders process tags accordian and triggers toggle callback with span ID', () => {
    render(<SpanDetail {...props} />);

    const processAccordian = screen.getByTestId('accordian-keyvalues-process');
    expect(processAccordian).toBeInTheDocument();

    const toggleButton = screen.getByTestId('toggle-process');
    fireEvent.click(toggleButton);

    expect(props.resourceToggle).toHaveBeenCalledWith(span.spanID);
  });

  it('renders logs accordian and triggers both main toggle and item toggle callbacks', () => {
    render(<SpanDetail {...props} />);

    const logsAccordian = screen.getByTestId('accordian-logs');
    expect(logsAccordian).toBeInTheDocument();

    const toggleButton = screen.getByTestId('toggle-logs');
    fireEvent.click(toggleButton);
    expect(props.eventsToggle).toHaveBeenCalledWith(span.spanID);

    const logItemButton = screen.getByTestId('toggle-log-item');
    fireEvent.click(logItemButton);
    expect(props.eventItemToggle).toHaveBeenCalledWith(span.spanID, 'test-log');
  });

  it('renders warnings accordian and triggers toggle callback with span ID', () => {
    render(<SpanDetail {...props} />);

    const warningsAccordian = screen.getByTestId('accordian-warnings');
    expect(warningsAccordian).toBeInTheDocument();

    const toggleButton = screen.getByTestId('toggle-warnings');
    fireEvent.click(toggleButton);

    expect(props.warningsToggle).toHaveBeenCalledWith(span.spanID);
  });

  it('renders references accordian and triggers toggle callback with span ID', () => {
    render(<SpanDetail {...props} />);

    const referencesAccordian = screen.getByTestId('accordion-links');
    expect(referencesAccordian).toBeInTheDocument();

    const toggleButton = screen.getByTestId('toggle-links');
    fireEvent.click(toggleButton);

    expect(props.linksToggle).toHaveBeenCalledWith(span.spanID);
  });

  describe('IDs line', () => {
    const parentAndChildSpec = {
      ...traceSpec,
      spans: [
        { spanID: '00000000000000a1', name: 'GET /orders', startTime: 5, duration: 1000 },
        {
          spanID: '00000000000000b2',
          parentSpanID: '00000000000000a1',
          name: 'SELECT',
          startTime: 10,
          duration: 100,
        },
      ],
    };

    // The second child has the parent of the first child, and the grandchild has another parent.
    const twoChildrenAndGrandchildSpec = {
      ...parentAndChildSpec,
      spans: [
        ...parentAndChildSpec.spans,
        {
          spanID: '00000000000000c3',
          parentSpanID: '00000000000000a1',
          name: 'INSERT',
          startTime: 200,
          duration: 100,
        },
        {
          spanID: '00000000000000d4',
          parentSpanID: '00000000000000c3',
          name: 'COMMIT',
          startTime: 210,
          duration: 10,
        },
      ],
    };

    // ClickToCopy copies the text of a textarea that it adds to the document for the copy command.
    let copiedTexts;

    beforeEach(() => {
      copiedTexts = [];
      document.execCommand = vi.fn(() => copiedTexts.push(document.querySelector('textarea').value));
    });

    afterEach(() => {
      delete document.execCommand;
    });

    const idsLineOf = span => {
      render(<SpanDetail {...props} span={span} />);
      return screen.getByText(span.spanID).closest('.SpanDetail--debugInfo');
    };

    it('shows the full span ID, then the full parent ID, and nothing else', () => {
      const [, child] = specToTrace(parentAndChildSpec).spans;

      expect(idsLineOf(child).textContent).toBe(' 00000000000000b2 00000000000000a1');
    });

    it('shows only the span ID for a span without a parent', () => {
      const [parent] = specToTrace(parentAndChildSpec).spans;

      expect(idsLineOf(parent).textContent).toBe(' 00000000000000a1');
    });

    it('copies the full ID on a click on its value, and has no other button', () => {
      const [parent, child] = specToTrace(parentAndChildSpec).spans;
      const line = within(idsLineOf(child));

      expect(line.getAllByRole('button').map(button => button.textContent)).toEqual([
        child.spanID,
        parent.spanID,
      ]);

      fireEvent.click(line.getByText(child.spanID));
      fireEvent.click(line.getByText(parent.spanID));
      expect(copiedTexts).toEqual([child.spanID, parent.spanID]);
    });

    it('does not show the ID of another span as copied after a click on the ID of the first span', () => {
      const [parent, child] = specToTrace(parentAndChildSpec).spans;
      const { rerender } = render(<SpanDetail {...props} span={parent} />);

      fireEvent.click(screen.getByText(parent.spanID));
      expect(screen.getByRole('button', { name: 'Copied to clipboard' })).toHaveTextContent(parent.spanID);

      // The same SpanDetail shows the next span, as it does in the side panel.
      rerender(<SpanDetail {...props} span={child} />);
      expect(screen.getByText(child.spanID)).toHaveAccessibleName('Copy to clipboard');
    });

    it('does not show the parent ID of another span as copied after a click on the parent ID of the first span', () => {
      const [parent, child, secondChild, grandchild] = specToTrace(twoChildrenAndGrandchildSpec).spans;
      const { rerender } = render(<SpanDetail {...props} span={child} />);

      fireEvent.click(screen.getByText(parent.spanID));
      expect(screen.getByRole('button', { name: 'Copied to clipboard' })).toHaveTextContent(parent.spanID);

      rerender(<SpanDetail {...props} span={grandchild} />);
      expect(screen.getByText(secondChild.spanID)).toHaveAccessibleName('Copy to clipboard');
    });

    it('keeps the parent ID shown as copied when the next span has the same parent', () => {
      const [parent, child, secondChild] = specToTrace(twoChildrenAndGrandchildSpec).spans;
      const { rerender } = render(<SpanDetail {...props} span={child} />);

      fireEvent.click(screen.getByText(parent.spanID));

      rerender(<SpanDetail {...props} span={secondChild} />);
      expect(screen.getByText(parent.spanID)).toHaveAccessibleName('Copied to clipboard');
    });
  });

  describe('GenAI tab', () => {
    beforeEach(() => {
      isGenAISpanMock.mockReset();
    });

    it('does not show the GenAI tab when the span has no gen_ai.* attributes', () => {
      isGenAISpanMock.mockReturnValue(false);
      render(<SpanDetail {...props} />);
      expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    });

    it('shows the GenAI tab when the span has recognized gen_ai.* attributes', () => {
      isGenAISpanMock.mockReturnValue(true);
      Object.defineProperty(span, 'attributes', {
        value: makeAttributes([{ key: 'gen_ai.provider.name', value: 'openai' }]),
      });
      render(<SpanDetail {...props} />);
      expect(screen.getByRole('tab', { name: 'GenAI' })).toBeInTheDocument();
    });

    it('shows the operation of the span in the label of the GenAI tab', () => {
      isGenAISpanMock.mockReturnValue(true);
      Object.defineProperty(span, 'attributes', {
        value: makeAttributes([
          { key: 'gen_ai.provider.name', value: 'openai' },
          { key: 'gen_ai.operation.name', value: 'chat' },
        ]),
      });
      render(<SpanDetail {...props} />);
      expect(screen.getByRole('tab', { name: 'GenAI: chat' })).toBeInTheDocument();
    });

    it('renders the tab bar in the small size, with the class that its compact styles select', () => {
      isGenAISpanMock.mockReturnValue(true);
      Object.defineProperty(span, 'attributes', {
        value: makeAttributes([{ key: 'gen_ai.provider.name', value: 'openai' }]),
      });
      const { container } = render(<SpanDetail {...props} />);
      expect(container.firstElementChild).toHaveClass('SpanDetail--tabs', 'ant-tabs-small');
    });

    it('does not show the GenAI tab when all gen_ai.* attributes are unrecognized', () => {
      isGenAISpanMock.mockReturnValue(true);
      Object.defineProperty(span, 'attributes', {
        value: makeAttributes([{ key: 'gen_ai.unrecognized', value: 'low signal' }]),
      });
      render(<SpanDetail {...props} />);
      expect(screen.queryByRole('tab')).not.toBeInTheDocument();
      expect(screen.getByTestId('accordian-keyvalues-tags')).toBeInTheDocument();
    });

    it('renders no tab bar for a non-GenAI span — content is shown directly', () => {
      isGenAISpanMock.mockReturnValue(false);
      render(<SpanDetail {...props} />);
      expect(screen.queryByRole('tab')).not.toBeInTheDocument();
      expect(screen.getByTestId('accordian-keyvalues-tags')).toBeInTheDocument();
    });

    it('shows the overview above the details of a non-GenAI span', () => {
      isGenAISpanMock.mockReturnValue(false);
      render(<SpanDetail {...props} />);
      const overview = screen.getByRole('group', { name: 'Span overview' });
      expect(overview.compareDocumentPosition(screen.getByTestId('accordian-keyvalues-tags'))).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING
      );
    });

    it('shows the tab bar first, with the GenAI tab before the Details tab', () => {
      isGenAISpanMock.mockReturnValue(true);
      Object.defineProperty(span, 'attributes', {
        value: makeAttributes([{ key: 'gen_ai.provider.name', value: 'openai' }]),
      });
      render(<SpanDetail {...props} />);

      expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual(['GenAI', 'Details']);
      const overview = screen.getByRole('group', { name: 'Span overview' });
      expect(screen.getByRole('tablist').compareDocumentPosition(overview)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING
      );
    });

    it('shows the overview as the first line of both tabs', () => {
      isGenAISpanMock.mockReturnValue(true);
      Object.defineProperty(span, 'attributes', {
        value: makeAttributes([{ key: 'gen_ai.provider.name', value: 'openai' }]),
      });
      render(<SpanDetail {...props} />);

      const genAIPanel = within(screen.getByRole('tabpanel'));
      expect(
        genAIPanel
          .getByRole('group', { name: 'Span overview' })
          .compareDocumentPosition(genAIPanel.getByTestId('genai-tab'))
      ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

      fireEvent.click(screen.getByRole('tab', { name: 'Details' }));
      const detailsPanel = within(screen.getByRole('tabpanel'));
      expect(
        detailsPanel
          .getByRole('group', { name: 'Span overview' })
          .compareDocumentPosition(detailsPanel.getByTestId('accordian-keyvalues-tags'))
      ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });

    it('shows the IDs line as the last line of both tabs', () => {
      isGenAISpanMock.mockReturnValue(true);
      Object.defineProperty(span, 'attributes', {
        value: makeAttributes([{ key: 'gen_ai.provider.name', value: 'openai' }]),
      });
      render(<SpanDetail {...props} />);

      const genAIPanel = screen.getByRole('tabpanel');
      expect(within(genAIPanel).getByTestId('genai-tab')).toBeInTheDocument();
      expect(genAIPanel.lastElementChild).toHaveClass('SpanDetail--debugInfo');
      expect(genAIPanel.lastElementChild.textContent).toBe(` ${span.spanID}`);

      fireEvent.click(screen.getByRole('tab', { name: 'Details' }));
      const detailsPanel = screen.getByRole('tabpanel');
      expect(within(detailsPanel).getByTestId('accordian-keyvalues-tags')).toBeInTheDocument();
      expect(detailsPanel.lastElementChild).toHaveClass('SpanDetail--debugInfo');
      expect(detailsPanel.lastElementChild.textContent).toBe(` ${span.spanID}`);
    });

    it('defaults to the GenAI tab for a GenAI span, now that it has real content', () => {
      isGenAISpanMock.mockReturnValue(true);
      Object.defineProperty(span, 'attributes', {
        value: makeAttributes([{ key: 'gen_ai.provider.name', value: 'openai' }]),
      });
      render(<SpanDetail {...props} />);
      expect(screen.getByRole('tab', { name: 'GenAI' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('tab', { name: 'Details' })).toHaveAttribute('aria-selected', 'false');
    });
  });
});
