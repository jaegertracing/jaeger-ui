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
