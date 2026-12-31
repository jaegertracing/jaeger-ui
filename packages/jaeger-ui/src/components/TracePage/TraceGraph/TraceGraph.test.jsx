// Copyright (c) 2018 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import '@testing-library/jest-dom';
import React from 'react';
import { act, fireEvent, render as renderWithoutRouter, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { Digraph, LayoutManager, MINIMAP_MAX_LENGTH_PX } from '@jaegertracing/plexus';
import TraceGraph from './TraceGraph';
import { MINIMAP_BOTTOM_OFFSET_PX, setOnEdgePath } from './LevelGraph';
import * as callOrder from './callOrder';
import { EColorBy, EGraphDirection } from './options';
import { useSavedTraceGraphOptionsStore } from './store.options';
import { loadTestTrace } from '../testTrace';
import { loadLevelsTestTrace } from './levelsTestTrace';
import * as mergedNodes from '../../../model/service-hops/merged-nodes';
import { traceOfSpans } from '../../../model/test/traceOfSpans';

// The props of the Digraph that is drawn, and the number of Digraph elements that were mounted.
const digraph = vi.hoisted(() => ({ props: null, mountCount: 0 }));

vi.mock('@jaegertracing/plexus', async () => {
  const { MINIMAP_MAX_LENGTH_PX } = await vi.importActual('@jaegertracing/plexus');
  const { useEffect } = await vi.importActual('react');
  const DEFAULT_MODE = 'service';

  const MockDigraph = jest.fn(({ children, layers, ...props }) => {
    useEffect(() => {
      digraph.props = { layers, ...props };
    });
    useEffect(() => {
      digraph.mountCount++;
    }, []);
    const nodeLayer = layers.find(layer => layer.key === 'nodes');
    const mode = nodeLayer?.renderNode?.toString().includes('trace-graph/nodes/render/')
      ? nodeLayer.renderNode.toString().match(/trace-graph\/nodes\/render\/([^)]+)/)[1]
      : DEFAULT_MODE;

    const domProps = Object.entries(props).reduce((acc, [key, value]) => {
      if (typeof value === 'boolean') {
        acc[key] = value.toString();
      } else if (typeof value === 'object' || typeof value === 'function') {
        return acc;
      } else {
        acc[key] = value;
      }
      return acc;
    }, {});

    return (
      <div
        data-testid="mock-digraph"
        data-mode={mode}
        data-zoom-fit-options={JSON.stringify(props.zoomFitOptions)}
        {...domProps}
      >
        {children}
      </div>
    );
  });

  MockDigraph.propsFactories = {
    classNameIsSmall: () => ({ className: 'is-small' }),
    scaleOpacity: () => ({ opacity: 1 }),
    scaleStrokeOpacity: () => ({ strokeOpacity: 1 }),
  };

  const MockLayoutManager = jest.fn().mockImplementation(function () {
    return { stopAndRelease: jest.fn() };
  });

  const mockCacheAs = (key, fn) => {
    const cachedFn = (...args) => fn(...args);
    Object.defineProperty(cachedFn, 'toString', {
      value: () => key,
      configurable: true,
    });
    return cachedFn;
  };

  return {
    Digraph: MockDigraph,
    LayoutManager: MockLayoutManager,
    cacheAs: mockCacheAs,
    MINIMAP_MAX_LENGTH_PX,
  };
});

const trace = loadTestTrace();

function LocationSearch() {
  return <div data-testid="location-search">{useLocation().search}</div>;
}

// The default URL selects the Span level; a test of another level passes its own.
function render(ui, search = '?graphDetail=span') {
  return renderWithoutRouter(
    <MemoryRouter initialEntries={[`/trace/abc${search}`]}>
      {ui}
      <LocationSearch />
    </MemoryRouter>
  );
}

async function chooseOption(label) {
  fireEvent.mouseEnter(document.querySelector('.TraceGraphDisplayOptions'));
  await userEvent.click(await screen.findByLabelText(label, { selector: 'input' }));
}

