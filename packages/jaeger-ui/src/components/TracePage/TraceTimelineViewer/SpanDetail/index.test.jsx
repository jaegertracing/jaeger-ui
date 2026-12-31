// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

vi.mock('../utils');
vi.mock('../../../../utils/tracking', async importOriginal => ({
  ...(await importOriginal()),
  isWaEnabled: true,
  trackEvent: vi.fn(),
}));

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
import { act, render, screen, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom';

import DetailState from './DetailState';
import SpanDetail from './index';
import { formatDuration, formatDurationCompact } from '../utils';
import { makeAttributes } from '../../../../model/attributes';
import { specToTrace } from '../../../../model/test/materializer-otlp';
import { trackEvent } from '../../../../utils/tracking';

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

function SpanDetailWithTabState(props) {
  const [detailState, setDetailState] = React.useState(props.detailState);
  const tabSelect = (spanID, tabKey) => {
    props.tabSelect(spanID, tabKey);
    setDetailState(detailState.selectTab(tabKey));
  };
  return <SpanDetail {...props} detailState={detailState} tabSelect={tabSelect} />;
}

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

    detailState = new DetailState().toggleResource().toggleAttributes();

    props = {
      detailState,
      span,
      traceStartTime: trace.startTime,
      currentViewRangeTime: [0, 100],
      traceDuration: trace.duration,
      eventItemToggle: jest.fn(),
      resourceToggle: jest.fn(),
      attributesToggle: jest.fn(),
      warningsToggle: jest.fn(),
      spanFieldsToggle: jest.fn(),
      scopeToggle: jest.fn(),
      tabSelect: jest.fn(),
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

  it('renders warnings accordian and triggers toggle callback with span ID', () => {
    render(<SpanDetail {...props} />);

    const warningsAccordian = screen.getByTestId('accordian-warnings');
    expect(warningsAccordian).toBeInTheDocument();

    const toggleButton = screen.getByTestId('toggle-warnings');
    fireEvent.click(toggleButton);

    expect(props.warningsToggle).toHaveBeenCalledWith(span.spanID);
  });

  describe('Events and Links tabs', () => {
    const tabLabels = () => screen.getAllByRole('tab').map(tab => tab.textContent);

    const threeEvents = [
      { name: 'request started', timestamp: 10 },
      { name: 'cache miss', timestamp: 20 },
      { name: 'request finished', timestamp: 30 },
    ];

    // A trace whose span `caller` has a link to the span `linked` of the same trace.
    const linkedSpec = {
      ...traceSpec,
      spans: [
        { spanID: 'linked', name: 'publish', startTime: 5, duration: 10 },
        { spanID: 'caller', name: 'consume', startTime: 20, duration: 10, links: [{ spanID: 'linked' }] },
      ],
    };

    it('gives a span with events and links both tabs after Details, with the counts in the labels', () => {
      render(<SpanDetail {...props} span={spanWith({ events: threeEvents })} useOtelTerms />);
      expect(tabLabels()).toEqual(['Details', 'Events (3)', 'Links (1)']);
      expect(screen.getByRole('tab', { name: 'Details' })).toHaveAttribute('aria-selected', 'true');
    });

    it('calls the tabs Logs and References with the legacy terms', () => {
      render(<SpanDetail {...props} span={spanWith({ events: threeEvents })} useOtelTerms={false} />);
      expect(tabLabels()).toEqual(['Details', 'Logs (3)', 'References (1)']);
    });

    it.each([
      ['events', { links: [] }, ['Details', 'Events (1)']],
      ['links', { events: [] }, ['Details', 'Links (1)']],
    ])('gives a span that has only %s that one tab beside Details', (_name, specFields, labels) => {
      render(<SpanDetail {...props} span={spanWith(specFields)} useOtelTerms />);
      expect(tabLabels()).toEqual(labels);
    });

    it('draws no tab bar for a span with neither events nor links', () => {
      render(<SpanDetail {...props} span={spanWith({ events: [], links: [] })} />);
      expect(screen.queryByRole('tablist')).toBeNull();
      expect(screen.getByTestId('accordian-keyvalues-tags')).toBeInTheDocument();
    });

    it('gives a GenAI span with neither events nor links only the GenAI and Details tabs', () => {
      isGenAISpanMock.mockReturnValue(true);
      const genAISpan = spanWith({
        events: [],
        links: [],
        attributes: [{ key: 'gen_ai.provider.name', value: 'openai' }],
      });
      render(<SpanDetail {...props} span={genAISpan} />);
      expect(tabLabels()).toEqual(['GenAI', 'Details']);
      isGenAISpanMock.mockReset();
    });

    it('shows the events without the overview or the IDs line when the Events tab is chosen', () => {
      render(<SpanDetailWithTabState {...props} useOtelTerms />);
      expect(screen.queryByText(/request started/)).toBeNull();
      expect(screen.getByRole('group', { name: 'Span overview' })).toBeInTheDocument();
      expect(screen.getByRole('tabpanel').querySelector('.SpanDetail--debugInfo')).not.toBeNull();

      fireEvent.click(screen.getByRole('tab', { name: 'Events (1)' }));
      const eventsPanel = within(screen.getByRole('tabpanel'));
      const eventItem = eventsPanel.getByText(/request started/);
      expect(screen.queryByRole('group', { name: 'Span overview' })).toBeNull();
      expect(screen.getByRole('tabpanel').querySelector('.SpanDetail--debugInfo')).toBeNull();

      fireEvent.click(eventItem);
      expect(props.eventItemToggle).toHaveBeenCalledWith(span.spanID, span.events[0]);
    });

    it('opens the events that the detail state lists as opened', () => {
      const [first, second] = spanWith({ events: threeEvents }).events;
      const spanWithEvents = { ...span, events: [first, second] };
      render(
        <SpanDetail
          {...props}
          span={spanWithEvents}
          detailState={props.detailState.toggleEventItem(second).selectTab('events')}
          useOtelTerms
        />
      );

      expect(screen.getByText(/request started/).parentElement).toHaveAttribute('data-open', 'false');
      expect(screen.getByText(/cache miss/).parentElement).toHaveAttribute('data-open', 'true');
    });

    it('shows the links without the overview or the IDs line, and focuses the linked span when a link is chosen', () => {
      const [linked, caller] = specToTrace(linkedSpec).spans;
      render(<SpanDetailWithTabState {...props} span={caller} useOtelTerms />);
      expect(screen.getByRole('group', { name: 'Span overview' })).toBeInTheDocument();
      expect(screen.getByRole('tabpanel').querySelector('.SpanDetail--debugInfo')).not.toBeNull();

      fireEvent.click(screen.getByRole('tab', { name: 'Links (1)' }));
      const linksPanel = within(screen.getByRole('tabpanel'));
      expect(screen.queryByRole('group', { name: 'Span overview' })).toBeNull();
      expect(screen.getByRole('tabpanel').querySelector('.SpanDetail--debugInfo')).toBeNull();
      fireEvent.click(linksPanel.getByText(linked.name));
      expect(props.focusSpan).toHaveBeenCalledWith(linked.spanID);
    });

    it('opens on the tab that the detail state holds', () => {
      render(<SpanDetail {...props} detailState={props.detailState.selectTab('events')} useOtelTerms />);
      expect(screen.getByRole('tab', { name: 'Events (1)' })).toHaveAttribute('aria-selected', 'true');
      expect(within(screen.getByRole('tabpanel')).getByText(/request started/)).toBeInTheDocument();
    });

    it('reports the chosen tab with the span ID and shows that tab only when the detail state holds it', () => {
      render(<SpanDetail {...props} useOtelTerms />);
      fireEvent.click(screen.getByRole('tab', { name: 'Links (1)' }));
      expect(props.tabSelect.mock.calls).toEqual([[span.spanID, 'links']]);
      expect(screen.getByRole('tab', { name: 'Details' })).toHaveAttribute('aria-selected', 'true');
    });

    it('opens on the first tab when the detail state holds the key of a tab that the span lacks', () => {
      render(
        <SpanDetail
          {...props}
          span={spanWith({ events: [] })}
          detailState={props.detailState.selectTab('events')}
          useOtelTerms
        />
      );
      expect(tabLabels()).toEqual(['Details', 'Links (1)']);
      expect(screen.getByRole('tab', { name: 'Details' })).toHaveAttribute('aria-selected', 'true');
      expect(
        within(screen.getByRole('tabpanel')).getByRole('group', { name: 'Span overview' })
      ).toBeInTheDocument();
    });

    it('shows each span on the tab of its own detail state', () => {
      const { rerender } = render(
        <SpanDetail {...props} detailState={props.detailState.selectTab('events')} useOtelTerms />
      );
      expect(screen.getByRole('tab', { name: 'Events (1)' })).toHaveAttribute('aria-selected', 'true');

      const [, otherSpan] = specToTrace({
        ...traceSpec,
        spans: [traceSpec.spans[0], { ...traceSpec.spans[0], spanID: 'other' }],
      }).spans;
      rerender(<SpanDetail {...props} span={otherSpan} useOtelTerms />);
      expect(screen.getByRole('tab', { name: 'Details' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('tab', { name: 'Events (1)' })).toHaveAttribute('aria-selected', 'false');
    });

    describe('height of the tabs', () => {
      // The observers that the detail creates, each with its callback and the elements it observes.
      let observers;

      beforeEach(() => {
        observers = [];
        vi.stubGlobal(
          'ResizeObserver',
          vi.fn().mockImplementation(function (callback) {
            const observer = { callback, observed: [], unobserve: vi.fn(), disconnect: vi.fn() };
            observer.observe = element => observer.observed.push(element);
            observers.push(observer);
            return observer;
          })
        );
      });

      afterEach(() => {
        vi.unstubAllGlobals();
      });

      // The observer of the element that holds both the tab bar and the chosen tab. antd observes
      // parts of the tab bar with an observer of its own, and none of those parts holds a tab.
      const tabsObserver = () =>
        observers.find(({ observed }) =>
          observed.some(
            element =>
              element.contains(screen.getByRole('tablist')) && element.contains(screen.getByRole('tabpanel'))
          )
        );

      it('asks the timeline to measure the detail of the span again when the height changes', () => {
        const onDetailMeasure = jest.fn();
        window.addEventListener('jaeger:detail-measure', onDetailMeasure);
        const { unmount } = render(<SpanDetail {...props} useOtelTerms />);
        const observer = tabsObserver();
        expect(observer.observed[0]).toContainElement(screen.getByRole('tabpanel'));

        act(() => observer.callback());
        window.removeEventListener('jaeger:detail-measure', onDetailMeasure);
        expect(onDetailMeasure).toHaveBeenCalledTimes(1);

        unmount();
        expect(observer.disconnect).toHaveBeenCalled();
      });

      it('observes the tabs of a span that gets its second tab while its detail is shown', () => {
        const onDetailMeasure = jest.fn();
        window.addEventListener('jaeger:detail-measure', onDetailMeasure);
        const { rerender } = render(<SpanDetail {...props} span={spanWith({ events: [], links: [] })} />);
        rerender(<SpanDetail {...props} span={spanWith({ links: [] })} />);

        act(() => tabsObserver().callback());
        window.removeEventListener('jaeger:detail-measure', onDetailMeasure);
        expect(onDetailMeasure).toHaveBeenCalledTimes(1);
      });

      it('observes nothing for a detail without a tab bar', () => {
        render(<SpanDetail {...props} span={spanWith({ events: [], links: [] })} />);
        expect(observers).toEqual([]);
      });
    });

    describe('analytics', () => {
      beforeEach(() => {
        trackEvent.mockClear();
        isGenAISpanMock.mockReturnValue(true);
        // A span with every tab: GenAI, Details, Events (1) and Links (1).
        render(
          <SpanDetailWithTabState
            {...props}
            span={spanWith({ attributes: [{ key: 'gen_ai.provider.name', value: 'openai' }] })}
            useOtelTerms
          />
        );
      });

      afterEach(() => {
        isGenAISpanMock.mockReset();
      });

      it('reports the choice of the Events tab once', () => {
        fireEvent.click(screen.getByRole('tab', { name: 'Events (1)' }));
        expect(trackEvent.mock.calls).toEqual([['jaeger/ux/trace/timeline/logs', 'open']]);
        expect(props.tabSelect.mock.calls).toEqual([[props.span.spanID, 'events']]);
      });

      it('reports the choice of the Links tab once', () => {
        fireEvent.click(screen.getByRole('tab', { name: 'Links (1)' }));
        expect(trackEvent.mock.calls).toEqual([['jaeger/ux/trace/timeline/references', 'open']]);
      });

      it('reports nothing for the choice of the Details tab or of the GenAI tab', () => {
        fireEvent.click(screen.getByRole('tab', { name: 'Details' }));
        // The name of the GenAI tab starts with the name of the icon of the span.
        fireEvent.click(screen.getByRole('tab', { name: /GenAI$/ }));
        expect(screen.getByRole('tab', { name: /GenAI$/ })).toHaveAttribute('aria-selected', 'true');
        expect(trackEvent).not.toHaveBeenCalled();
      });
    });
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

  it('renders configured span-scoped links in the IDs line after the span ID', () => {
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

    const spanIdButton = screen.getByText(props.span.spanID);
    const idsLine = spanIdButton.closest('.SpanDetail--debugInfo');
    const logsLink = within(idsLine).getByRole('link', { name: 'Open span logs' });
    expect(logsLink).toHaveAttribute('href', 'https://logs.example.com/?trace=trace1&span=span1');
    expect(logsLink).toHaveAttribute('title', 'Open span logs');
    expect(logsLink).toHaveAttribute('target', '_blank');
    expect(logsLink).toHaveAttribute('rel', 'noopener noreferrer');

    const metricsLink = within(idsLine).getByRole('link', { name: 'Open span metrics' });
    expect(metricsLink).toHaveAttribute('href', 'https://metrics.example.com/?op=GET');
    expect(metricsLink).toHaveAttribute('target', '_blank');
    expect(metricsLink).toHaveAttribute('rel', 'noopener noreferrer');

    expect(spanIdButton.compareDocumentPosition(logsLink)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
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
      expect(screen.queryByRole('tab', { name: 'GenAI' })).not.toBeInTheDocument();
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
      expect(screen.queryByRole('tab', { name: 'GenAI' })).not.toBeInTheDocument();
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

      expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual([
        'GenAI',
        'Details',
        'Logs (1)',
        'References (1)',
      ]);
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
      render(<SpanDetailWithTabState {...props} />);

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
      render(<SpanDetailWithTabState {...props} />);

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
