// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

vi.mock('../utils');

const { getSpanLinksMock } = vi.hoisted(() => ({
  getSpanLinksMock: vi.fn(() => []),
}));

vi.mock('../../../../model/link-patterns', () => ({
  getSpanLinks: getSpanLinksMock,
}));

const { getConfigMock } = vi.hoisted(() => ({
  getConfigMock: vi.fn(() => ({ forbidNewPage: false })),
}));

vi.mock('../../../../utils/config/get-config', () => ({
  default: getConfigMock,
}));

import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom';

import DetailState from './DetailState';
import SpanDetail from './index';
import { formatDuration, formatDurationCompact } from '../utils';
import { makeAttributes } from '../../../../model/attributes';
import { specToTrace } from '../../../../model/test/materializer-otlp';

vi.mock('./AccordionAttributes', () => {
  return mockDefault(function MockAccordionAttributes({ data, isOpen, label, onToggle, valueRenderers }) {
    return (
      <div
        data-testid={`accordian-keyvalues-${label.toLowerCase()}`}
        data-open={String(isOpen)}
        data-keys={data
          .entries()
          .map(entry => entry.key)
          .join(',')}
      >
        {valueRenderers &&
          data.entries().map(({ key, value }) => (
            <span key={key} data-testid={`rendered-${label.toLowerCase()}-${key}`}>
              {valueRenderers.get(key)?.(value, { mode: 'full', attributeKey: key }).node}
            </span>
          ))}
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

vi.mock('../../../common/CopyIcon', () => {
  return mockDefault(function MockCopyIcon({ copyText }) {
    return (
      <button type="button" data-testid="copy-icon" data-copy-text={copyText}>
        Copy
      </button>
    );
  });
});

vi.mock('./GenAITab', () => {
  return mockDefault(function MockGenAITab() {
    return <div data-testid="genai-tab">GenAI Tab</div>;
  });
});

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
    getSpanLinksMock.mockReset();
    getSpanLinksMock.mockReturnValue([]);
    getConfigMock.mockReset();
    getConfigMock.mockReturnValue({ forbidNewPage: false });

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

  it('renders the component successfully without errors', () => {
    render(<SpanDetail {...props} />);
    expect(screen.getByRole('heading', { level: 2 })).toBeInTheDocument();
  });

  it('displays the service and operation in the heading with the timeline label tooltip', () => {
    render(<SpanDetail {...props} />);
    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading).toHaveTextContent(span.resource.serviceName);
    expect(heading).toHaveTextContent(span.name);
    expect(heading).toHaveAttribute('title', `${span.resource.serviceName}::${span.name}`);
  });

  it('renders overview items with duration and start time beside the heading', () => {
    render(<SpanDetail {...props} />);

    // Check that service name is in the heading
    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading).toHaveTextContent(span.resource.serviceName);
    expect(heading).toHaveTextContent(span.name);

    // Scope all overview assertions to the overview list to prevent false positives
    // if the same text appears elsewhere in the component tree
    const overview = screen.getByRole('group', { name: 'Span overview' });
    const { getByText } = within(overview);

    // Check labels
    expect(getByText('Duration:')).toBeInTheDocument();
    expect(getByText('Start Time:')).toBeInTheDocument();

    // Check that the mocked formatted values are rendered
    expect(getByText(`compact:${span.duration}`)).toBeInTheDocument();
    expect(getByText(`duration:${span.relativeStartTime}`)).toBeInTheDocument();
  });

  it('renders the span fields accordion above the tabs and triggers toggle callback with span ID', () => {
    isGenAISpanMock.mockReturnValueOnce(true);
    Object.defineProperty(span, 'attributes', {
      value: makeAttributes([{ key: 'gen_ai.provider.name', value: 'openai' }]),
    });
    render(<SpanDetail {...props} />);

    const spanAccordion = screen.getByTestId('accordian-keyvalues-span');
    expect(spanAccordion).toHaveAttribute('data-keys', 'kind');
    expect(screen.getByRole('tablist').compareDocumentPosition(spanAccordion)).toBe(
      Node.DOCUMENT_POSITION_PRECEDING
    );

    fireEvent.click(screen.getByTestId('toggle-span'));
    expect(props.spanFieldsToggle).toHaveBeenCalledWith(span.spanID);
  });

  it('opens the span fields accordion when the detail state says so', () => {
    const { rerender } = render(<SpanDetail {...props} />);
    expect(screen.getByTestId('accordian-keyvalues-span')).toHaveAttribute('data-open', 'false');

    rerender(<SpanDetail {...props} detailState={props.detailState.toggleSpanFields()} />);
    expect(screen.getByTestId('accordian-keyvalues-span')).toHaveAttribute('data-open', 'true');
  });

  it.each(['error', 'ok'])('shows the %s status code of the span as a pill of that status', code => {
    const [spanWithStatus] = specToTrace({
      ...traceSpec,
      spans: [{ ...traceSpec.spans[0], status: { code } }],
    }).spans;
    render(<SpanDetail {...props} span={spanWithStatus} />);

    expect(within(screen.getByTestId('rendered-span-status.code')).getByText(code)).toHaveClass(
      'StatusPill',
      `is-${code}`
    );
    expect(screen.getByTestId('rendered-span-kind')).toBeEmptyDOMElement();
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

  it('renders copy icon with deep link URL containing the span ID parameter', () => {
    render(<SpanDetail {...props} />);

    const copyIcon = screen.getByTestId('copy-icon');
    const copyText = copyIcon.getAttribute('data-copy-text');

    expect(copyIcon).toBeInTheDocument();
    expect(copyText).toContain(`?uiFind=${props.span.spanID}`);
  });

  it('renders configured span-scoped links next to the deep link', () => {
    getSpanLinksMock.mockReturnValue([
      {
        url: 'https://logs.example.com/?trace=trace1&span=span1',
        text: 'Open span logs',
      },
      {
        url: 'https://metrics.example.com/?op=GET',
        text: 'Open span metrics',
      },
    ]);

    render(<SpanDetail {...props} />);

    const logsLink = screen.getByRole('link', { name: 'Open span logs' });
    expect(logsLink).toHaveAttribute('href', 'https://logs.example.com/?trace=trace1&span=span1');
    expect(logsLink).toHaveAttribute('title', 'Open span logs');
    expect(logsLink).toHaveAttribute('target', '_blank');
    expect(logsLink).toHaveAttribute('rel', 'noopener noreferrer');

    const metricsLink = screen.getByRole('link', { name: 'Open span metrics' });
    expect(metricsLink).toHaveAttribute('href', 'https://metrics.example.com/?op=GET');
    expect(metricsLink).toHaveAttribute('target', '_blank');
    expect(metricsLink).toHaveAttribute('rel', 'noopener noreferrer');

    const copyIcon = screen.getByTestId('copy-icon');
    expect(copyIcon.compareDocumentPosition(logsLink)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('omits target="_blank" on span-scoped links when forbidNewPage is true', () => {
    getConfigMock.mockReturnValue({ forbidNewPage: true });
    getSpanLinksMock.mockReturnValue([
      {
        url: 'https://logs.example.com/?trace=trace1&span=span1',
        text: 'Open span logs',
      },
    ]);

    render(<SpanDetail {...props} />);

    const logsLink = screen.getByRole('link', { name: 'Open span logs' });
    expect(logsLink).not.toHaveAttribute('target');
    expect(logsLink).toHaveAttribute('rel', 'noopener noreferrer');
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
