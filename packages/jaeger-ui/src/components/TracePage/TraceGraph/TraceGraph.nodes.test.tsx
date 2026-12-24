// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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

  describe('the call order', () => {
    // The graph lists tokens and users, the nodes under auth, before billing. billing is called before
    // users, and at the same instant as tokens, which is deeper.
    const callOrderTrace = traceOfSpans([
      { id: 'e1', service: 'gateway', name: 'GET /', kind: 'server', start: 0, end: 100 },
      { id: 'a1', parent: 'e1', service: 'auth', name: 'check', kind: 'server', start: 5, end: 40 },
      { id: 'a2', parent: 'a1', service: 'tokens', name: 'read', kind: 'server', start: 10, end: 15 },
      { id: 'd1', parent: 'a1', service: 'users', name: 'find', kind: 'server', start: 20, end: 25 },
      { id: 'b1', parent: 'e1', service: 'billing', name: 'charge', kind: 'server', start: 10, end: 40 },
      { id: 'c1', parent: 'b1', service: 'ledger', name: 'post', kind: 'server', start: 20, end: 25 },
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

    async function toggleCallOrder() {
      fireEvent.mouseEnter(screen.getByRole('button', { name: 'Display' }));
      await userEvent.click(await screen.findByRole('checkbox', { name: 'Call order' }));
    }

    it('draws no badge while the option is off', async () => {
      const { container } = renderTraceGraph(callOrderTrace, '?graphDetail=service');

      await findDrawnNodes(container);

      expect(container.querySelector('.CallOrderBadge')).not.toBeInTheDocument();
    });

    it('numbers the nodes of the Service level in the order of the calls', async () => {
      const { container } = renderTraceGraph(callOrderTrace, '?graphDetail=service&graphCallOrder=on');

      expect(await findNamesAndBadges(container, '.VisitNode--service strong')).toEqual([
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

    it('lets the pointer through the element of a badge to the node below it', async () => {
      const { container } = renderTraceGraph(callOrderTrace, '?graphCallOrder=on');
      await findDrawnNodes(container);

      const badge = container.querySelector('.CallOrderBadge')!;

      expect(badge.closest('.plexus-Digraph--Node')).toHaveStyle({ pointerEvents: 'none' });
    });

    it('adds and removes the badges on the nodes that are drawn', async () => {
      const { container } = renderTraceGraph(callOrderTrace, '?graphDetail=service');
      const nodes = await findDrawnNodes(container);

      await toggleCallOrder();

      await waitFor(() => expect(container.querySelectorAll('.CallOrderBadge')).toHaveLength(6));
      // The same elements show that Plexus did not draw the graph again.
      const nodesWithBadges = await findDrawnNodes(container);
      expect(nodesWithBadges).toHaveLength(nodes.length);
      nodesWithBadges.forEach((node, index) => expect(node).toBe(nodes[index]));

      await toggleCallOrder();

      await waitFor(() => expect(container.querySelector('.CallOrderBadge')).not.toBeInTheDocument());
      nodes.forEach(node => expect(node).toBeInTheDocument());
    });

    it('turns the option on from the keyboard alone', async () => {
      const user = userEvent.setup();
      const { container } = renderTraceGraph(callOrderTrace, '?graphDetail=service');
      await findDrawnNodes(container);

      await user.tab();
      await user.keyboard('{Enter}');
      // The stops before the option are the level, the two checkboxes of the Nodes group, each followed by
      // its help icon, and the coloring.
      for (let stop = 0; stop < 7; stop++) await user.tab();
      expect(screen.getByRole('checkbox', { name: 'Call order' })).toHaveFocus();
      await user.keyboard(' ');

      expect(screen.getByRole('checkbox', { name: 'Call order' })).toBeChecked();
      await waitFor(() => expect(container.querySelectorAll('.CallOrderBadge')).toHaveLength(6));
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

  describe('repeated nodes', () => {
    // frontend calls cart and billing, billing calls cart twice, of which one call fails, and cart calls
    // an instance of itself.
    const repeatedNodesTrace = traceOfSpans([
      { id: 'f1', service: 'frontend', name: 'GET /', kind: 'server', start: 0, end: 100 },
      {
        id: 'c1',
        parent: 'f1',
        service: 'cart',
        instance: 'i-1',
        name: 'GET',
        kind: 'server',
        start: 10,
        end: 20,
      },
      {
        id: 'c4',
        parent: 'c1',
        service: 'cart',
        instance: 'i-2',
        name: 'GET',
        kind: 'server',
        start: 12,
        end: 18,
      },
      { id: 'b1', parent: 'f1', service: 'billing', name: 'charge', kind: 'server', start: 30, end: 90 },
      {
        id: 'c2',
        parent: 'b1',
        service: 'cart',
        instance: 'i-1',
        name: 'GET',
        kind: 'server',
        start: 40,
        end: 50,
      },
      {
        id: 'c3',
        parent: 'b1',
        service: 'cart',
        instance: 'i-1',
        name: 'GET',
        kind: 'server',
        start: 60,
        end: 70,
        hasError: true,
      },
    ]);
    const textsOf = (container: HTMLElement, selector: string) =>
      Array.from(container.querySelectorAll(selector), element => element.textContent);

    it('combines them and labels the edges when the option is turned on from the keyboard alone', async () => {
      const user = userEvent.setup();
      const { container } = renderTraceGraph(repeatedNodesTrace, '');
      expect(textsOf(container, '.VisitNode--service')).toEqual([
        'frontend',
        'cart',
        'cart',
        'billing',
        'cart1',
      ]);
      expect(container.querySelector('.TraceGraph--edgeLabel')).not.toBeInTheDocument();

      await user.tab();
      await user.keyboard('{Enter}');
      // The stops before the option are the level, the split by instance and its help icon.
      for (let stop = 0; stop < 4; stop++) await user.tab();
      expect(screen.getByRole('checkbox', { name: 'Combine repeated nodes' })).toHaveFocus();
      await user.keyboard(' ');

      expect(screen.getByRole('checkbox', { name: 'Combine repeated nodes' })).toBeChecked();
      await findDrawnNodes(container);
      expect(textsOf(container, '.VisitNode--service')).toEqual(['frontend', 'cart1', 'billing']);
      // The edges from frontend to cart and to billing are one hop each, and the edge from cart to itself
      // is one hop too.
      await waitFor(() => expect(textsOf(container, '.TraceGraph--edgeLabel')).toEqual(['×2 · 1 err']));
      expect(container.querySelector('.TraceGraph--edgeLabel')).toHaveClass('is-error');
    });

    it('draws a label that is not red for an edge on which no hop failed', async () => {
      const { container } = renderTraceGraph(loadLevelsTestTrace(), '?graphCombineRepeatedNodes=on');

      await waitFor(() => expect(textsOf(container, '.TraceGraph--edgeLabel')).toEqual(['×3', '×2']));
      expect(container.querySelector('.TraceGraph--edgeLabel.is-error')).not.toBeInTheDocument();
    });
  });

  it('changes the direction from the keyboard alone, and draws the graph again', async () => {
    const user = userEvent.setup();
    const { container } = renderTraceGraph(loadLevelsTestTrace(), '');
    const nodesBefore = await findDrawnNodes(container);

    await user.tab();
    await user.keyboard('{Enter}');
    // The stops are one for each radio group, one for each checkbox and one for each help icon. The help
    // icon of the direction comes before its radio group.
    for (let stop = 0; stop < 10; stop++) await user.tab();
    expect(screen.getByRole('radio', { name: 'Auto' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{ArrowDown}');

    expect(screen.getByRole('radio', { name: 'Top down' })).toBeChecked();
    const nodesAfter = await findDrawnNodes(container);
    expect(nodesAfter.map(node => node.textContent)).toEqual(nodesBefore.map(node => node.textContent));
    // "Left to right" is the direction of the first graph, so only "Top down" draws another one.
    expect(nodesAfter[0]).not.toBe(nodesBefore[0]);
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