describe('<TraceGraph>', () => {
  let props;

  beforeEach(() => {
    props = {
      headerHeight: 60,
      trace,
      onSearchResults: vi.fn(),
    };
    useSavedTraceGraphOptionsStore.setState({}, true);
    digraph.mountCount = 0;
  });

  it('does not explode', () => {
    render(<TraceGraph {...props} />);
    expect(screen.getByTestId('mock-digraph')).toBeInTheDocument();
    expect(document.querySelectorAll('.TraceGraph--menu').length).toBe(1);
    expect(screen.getAllByRole('button').length).toBe(1);
  });

  it('opens the graph filling the view, at 100% or smaller, above the minimap', () => {
    render(<TraceGraph {...props} />);
    const zoomFitOptions = JSON.parse(screen.getByTestId('mock-digraph').dataset.zoomFitOptions);
    expect(zoomFitOptions).toEqual({
      fitDivisor: 1,
      openingScaleMin: 0.6,
      openingScaleMax: 1,
      bottomMargin: MINIMAP_BOTTOM_OFFSET_PX + MINIMAP_MAX_LENGTH_PX,
      openingPadding: 16,
    });
  });

  it('colors the nodes of the Span level by the option chosen in the popover', async () => {
    render(<TraceGraph {...props} />);
    expect(screen.getByTestId('mock-digraph')).toHaveAttribute('data-mode', EColorBy.Service);

    await chooseOption('Time');
    expect(screen.getByTestId('mock-digraph')).toHaveAttribute('data-mode', EColorBy.Time);

    await chooseOption('Self time');
    expect(screen.getByTestId('mock-digraph')).toHaveAttribute('data-mode', EColorBy.SelfTime);

    await chooseOption('Service');
    expect(screen.getByTestId('mock-digraph')).toHaveAttribute('data-mode', EColorBy.Service);
  });

  it('shows help', async () => {
    render(<TraceGraph {...props} />);
    const helpIcon = screen.getByTestId('help-icon');
    await userEvent.click(helpIcon);

    // Verify help table structure
    const tables = screen.getAllByRole('table');
    const helpTable = tables.find(table => table.classList.contains('OpNode--legendNode'));
    expect(helpTable).toHaveClass('OpNode', 'OpNode--legendNode');

    // Verify table headers
    expect(screen.getByText('Count / Error')).toBeInTheDocument();
    expect(screen.getByText('Duration')).toBeInTheDocument();
    expect(screen.getByText('Operation')).toBeInTheDocument();
    const selfTimeCells = screen.getAllByText('Self time');
    expect(selfTimeCells).toHaveLength(2); // One in table header, one in explanation

    expect(screen.getByText('Service')).toBeInTheDocument();

    // Verify edge type explanations
    const helpContent = screen.getByTestId('help-content');
    const legendTexts = helpContent.querySelectorAll('.TraceGraph--legendText');
    expect(Array.from(legendTexts, text => text.textContent)).toEqual(['ChildOf', 'Non-Blocking']);

    // Verify self time explanation
    const selfTimeExplanation = helpContent.querySelector('div:last-child');
    expect(selfTimeExplanation).toHaveTextContent(
      'Self time is the total time spent in a span when it was not waiting on children'
    );
    expect(selfTimeExplanation).toHaveTextContent(
      'a 10ms span with two 4ms non-overlapping children would have self-time = 10ms - 2 * 4ms = 2ms'
    );
  });

  it('hides help', async () => {
    render(<TraceGraph {...props} />);
    const helpIcon = screen.getByTestId('help-icon');
    await userEvent.click(helpIcon);
    const closeButton = screen.getByRole('button', { name: 'Close' });
    await userEvent.click(closeButton);
    expect(screen.queryByTestId('help-content')).not.toBeInTheDocument();
  });

  it('dashes a non-blocking edge', () => {
    const edge = { from: 0, to: 1, isNonBlocking: true };
    expect(setOnEdgePath({ edge })).toEqual({ strokeDasharray: 4 });

    const edge2 = { from: 0, to: 1, isNonBlocking: false };
    expect(setOnEdgePath({ edge: edge2 })).toEqual({});
  });

  it.each([
    ['an edge with a failed hop', { isNonBlocking: false, hasError: true }, { className: 'is-error' }],
    [
      'an edge of messages with a failed hop',
      { isNonBlocking: true, hasError: true },
      { strokeDasharray: 4, className: 'is-error' },
    ],
  ])('returns the class and the dash of %s', (_description, edgeData, expected) => {
    expect(setOnEdgePath({ edge: { from: 0, to: 1, ...edgeData } })).toEqual(expected);
  });

  it('asks the layout for curved edges', () => {
    render(<TraceGraph {...props} />);
    expect(LayoutManager).toHaveBeenCalledWith(expect.objectContaining({ splines: 'true' }));
  });

  describe('arrowhead', () => {
    // Renders the marker that the edges layer names as the end of each edge, at the given zoom scale.
    function renderEdgeEndMarker(zoomScale) {
      render(<TraceGraph {...props} />);
      const edgesLayer = Digraph.mock.lastCall[0].layers.find(layer => layer.edges);
      const markerDef = edgesLayer.defs.find(def => def.localId === edgesLayer.markerEndId);
      const { container } = render(
        <svg>
          <defs>{markerDef.renderEntry({ zoomTransform: { k: zoomScale } }, null, 'marker-id')}</defs>
        </svg>
      );
      return container.querySelector('marker');
    }

    it.each([
      { zoomScale: 0.25, markerWidth: '40', markerHeight: '28' },
      { zoomScale: 1, markerWidth: '10', markerHeight: '7' },
      { zoomScale: 4, markerWidth: '2.5', markerHeight: '1.75' },
    ])(
      'is 10 by 7 px on screen at a zoom scale of $zoomScale',
      ({ zoomScale, markerWidth, markerHeight }) => {
        const marker = renderEdgeEndMarker(zoomScale);
        expect(marker).toHaveAttribute('id', 'marker-id');
        expect(marker).toHaveAttribute('markerUnits', 'userSpaceOnUse');
        expect(marker).toHaveAttribute('markerWidth', markerWidth);
        expect(marker).toHaveAttribute('markerHeight', markerHeight);
        expect(marker).toHaveAttribute('viewBox', '0 0 10 7');
      }
    );

    it('is a triangle whose tip is the end of its edge and points along it', () => {
      const marker = renderEdgeEndMarker(1);
      expect(marker.querySelector('path')).toHaveAttribute('d', 'M0,0 L0,7 L10,3.5 z');
      expect(marker).toHaveAttribute('refX', '10');
      expect(marker).toHaveAttribute('refY', '3.5');
      expect(marker).toHaveAttribute('orient', 'auto');
    });

    it('takes the color of its edge and has no outline', () => {
      const arrowhead = renderEdgeEndMarker(1).querySelector('path');
      expect(arrowhead.style.fill).toBe('context-stroke');
      expect(arrowhead.style.stroke).toBe('none');
    });
  });

  describe('onSearchResults', () => {
    // Vertex keys for testTrace.json: service1/op1 root with service1 and service2 descendants.
    const service1Keys = [
      'service1\top1',
      'service1\top1\vservice1\top2\t__LEAF__',
      'service1\top1\vservice1\top3',
      'service1\top1\vservice1\top4',
      'service1\top1\vservice1\top6',
      'service1\top1\vservice1\top6\vservice1\top7\t__LEAF__',
    ];

    const lastReported = () => props.onSearchResults.mock.lastCall[0];

    it('reports null when uiFind is not provided', () => {
      render(<TraceGraph {...props} useOtelTerms={false} />);

      expect(lastReported()).toBeNull();
    });

    it('reports the matching vertex keys when uiFind is provided', () => {
      render(<TraceGraph {...props} uiFind="service1" useOtelTerms={false} />);

      const lastCall = lastReported();
      expect(lastCall).toBeInstanceOf(Set);
      expect([...lastCall].sort()).toEqual([...service1Keys].sort());
    });

    it('excludes vertices without matching members', () => {
      render(<TraceGraph {...props} uiFind="op1" useOtelTerms={false} />);

      const lastCall = lastReported();
      expect([...lastCall].sort()).toEqual(
        ['service1\top1', 'service1\top1\vservice1\top3\vservice2\top1'].sort()
      );
    });
  });

  it('handles uiFind mode correctly', () => {
    const propsWithUiFind = {
      ...props,
      uiFind: 'test-service',
    };
    render(<TraceGraph {...propsWithUiFind} />);
    const wrapper = screen.getByTestId('mock-digraph').parentElement;
    expect(wrapper).toHaveClass('is-uiFind-mode');
  });

  it('initializes with correct default mode', () => {
    render(<TraceGraph {...props} />);
    expect(screen.getByTestId('mock-digraph')).toHaveAttribute('data-mode', EColorBy.Service);
  });

  it('renders experimental link with correct attributes', () => {
    render(<TraceGraph {...props} />);
    const experimentalLink = screen.getByText('Experimental');
    expect(experimentalLink).toHaveAttribute('href', 'https://github.com/jaegertracing/jaeger-ui/issues/293');
    expect(experimentalLink).toHaveAttribute('target', '_blank');
    expect(experimentalLink).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('handles layout manager initialization', () => {
    const propsWithConfig = {
      ...props,
      traceGraphConfig: {
        layoutManagerMemory: 1024,
      },
    };
    render(<TraceGraph {...propsWithConfig} />);
    expect(screen.getByTestId('mock-digraph')).toBeInTheDocument();
    expect(LayoutManager).toHaveBeenCalledWith(
      expect.objectContaining({
        totalMemory: 1024,
      })
    );
  });

  describe('levels of detail and options', () => {
    const levelsTrace = loadLevelsTestTrace();
    const oneServiceTrace = traceOfSpans([
      { id: 'a1', service: 'frontend', name: 'GET /', start: 0, end: 10 },
      { id: 'a2', parent: 'a1', service: 'frontend', name: 'render', kind: 'internal', start: 1, end: 5 },
    ]);

    const layerOf = key => digraph.props.layers.find(layer => layer.key === key);
    const nodeDataOf = field => digraph.props.vertices.map(vertex => vertex.data[field]);
    // A vertex of the Span level holds the spans of its node as members.
    const isSpanLevel = () => digraph.props.vertices.every(vertex => 'members' in vertex.data);
    const renderNodeOf = vertex => renderWithoutRouter(<>{layerOf('nodes').renderNode(vertex)}</>).container;
    const renderBorderOf = vertex =>
      renderWithoutRouter(
        <svg>{layerOf('nodes-borders').renderNode({ vertex, width: 100, height: 40 })}</svg>
      ).container.firstChild.firstChild;

    it('opens at the Service level with the two-line node', () => {
      render(<TraceGraph {...props} trace={levelsTrace} />, '');

      expect(nodeDataOf('service')).toEqual(['frontend', 'cart', 'postgresql', 'orders', 'worker', 'mailer']);
      const lines = renderNodeOf(digraph.props.vertices[1]).querySelector(
        '.MergedServiceNode--body'
      ).children;
      expect(Array.from(lines).map(line => line.textContent)).toEqual(['cart', '×340ms']);
    });

    it('draws the Endpoint level that the URL chooses', () => {
      render(<TraceGraph {...props} trace={levelsTrace} />, '?graphDetail=endpoint');

      expect(nodeDataOf('endpoint')).toEqual([
        'GET /',
        'GET /cart',
        'POST /cart',
        'SELECT',
        'publish',
        'process',
        'handle',
        'mail',
      ]);
    });

    it('draws the Span level that the URL chooses', () => {
      render(<TraceGraph {...props} trace={levelsTrace} />, '?graphDetail=span');

      expect(isSpanLevel()).toBe(true);
      expect(renderNodeOf(digraph.props.vertices[0]).querySelector('.OpNode')).toBeInTheDocument();
    });

    // An INTERNAL span without attributes that has one child, between two spans of its own service.
    it('draws no node of the Span level for a span that only wraps another span of its service', () => {
      const wrappedCallTrace = traceOfSpans([
        { id: 'a1', service: 'frontend', name: 'GET /', start: 0, end: 10 },
        { id: 'a2', parent: 'a1', service: 'frontend', name: 'render', kind: 'internal', start: 1, end: 9 },
        { id: 'a3', parent: 'a2', service: 'frontend', name: 'GET /api', start: 2, end: 8 },
      ]);

      render(<TraceGraph {...props} trace={wrappedCallTrace} />, '?graphDetail=span');

      expect(nodeDataOf('operation')).toEqual(['GET /', 'GET /api']);
    });

    it('splits the nodes of a service by instance', () => {
      render(<TraceGraph {...props} trace={levelsTrace} />, '?graphSplitByInstance=on');

      expect(nodeDataOf('service').slice(0, 4)).toEqual(['frontend', 'cart', 'cart', 'cart']);
      expect(nodeDataOf('instance').slice(0, 4)).toEqual([undefined, 'i-1', 'i-2', undefined]);
      expect(nodeDataOf('endpoint').slice(0, 4)).toEqual([undefined, undefined, undefined, undefined]);
    });

    it('splits the nodes of an endpoint by instance', () => {
      render(<TraceGraph {...props} trace={levelsTrace} />, '?graphDetail=endpoint&graphSplitByInstance=on');

      expect(nodeDataOf('service').slice(0, 2)).toEqual(['frontend', 'cart']);
      expect(nodeDataOf('instance').slice(0, 2)).toEqual([undefined, 'i-1']);
      expect(nodeDataOf('endpoint').slice(0, 2)).toEqual(['GET /', 'GET /cart']);
    });

    it('opens at the Span level when the Service level has a single node', () => {
      render(<TraceGraph {...props} trace={oneServiceTrace} />, '');

      expect(isSpanLevel()).toBe(true);
      expect(digraph.props.vertices).toHaveLength(2);
    });

    describe('a trace with several root spans', () => {
      // The later root comes first in the trace.
      const twoRootsTrace = traceOfSpans([
        { id: 'b1', service: 'billing', name: 'charge', start: 50, end: 60 },
        { id: 'a1', service: 'frontend', name: 'GET /', start: 0, end: 10 },
        { id: 'a2', parent: 'a1', service: 'cart', name: 'GET /cart', start: 1, end: 5 },
      ]);

      it.each(['?graphDetail=service', '?graphDetail=endpoint', '?graphDetail=span'])(
        'opens on the vertex of the earliest root, for the URL "%s"',
        search => {
          render(<TraceGraph {...props} trace={twoRootsTrace} />, search);

          const openingVertex = digraph.props.vertices.find(
            vertex => vertex.key === digraph.props.openingVertexKey
          );
          expect(openingVertex.data.service).toBe('frontend');
        }
      );
    });

    it('merges the service nodes once for the first view', () => {
      const mergeServiceNodes = vi.spyOn(mergedNodes, 'mergeServiceNodes');

      render(<TraceGraph {...props} trace={levelsTrace} />, '');

      expect(nodeDataOf('service')).toHaveLength(6);
      expect(mergeServiceNodes).toHaveBeenCalledTimes(1);
      mergeServiceNodes.mockRestore();
    });

    describe('the direction', () => {
      // The managers that the view created since the last `LayoutManager.mockClear()`.
      const createdManagers = () => LayoutManager.mock.results.map(result => result.value);
      const rankdirOfCreatedManagers = () => LayoutManager.mock.calls.map(([options]) => options.rankdir);

      beforeEach(() => {
        LayoutManager.mockClear();
      });

      it('keeps the graph and the manager of the Span level when "Top down" becomes the saved direction', () => {
        render(<TraceGraph {...props} trace={levelsTrace} />, '?graphDetail=span');
        expect(digraph.mountCount).toBe(1);

        act(() => useSavedTraceGraphOptionsStore.setState({ direction: EGraphDirection.TopDown }));

        expect(digraph.mountCount).toBe(1);
        expect(rankdirOfCreatedManagers()).toEqual(['LR']);
        expect(createdManagers()[0].stopAndRelease).not.toHaveBeenCalled();
      });

      it('releases the manager of the old direction when the direction changes, and the last manager on unmount', async () => {
        const { unmount } = render(<TraceGraph {...props} trace={levelsTrace} />, '');

        await chooseOption('Top down');

        const [leftToRightManager, topDownManager] = createdManagers();
        expect(rankdirOfCreatedManagers()).toEqual(['LR', 'TB']);
        expect(leftToRightManager.stopAndRelease).toHaveBeenCalledTimes(1);
        expect(topDownManager.stopAndRelease).not.toHaveBeenCalled();
        expect(digraph.props.layoutManager).toBe(topDownManager);
        expect(digraph.mountCount).toBe(2);

        unmount();

        expect(leftToRightManager.stopAndRelease).toHaveBeenCalledTimes(1);
        expect(topDownManager.stopAndRelease).toHaveBeenCalledTimes(1);
      });

      it('keeps the graph and the manager when the user changes "Auto" to the direction that the layout has', async () => {
        render(<TraceGraph {...props} trace={levelsTrace} />, '');

        await chooseOption('Left to right');

        expect(screen.getByTestId('location-search')).toHaveTextContent('?graphDirection=left-to-right');
        expect(digraph.mountCount).toBe(1);
        expect(rankdirOfCreatedManagers()).toEqual(['LR']);
        expect(createdManagers()[0].stopAndRelease).not.toHaveBeenCalled();
      });

      it('draws the combined graph top down in one new graph when the user combines the nodes under "Auto"', async () => {
        render(<TraceGraph {...props} trace={levelsTrace} />, '');

        await chooseOption('Combine repeated nodes');

        expect(rankdirOfCreatedManagers()).toEqual(['LR', 'TB']);
        expect(digraph.mountCount).toBe(2);
      });
    });

    it('marks the border of a node whose service nodes are all synthetic', () => {
      render(<TraceGraph {...props} trace={levelsTrace} />, '');
      const [, cart, postgresql] = digraph.props.vertices;

      expect(renderBorderOf(postgresql)).toHaveClass('MergedServiceNode--border', 'is-synthetic');
      expect(renderBorderOf(cart)).toHaveClass('MergedServiceNode--border');
      expect(renderBorderOf(cart)).not.toHaveClass('is-synthetic');
    });

    it('dashes the edges of the Span level into the spans that are started by a message', () => {
      render(<TraceGraph {...props} trace={levelsTrace} />, '?graphDetail=span');
      const operationOf = key => digraph.props.vertices.find(vertex => vertex.key === key).data.operation;
      const { setOnEdge } = layerOf('edges');

      const dashedEdges = digraph.props.edges.filter(edge => 'strokeDasharray' in setOnEdge({ edge }));

      expect(dashedEdges.map(edge => operationOf(edge.to))).toEqual(['process', 'mail']);
    });

    it('reports and emphasizes the nodes of the Service level that a search matches', () => {
      // The search matches the client span of frontend, which is the caller span of the database node.
      render(<TraceGraph {...props} trace={levelsTrace} uiFind="postgresql" />, '');
      const [frontend, cart, postgresql] = digraph.props.vertices;
      const renderEmphasis = vertex =>
        layerOf('node-find-emphasis').renderNode({ vertex, width: 100, height: 40 });

      expect(props.onSearchResults.mock.lastCall[0]).toEqual(new Set([frontend.key, postgresql.key]));
      expect(renderEmphasis(postgresql)).not.toBeNull();
      expect(renderEmphasis(cart)).toBeNull();
    });

    it('disables "Set as my default" until an option changes and again after it saves the option', async () => {
      render(<TraceGraph {...props} trace={levelsTrace} />, '');
      const saveButton = () => screen.getByRole('button', { name: 'Set as my default' });
      fireEvent.mouseEnter(document.querySelector('.TraceGraphDisplayOptions'));
      await screen.findByRole('group', { name: 'Nodes' });
      expect(saveButton()).toHaveAttribute('aria-disabled', 'true');

      await chooseOption('Endpoints');
      expect(saveButton()).toHaveAttribute('aria-disabled', 'false');
      await userEvent.click(saveButton());

      expect(useSavedTraceGraphOptionsStore.getState()).toEqual({ detailLevel: 'endpoint' });
      expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
      expect(screen.getByTestId('location-search')).toHaveTextContent('?graphDetail=endpoint');
    });

    it('draws a new graph when the level or the split changes, and keeps the graph when the coloring changes', async () => {
      render(<TraceGraph {...props} trace={levelsTrace} />, '');
      expect(digraph.mountCount).toBe(1);

      await chooseOption('Time');
      expect(digraph.mountCount).toBe(1);

      await chooseOption('Split by instance');
      expect(digraph.mountCount).toBe(2);

      await chooseOption('Endpoints');
      expect(digraph.mountCount).toBe(3);

      await chooseOption('Spans');
      expect(digraph.mountCount).toBe(4);
    });

    it.each([
      ['the Service level', ''],
      ['the Span level', '?graphDetail=span'],
    ])(
      'adds and removes the layer of call order badges in the graph that is drawn, at %s',
      async (_, search) => {
        render(<TraceGraph {...props} trace={levelsTrace} />, search);
        expect(layerOf('call-order')).toBeUndefined();

        await chooseOption('Call order');

        expect(layerOf('call-order')).toMatchObject({ layerType: 'html' });
        expect(digraph.props.layers.at(-1).key).toBe('call-order');
        expect(digraph.mountCount).toBe(1);

        await chooseOption('Call order');

        expect(layerOf('call-order')).toBeUndefined();
        expect(digraph.mountCount).toBe(1);
      }
    );

    it('computes the call order only while the option is on, and once for each graph', async () => {
      const callOrderNumbers = vi.spyOn(callOrder, 'callOrderNumbers');
      render(<TraceGraph {...props} trace={levelsTrace} />, '');

      await chooseOption('Time');
      expect(callOrderNumbers).not.toHaveBeenCalled();

      await chooseOption('Call order');
      expect(callOrderNumbers).toHaveBeenCalledTimes(1);
      const renderBadge = layerOf('call-order').renderNode;

      // A change of the coloring renders the graph again and changes neither the graph nor the numbers.
      await chooseOption('Self time');
      expect(callOrderNumbers).toHaveBeenCalledTimes(1);
      expect(layerOf('call-order').renderNode).toBe(renderBadge);

      await chooseOption('Endpoints');
      expect(callOrderNumbers).toHaveBeenCalledTimes(2);

      await chooseOption('Call order');
      await chooseOption('Spans');
      expect(callOrderNumbers).toHaveBeenCalledTimes(2);
      callOrderNumbers.mockRestore();
    });

    it('passes the same props of the badge nodes to Plexus when the graph is rendered again', async () => {
      render(<TraceGraph {...props} trace={levelsTrace} />, '?graphCallOrder=on');
      const { setOnNode } = layerOf('call-order');
      expect(setOnNode).toEqual({ style: { pointerEvents: 'none' } });

      // Plexus draws every badge again when it gets another object, and opening the help renders `TraceGraph` again.
      await userEvent.click(screen.getByTestId('help-icon'));

      expect(screen.getByTestId('help-content')).toBeInTheDocument();
      expect(layerOf('call-order').setOnNode).toBe(setOnNode);
    });

    describe('the spacing', () => {
      const createdManagers = () => LayoutManager.mock.results.map(result => result.value);
      const spacingOfCreatedManagers = () =>
        LayoutManager.mock.calls.map(([options]) =>
          Object.fromEntries(Object.entries(options).filter(([name]) => name.endsWith('sep')))
        );

      beforeEach(() => {
        LayoutManager.mockClear();
      });

      it.each([
        ['the Service level', ''],
        ['the Span level', '?graphDetail=span'],
      ])(
        'draws a new graph of %s with a new manager when it changes, and releases each manager once',
        async (_, search) => {
          const { unmount } = render(<TraceGraph {...props} trace={levelsTrace} />, search);

          await chooseOption('Comfortable');

          const [compactManager, comfortableManager] = createdManagers();
          // The layout applies the defaults of Plexus to a manager that has neither key.
          expect(spacingOfCreatedManagers()).toEqual([{ nodesep: 0.12, ranksep: 0.5 }, {}]);
          expect(compactManager.stopAndRelease).toHaveBeenCalledTimes(1);
          expect(comfortableManager.stopAndRelease).not.toHaveBeenCalled();
          expect(digraph.props.layoutManager).toBe(comfortableManager);
          expect(digraph.mountCount).toBe(2);

          unmount();

          expect(compactManager.stopAndRelease).toHaveBeenCalledTimes(1);
          expect(comfortableManager.stopAndRelease).toHaveBeenCalledTimes(1);
        }
      );

      it('keeps the manager when another option changes', async () => {
        render(<TraceGraph {...props} trace={levelsTrace} />, '');

        await chooseOption('Endpoints');

        expect(createdManagers()).toHaveLength(1);
        expect(createdManagers()[0].stopAndRelease).not.toHaveBeenCalled();
      });
    });

    it('explains the node of the Service level in the help', async () => {
      render(<TraceGraph {...props} trace={levelsTrace} />, '');

      await userEvent.click(screen.getByTestId('help-icon'));

      const help = screen.getByTestId('help-content');
      expect(help.querySelector('.MergedServiceNode--legend')).toHaveTextContent(
        'ServiceInstance×CountErrorsTime'
      );
      expect(help).toHaveTextContent('A callee that reported no spans');
      expect(help.querySelector('.OpNode--legendNode')).not.toBeInTheDocument();
    });

    it('explains the edges and the self time of a node of the Service level in the help', async () => {
      render(<TraceGraph {...props} trace={levelsTrace} />, '');

      await userEvent.click(screen.getByTestId('help-icon'));

      const help = screen.getByTestId('help-content');
      expect(Array.from(help.querySelectorAll('.TraceGraph--legendText'), text => text.textContent)).toEqual([
        'Call',
        'Messages only',
        'Failed',
      ]);
      expect(help.querySelectorAll('.TraceGraph--legendLine.is-error')).toHaveLength(1);
      expect(help.lastElementChild).toHaveTextContent(
        'A node of the graph stands for one or more service nodes, and its self time is the sum of their self times. ' +
          'The self time of a service node is its duration minus the time during which it waits for the service ' +
          'nodes that it calls.'
      );
      expect(help).not.toHaveTextContent('in a span');
    });

    it('explains the node of the Endpoint level in the help', async () => {
      render(<TraceGraph {...props} trace={levelsTrace} />, '?graphDetail=endpoint');

      await userEvent.click(screen.getByTestId('help-icon'));

      expect(
        screen.getByTestId('help-content').querySelector('.MergedServiceNode--legend')
      ).toHaveTextContent('ServiceInstanceEndpoint×CountErrorsTime');
    });

    describe('the "Combine repeated nodes" option', () => {
      // frontend calls cart and billing, and billing calls cart twice, of which one call fails.
      const repeatedNodesTrace = traceOfSpans([
        { id: 'f1', service: 'frontend', name: 'GET /', start: 0, end: 100 },
        { id: 'c1', parent: 'f1', service: 'cart', name: 'GET /cart', start: 10, end: 20 },
        { id: 'b1', parent: 'f1', service: 'billing', name: 'charge', start: 30, end: 90 },
        { id: 'c2', parent: 'b1', service: 'cart', name: 'GET /cart', start: 40, end: 50 },
        {
          id: 'c3',
          parent: 'b1',
          service: 'cart',
          name: 'POST /cart',
          start: 60,
          end: 70,
          hasError: true,
        },
      ]);

      it('is off when nothing sets it, and no edge has a label', () => {
        render(<TraceGraph {...props} trace={repeatedNodesTrace} />, '');

        expect(digraph.props.edges.map(edge => edge.label)).toEqual([undefined, undefined, undefined]);
        expect(digraph.props.layers.map(layer => layer.key)).not.toContain('edge-labels');
      });

      it('draws one node for each service, and labels the edges with the hops and the failed hops', () => {
        render(<TraceGraph {...props} trace={repeatedNodesTrace} />, '?graphCombineRepeatedNodes=on');

        expect(digraph.props.edges.map(edge => edge.label)).toEqual([undefined, '×2 · 1 err', undefined]);
        expect(digraph.props.layers.map(layer => layer.key)).toContain('edge-labels');
      });

      it.each([
        ['explains the edge labels in the help card of a graph that has them', 'on', 1],
        ['leaves the edge labels out of the help card of a graph without them', 'off', 0],
      ])('%s', async (_, combineRepeatedNodes, explanationCount) => {
        render(
          <TraceGraph {...props} trace={repeatedNodesTrace} />,
          `?graphCombineRepeatedNodes=${combineRepeatedNodes}`
        );

        await userEvent.click(screen.getByTestId('help-icon'));

        expect(screen.queryAllByText('Calls on the edge, and how many of them failed')).toHaveLength(
          explanationCount
        );
      });
    });
  });
});
