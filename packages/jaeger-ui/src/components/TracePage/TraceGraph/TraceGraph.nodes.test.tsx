// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

import { loadLevelsTestTrace } from './levelsTestTrace';
import { useSavedTraceGraphOptionsStore } from './store.options';
import TraceGraph from './TraceGraph';
import { traceOfSpans } from '../../../model/test/traceOfSpans';
import type { IOtelTrace } from '../../../types/otel';

// These tests draw the graph with the real Digraph of Plexus, which decides whether a graph is drawn.
vi.mock('@jaegertracing/plexus', async () => ({
  ...(await vi.importActual('@jaegertracing/plexus')),
  LayoutManager: (await import('../../../utils/test/StubLayoutManager')).default,
}));

function traceGraphOf(trace: IOtelTrace, search: string) {
  return (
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

function renderTraceGraph(trace: IOtelTrace, search: string) {
  return render(traceGraphOf(trace, search));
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
  const oneSpanTrace = traceOfSpans([{ id: 'a1', service: 'frontend', name: 'GET /', start: 0, end: 10 }]);
  const oneServiceTrace = traceOfSpans([
    { id: 'a1', service: 'frontend', name: 'GET /', start: 0, end: 10 },
    { id: 'a2', parent: 'a1', service: 'frontend', name: 'render', kind: 'internal', start: 1, end: 5 },
  ]);
  const twoRootsTrace = traceOfSpans([
    { id: 'a1', service: 'frontend', name: 'GET /', start: 0, end: 10 },
    { id: 'b1', service: 'billing', name: 'charge', start: 20, end: 30 },
  ]);

  // The labels of the nodes that are drawn, which Plexus draws only after it has measured them.
  function nodeLabelsOf(container: HTMLElement) {
    return Array.from(container.querySelectorAll('.plexus-Digraph--MeasurableHtmlNode')).map(
      node => node.querySelector('.MergedServiceNode')!.textContent
    );
  }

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

      expect(nodes.map(node => node.querySelector('.MergedServiceNode')!.textContent)).toEqual(expectedNodes);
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

  describe('a trace with failed calls', () => {
    // One of the two calls to cart failed, and the call to the database failed. The call to billing did not
    // fail, and the internal span of frontend with the status ERROR does not give its service node an error.
    const failedCallsTrace = traceOfSpans([
      { id: 'f1', service: 'frontend', name: 'GET /', start: 0, end: 100 },
      { id: 'c1', parent: 'f1', service: 'cart', name: 'GET /cart', start: 10, end: 20 },
      {
        id: 'c2',
        parent: 'f1',
        service: 'cart',
        name: 'GET /cart',
        start: 30,
        end: 40,
        hasError: true,
      },
      { id: 'b1', parent: 'f1', service: 'billing', name: 'charge', start: 50, end: 60 },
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

    it('marks the failed nodes and the edges into them at the Service level', async () => {
      const { container } = renderTraceGraph(failedCallsTrace, '?graphDetail=service');

      const nodes = await findDrawnNodes(container);

      const errorsOf = (service: string) =>
        nodes
          .find(node => node.querySelector('.MergedServiceNode--service strong')!.textContent === service)!
          .querySelector('.MergedServiceNode--statistics .MergedServiceNode--errors');
      expect(errorsOf('cart')).toHaveTextContent('1 error');
      expect(errorsOf('postgresql')).toHaveTextContent('1 error');
      expect(errorsOf('frontend')).not.toBeInTheDocument();
      expect(errorsOf('billing')).not.toBeInTheDocument();
      // The layer of the borders draws a border for frontend and for billing only. The red outline of a
      // failed node is a style of the node.
      expect(
        Array.from(container.querySelectorAll('.TraceGraph--dag rect'), border =>
          border.getAttribute('class')
        )
      ).toEqual(['MergedServiceNode--border', 'MergedServiceNode--border']);
      expect(nodes.map(node => node.querySelector('.MergedServiceNode')!.getAttribute('class'))).toEqual([
        'MergedServiceNode',
        'MergedServiceNode is-error',
        'MergedServiceNode',
        'MergedServiceNode is-synthetic is-error',
      ]);
      expect(
        Array.from(container.querySelectorAll('.plexus-Digraph--SvgEdge'), edge =>
          edge.classList.contains('is-error')
        )
      ).toEqual([true, false, true]);
    });

    it('marks no node and no edge at the Span level', async () => {
      const { container } = renderTraceGraph(failedCallsTrace, '?graphDetail=span');

      await findDrawnNodes(container);

      // The Span level draws the two spans of cart as one node.
      expect(container.querySelectorAll('.plexus-Digraph--SvgEdge')).toHaveLength(4);
      expect(container.querySelector('.is-error')).not.toBeInTheDocument();
      expect(container.querySelector('.MergedServiceNode--errors')).not.toBeInTheDocument();
    });

    it('marks the node of a root span that failed, which has no caller', async () => {
      const failedRootTrace = traceOfSpans([
        { id: 'f1', service: 'frontend', name: 'GET /', start: 0, end: 10, hasError: true },
      ]);
      const { container } = renderTraceGraph(failedRootTrace, '?graphDetail=service');

      const [root] = await findDrawnNodes(container);

      expect(root.querySelector('.MergedServiceNode')).toHaveClass('is-error');
    });
  });

  describe('the call order', () => {
    // The graph lists tokens and users, the nodes under auth, before billing. billing is called before
    // users, and at the same instant as tokens, which is deeper.
    const callOrderTrace = traceOfSpans([
      { id: 'e1', service: 'gateway', name: 'GET /', start: 0, end: 100 },
      { id: 'a1', parent: 'e1', service: 'auth', name: 'check', start: 5, end: 40 },
      { id: 'a2', parent: 'a1', service: 'tokens', name: 'read', start: 10, end: 15 },
      { id: 'd1', parent: 'a1', service: 'users', name: 'find', start: 20, end: 25 },
      { id: 'b1', parent: 'e1', service: 'billing', name: 'charge', start: 10, end: 40 },
      { id: 'c1', parent: 'b1', service: 'ledger', name: 'post', start: 20, end: 25 },
    ]);

    // The name and the badge of each node that is drawn. Plexus draws a badge in an element of its own,
    // which it moves to the place of the node.
    async function findNamesAndBadges(container: HTMLElement, nameSelector: string) {
      const nodes = await findDrawnNodes(container);
      const badgeAt = new Map(
        Array.from(container.querySelectorAll('.CallOrderBadge'), badge => [
          badge.closest<HTMLElement>('.plexus-Digraph--Node')!.style.transform,
          badge.textContent,
        ])
      );
      return nodes.map(node => [
        node.querySelector(nameSelector)!.textContent,
        badgeAt.get(node.style.transform),
      ]);
    }

    it('numbers the nodes of the Service level in the order of the calls', async () => {
      const { container } = renderTraceGraph(callOrderTrace, '?graphDetail=service&graphCallOrder=on');

      expect(await findNamesAndBadges(container, '.MergedServiceNode--service strong')).toEqual([
        ['gateway', '1'],
        ['auth', '2'],
        ['tokens', '4'],
        ['users', '6'],
        ['billing', '3'],
        ['ledger', '5'],
      ]);
    });

    it('numbers the nodes of the Span level in the order of the calls', async () => {
      const { container } = renderTraceGraph(callOrderTrace, '?graphDetail=span&graphCallOrder=on');

      expect(await findNamesAndBadges(container, '.OpNode--op')).toEqual([
        ['GET /', '1'],
        ['check', '2'],
        ['read', '4'],
        ['find', '6'],
        ['charge', '3'],
        ['post', '5'],
      ]);
    });

    it.each([
      ['explains the badge in the help while the option is on', '?graphCallOrder=on', 1],
      ['does not explain the badge in the help while the option is off', '', 0],
    ])('%s', async (_description, search, legendCount) => {
      renderTraceGraph(callOrderTrace, search);

      await userEvent.click(screen.getByTestId('help-icon'));

      expect(screen.getByTestId('help-content').querySelectorAll('.CallOrderBadge')).toHaveLength(
        legendCount
      );
    });
  });

  it('puts the Display button before the graph in the graph wrapper', () => {
    const { container } = renderTraceGraph(oneServiceTrace, '');

    const [first, second] = Array.from(container.querySelector('.TraceGraph--graphWrapper')!.children);

    expect(first).toContainElement(screen.getByRole('button', { name: 'Display' }));
    expect(second).toHaveClass('TraceGraph--dag');
  });

  it('draws the nodes of the trace that replaces the trace drawn before', async () => {
    const { container, rerender } = renderTraceGraph(oneServiceTrace, '?graphDetail=service');
    expect(await findDrawnNodes(container)).toHaveLength(1);
    const billingTrace = traceOfSpans(
      [{ id: 'b1', service: 'billing', name: 'charge', start: 0, end: 10 }],
      '7d2a1f3b0c9e4d8f7a6b5c4d3e2f1a0b'
    );

    rerender(traceGraphOf(billingTrace, '?graphDetail=service'));

    await waitFor(() => expect(nodeLabelsOf(container)).toEqual(['billing10ms']));
    await findDrawnNodes(container);
  });

  it('changes the coloring of the nodes from the keyboard alone', async () => {
    const user = userEvent.setup();
    const { container } = renderTraceGraph(loadLevelsTestTrace(), '');
    const fillOfCart = async () => {
      const cart = (await findDrawnNodes(container)).find(node => node.textContent.startsWith('cart'))!;
      return cart.querySelector('.MergedServiceNode--body')!.getAttribute('style');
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
    expect(screen.getByRole('checkbox', { name: 'Combine repeated nodes' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Help: Combine repeated nodes' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('radio', { name: 'Service' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');

    expect(screen.getByRole('radio', { name: 'Time' })).toBeChecked();
    // cart takes 40% of the trace, which is above the 20% that gives the full color.
    expect(await fillOfCart()).toContain('var(--feedback-error) 100%');
  });
});
