// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

import { loadLevelsTestTrace, traceOfSpans } from './levelsTestTrace';
import { useSavedTraceGraphOptionsStore } from './store.options';
import TraceGraph from './TraceGraph';
import type { IOtelTrace } from '../../../types/otel';

// These tests draw the graph with the real Digraph of Plexus, which decides whether a graph is drawn.
vi.mock('@jaegertracing/plexus', async () => ({
  ...(await vi.importActual('@jaegertracing/plexus')),
  LayoutManager: (await import('../../../utils/test/StubLayoutManager')).default,
}));

function renderTraceGraph(trace: IOtelTrace, search: string) {
  return render(
    <MemoryRouter initialEntries={[`/trace/abc${search}`]}>
      <TraceGraph
        headerHeight={60}
        trace={trace}
        uiFind={undefined}
        onSearchResults={() => {}}
        useOtelTerms={false}
      />
    </MemoryRouter>
  );
}

// Plexus hides the nodes while it measures them and shows them at their positions when the layout is done.
async function findDrawnNodes(container: HTMLElement) {
  const selector = '.plexus-Digraph--MeasurableHtmlNode';
  await waitFor(() => {
    const nodes = Array.from(container.querySelectorAll<HTMLElement>(selector));
    expect(nodes).not.toHaveLength(0);
    nodes.forEach(node => {
      expect(node.style.visibility).not.toBe('hidden');
      expect(node.style.transform).toMatch(/^translate\(/);
    });
  });
  return Array.from(container.querySelectorAll<HTMLElement>(selector));
}

describe('<TraceGraph> with the Digraph of Plexus', () => {
  const oneSpanTrace = traceOfSpans([
    { id: 'a1', service: 'frontend', name: 'GET /', kind: 'server', start: 0, end: 10 },
  ]);
  const oneServiceTrace = traceOfSpans([
    { id: 'a1', service: 'frontend', name: 'GET /', kind: 'server', start: 0, end: 10 },
    { id: 'a2', parent: 'a1', service: 'frontend', name: 'render', kind: 'internal', start: 1, end: 5 },
  ]);
  const twoRootsTrace = traceOfSpans([
    { id: 'a1', service: 'frontend', name: 'GET /', kind: 'server', start: 0, end: 10 },
    { id: 'b1', service: 'billing', name: 'charge', kind: 'server', start: 20, end: 30 },
  ]);

  beforeEach(() => {
    useSavedTraceGraphOptionsStore.setState({}, true);
  });

  describe('a graph that has no edges', () => {
    it.each([
      [
        'a trace of one service at the Service level',
        oneServiceTrace,
        '?graphDetail=service',
        ['frontend10ms'],
      ],
      [
        'a trace of one service at the Endpoint level',
        oneServiceTrace,
        '?graphDetail=endpoint',
        ['frontendGET /10ms'],
      ],
      [
        'a trace of two root spans in different services at the Service level',
        twoRootsTrace,
        '?graphDetail=service',
        ['frontend10ms', 'billing10ms'],
      ],
    ])('draws the nodes of %s', async (_description, trace, search, expectedNodes) => {
      const { container } = renderTraceGraph(trace, search);

      const nodes = await findDrawnNodes(container);

      expect(nodes.map(node => node.querySelector('.VisitNode')!.textContent)).toEqual(expectedNodes);
      expect(container.querySelectorAll('.plexus-Digraph--SvgEdge')).toHaveLength(0);
    });

    it('draws the one node of the Span level, at which a trace of one span opens', async () => {
      const { container } = renderTraceGraph(oneSpanTrace, '');

      const nodes = await findDrawnNodes(container);

      expect(nodes).toHaveLength(1);
      expect(nodes[0].querySelector('.OpNode--service')).toHaveTextContent('frontend');
      expect(nodes[0].querySelector('.OpNode--op')).toHaveTextContent('GET /');
    });
  });

  it('draws the nodes and the edge of the Span level, at which a trace of one service opens', async () => {
    const { container } = renderTraceGraph(oneServiceTrace, '');

    const nodes = await findDrawnNodes(container);

    expect(nodes.map(node => node.querySelector('.OpNode--op')!.textContent)).toEqual(['GET /', 'render']);
    expect(container.querySelectorAll('.plexus-Digraph--SvgEdge')).toHaveLength(1);
  });

  describe('a trace with failed visits', () => {
    // One of the two visits to cart failed, and the call to the database failed. The visit to billing did
    // not fail, and the internal span of frontend with the status ERROR does not make its visit a failed
    // one.
    const failedVisitsTrace = traceOfSpans([
      { id: 'f1', service: 'frontend', name: 'GET /', kind: 'server', start: 0, end: 100 },
      { id: 'c1', parent: 'f1', service: 'cart', name: 'GET /cart', kind: 'server', start: 10, end: 20 },
      {
        id: 'c2',
        parent: 'f1',
        service: 'cart',
        name: 'GET /cart',
        kind: 'server',
        start: 30,
        end: 40,
        hasError: true,
      },
      { id: 'b1', parent: 'f1', service: 'billing', name: 'charge', kind: 'server', start: 50, end: 60 },
      {
        id: 'f2',
        parent: 'f1',
        service: 'frontend',
        name: 'SELECT',
        kind: 'client',
        start: 70,
        end: 80,
        attributes: { 'db.system': 'postgresql' },
        hasError: true,
      },
      {
        id: 'f3',
        parent: 'f1',
        service: 'frontend',
        name: 'render',
        kind: 'internal',
        start: 85,
        end: 95,
        hasError: true,
      },
    ]);

    it.each([
      ['the Service level', '?graphDetail=service'],
      ['the Endpoint level', '?graphDetail=endpoint'],
      ['the Service level colored by time', '?graphDetail=service&graphColor=time'],
      ['the Service level colored by self time', '?graphDetail=service&graphColor=selftime'],
    ])('marks the failed nodes and the edges into them at %s', async (_description, search) => {
      const { container } = renderTraceGraph(failedVisitsTrace, search);

      const nodes = await findDrawnNodes(container);

      const pillOf = (service: string) =>
        nodes
          .find(node => node.querySelector('.VisitNode--service strong')!.textContent === service)!
          .querySelector('.VisitNode--errors');
      expect(pillOf('cart')).toHaveTextContent(/^1$/);
      expect(pillOf('cart')).toHaveAttribute('title', '1 of 2 visits failed');
      expect(pillOf('postgresql')).toHaveTextContent(/^1$/);
      expect(pillOf('postgresql')).toHaveAttribute('title', '1 of 1 visit failed');
      expect(pillOf('frontend')).not.toBeInTheDocument();
      expect(pillOf('billing')).not.toBeInTheDocument();
      // The layer of the borders draws an outline for frontend and for billing only. The red outline of a
      // failed node is a style of the node.
      expect(
        Array.from(container.querySelectorAll('.TraceGraph--dag rect'), border =>
          border.getAttribute('class')
        )
      ).toEqual(['VisitNode--border', 'VisitNode--border']);
      expect(nodes.map(node => node.querySelector('.VisitNode')!.getAttribute('class'))).toEqual([
        'VisitNode',
        'VisitNode is-error',
        'VisitNode',
        'VisitNode is-synthetic is-error',
      ]);
      expect(
        Array.from(container.querySelectorAll('.plexus-Digraph--SvgEdge'), edge =>
          edge.classList.contains('is-error')
        )
      ).toEqual([true, false, true]);
    });

    it('marks no node and no edge at the Span level', async () => {
      const { container } = renderTraceGraph(failedVisitsTrace, '?graphDetail=span');

      await findDrawnNodes(container);

      // The Span level draws the two spans of cart as one node.
      expect(container.querySelectorAll('.plexus-Digraph--SvgEdge')).toHaveLength(4);
      expect(container.querySelector('.is-error')).not.toBeInTheDocument();
      expect(container.querySelector('.VisitNode--errors')).not.toBeInTheDocument();
    });

    it('puts the pill on the instance whose visit failed, when the nodes are split by instance', async () => {
      const failedVisitOnOneInstanceTrace = traceOfSpans([
        { id: 'f1', service: 'frontend', name: 'GET /', kind: 'server', start: 0, end: 100 },
        {
          id: 'c1',
          parent: 'f1',
          service: 'cart',
          instance: 'i-1',
          name: 'GET /cart',
          kind: 'server',
          start: 10,
          end: 20,
        },
        {
          id: 'c2',
          parent: 'f1',
          service: 'cart',
          instance: 'i-2',
          name: 'GET /cart',
          kind: 'server',
          start: 30,
          end: 40,
          hasError: true,
        },
      ]);
      const { container } = renderTraceGraph(
        failedVisitOnOneInstanceTrace,
        '?graphDetail=service&graphSplitByInstance=on'
      );

      const nodes = await findDrawnNodes(container);

      // The first line of each node: the service, the instance and the pill.
      expect(
        nodes.map(node =>
          Array.from(node.querySelector('.VisitNode--service')!.children, part => part.textContent)
        )
      ).toEqual([['frontend'], ['cart', 'i-1'], ['cart', 'i-2', '1']]);
      expect(nodes[2].querySelector('.VisitNode--instance + .VisitNode--errors')).toBeInTheDocument();
    });

    it.each([
      ['the Service level', '?graphDetail=service', ['Call', 'Messages only', 'Failed'], 1],
      ['the Endpoint level', '?graphDetail=endpoint', ['Call', 'Messages only', 'Failed'], 1],
      ['the Span level', '?graphDetail=span', ['ChildOf', 'Non-Blocking'], 0],
    ])(
      'explains the red of a failure in the help at %s only',
      async (_description, search, edgeLegend, failureLegendCount) => {
        renderTraceGraph(failedVisitsTrace, search);

        await userEvent.click(screen.getByTestId('help-icon'));

        const help = screen.getByTestId('help-content');
        expect(
          Array.from(help.querySelectorAll('.TraceGraph--legendText'), text => text.textContent)
        ).toEqual(edgeLegend);
        expect(help.querySelectorAll('.TraceGraph--legendLine.is-error')).toHaveLength(failureLegendCount);
        expect(help.querySelectorAll('.VisitNode--legendNode.is-error')).toHaveLength(failureLegendCount);
      }
    );
  });

  it('puts the Display button before the graph in the graph wrapper', () => {
    const { container } = renderTraceGraph(oneServiceTrace, '');

    const [first, second] = Array.from(container.querySelector('.TraceGraph--graphWrapper')!.children);

    expect(first).toContainElement(screen.getByRole('button', { name: 'Display' }));
    expect(second).toHaveClass('TraceGraph--dag');
  });

  it('changes the coloring of the nodes from the keyboard alone', async () => {
    const user = userEvent.setup();
    const { container } = renderTraceGraph(loadLevelsTestTrace(), '');
    const fillOfCart = async () => {
      const cart = (await findDrawnNodes(container)).find(node => node.textContent.startsWith('cart'))!;
      return cart.querySelector('.VisitNode--body')!.getAttribute('style');
    };
    expect(await fillOfCart()).toMatch(/var\(--span-color-\d+\) 80%/);

    await user.tab();
    expect(screen.getByRole('button', { name: 'Display' })).toHaveFocus();
    await user.keyboard('{Enter}');
    await user.tab();
    expect(screen.getByRole('radio', { name: 'Services' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('checkbox', { name: 'Split by instance' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Help: Split by instance' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('radio', { name: 'Service' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');

    expect(screen.getByRole('radio', { name: 'Time' })).toBeChecked();
    // cart takes 40% of the trace, which is above the 20% that gives the full color.
    expect(await fillOfCart()).toContain('var(--feedback-error) 100%');
  });
});
