// Copyright (c) 2018 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import '@testing-library/jest-dom';
import React from 'react';
import { act, fireEvent, render as renderWithoutRouter, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { Digraph, LayoutManager, MINIMAP_MAX_LENGTH_PX } from '@jaegertracing/plexus';
import TraceGraph, { MINIMAP_BOTTOM_OFFSET_PX, setOnEdgeLabel, setOnEdgePath } from './TraceGraph';
import * as callOrder from './callOrder';
import { EColorBy, EGraphDirection, EGraphSpacing } from './options';
import { useSavedTraceGraphOptionsStore } from './store.options';
import { loadTestTrace } from '../testTrace';
import { loadLevelsTestTrace, traceOfSpans } from './levelsTestTrace';
import { hopStatisticsLabel } from './visitNodeGraph';
import * as hopGraph from '../../../model/service-hops/hop-graph';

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

// The tests that predate the levels of detail assert the graph of the Span level, so the Span level is the
// default of this function.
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
    expect(screen.getByText('ChildOf')).toBeInTheDocument();
    expect(screen.getByText('Non-Blocking')).toBeInTheDocument();

    // Verify self time explanation
    const helpContent = screen.getByTestId('help-content');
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

  it('uses stroke-dash edges for isNonBlocking', () => {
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
    ['an edge without a failed hop', { isNonBlocking: false, hasError: false }, {}],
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
      { id: 'a1', service: 'frontend', name: 'GET /', kind: 'server', start: 0, end: 10 },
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
      const lines = renderNodeOf(digraph.props.vertices[1]).querySelector('.VisitNode--body').children;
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

    describe('a trace that is a single node at the Service level', () => {
      it('opens at the Span level', () => {
        render(<TraceGraph {...props} trace={oneServiceTrace} />, '');

        expect(isSpanLevel()).toBe(true);
        expect(digraph.props.vertices).toHaveLength(2);
      });

      it('opens at the Span level also when another level is saved', () => {
        useSavedTraceGraphOptionsStore.setState({ detailLevel: 'endpoint' });

        render(<TraceGraph {...props} trace={oneServiceTrace} />, '');

        expect(isSpanLevel()).toBe(true);
      });

      it('opens at the level that the URL chooses', () => {
        render(<TraceGraph {...props} trace={oneServiceTrace} />, '?graphDetail=service');

        expect(nodeDataOf('service')).toEqual(['frontend']);
      });
    });

    it('opens a trace of several services at the saved level', () => {
      useSavedTraceGraphOptionsStore.setState({ detailLevel: 'span' });

      render(<TraceGraph {...props} trace={levelsTrace} />, '');

      expect(isSpanLevel()).toBe(true);
    });

    it.each(['', '?graphDetail=span'])(
      'opens no smaller than 60%% and with the first vertex in view, for the URL "%s"',
      search => {
        render(<TraceGraph {...props} trace={levelsTrace} />, search);

        expect(digraph.props.zoomFitOptions.openingScaleMin).toBe(0.6);
        expect(digraph.props.openingVertexKey).toBe(digraph.props.vertices[0].key);
      }
    );

    describe('a trace with several root spans', () => {
      // The later root comes first in the trace.
      const twoRootsTrace = traceOfSpans([
        { id: 'b1', service: 'billing', name: 'charge', kind: 'server', start: 50, end: 60 },
        { id: 'a1', service: 'frontend', name: 'GET /', kind: 'server', start: 0, end: 10 },
        { id: 'a2', parent: 'a1', service: 'cart', name: 'GET /cart', kind: 'server', start: 1, end: 5 },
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

    it('merges the visits once for the first view', () => {
      const buildHopGraph = vi.spyOn(hopGraph, 'buildHopGraph');

      render(<TraceGraph {...props} trace={levelsTrace} />, '');

      expect(nodeDataOf('service')).toHaveLength(6);
      expect(buildHopGraph).toHaveBeenCalledTimes(1);
      buildHopGraph.mockRestore();
    });

    describe('the "Combine repeated nodes" option', () => {
      // frontend calls cart and billing, and billing calls cart twice, of which one call fails.
      const repeatedNodesTrace = traceOfSpans([
        { id: 'f1', service: 'frontend', name: 'GET /', kind: 'server', start: 0, end: 100 },
        { id: 'c1', parent: 'f1', service: 'cart', name: 'GET /cart', kind: 'server', start: 10, end: 20 },
        { id: 'b1', parent: 'f1', service: 'billing', name: 'charge', kind: 'server', start: 30, end: 90 },
        { id: 'c2', parent: 'b1', service: 'cart', name: 'GET /cart', kind: 'server', start: 40, end: 50 },
        {
          id: 'c3',
          parent: 'b1',
          service: 'cart',
          name: 'POST /cart',
          kind: 'server',
          start: 60,
          end: 70,
          hasError: true,
        },
      ]);
      const edgeLabels = () => digraph.props.edges.map(edge => edge.label);

      it('is off when nothing sets it, and no edge has a label', () => {
        render(<TraceGraph {...props} trace={repeatedNodesTrace} />, '');

        expect(nodeDataOf('service')).toEqual(['frontend', 'cart', 'billing', 'cart']);
        expect(edgeLabels()).toEqual([undefined, undefined, undefined]);
        expect(layerOf('edge-labels')).toBeUndefined();
      });

      it('draws one node for each service and labels the edges, when the user turns it on', async () => {
        render(<TraceGraph {...props} trace={repeatedNodesTrace} />, '');

        await chooseOption('Combine repeated nodes');

        expect(screen.getByTestId('location-search')).toHaveTextContent('?graphCombineRepeatedNodes=on');
        expect(digraph.mountCount).toBe(2);
        expect(nodeDataOf('service')).toEqual(['frontend', 'cart', 'billing']);
        expect(nodeDataOf('count')).toEqual([1, 3, 1]);
        expect(digraph.props.edges).toEqual([
          { from: '0', to: '1', isNonBlocking: false, hasError: false },
          { from: '0', to: '2', isNonBlocking: false, hasError: false },
          { from: '2', to: '1', isNonBlocking: false, hasError: true, label: '×2 · 1 err' },
        ]);

        await chooseOption('Combine repeated nodes');

        expect(screen.getByTestId('location-search')).toHaveTextContent('?graphCombineRepeatedNodes=off');
        expect(digraph.mountCount).toBe(3);
        expect(nodeDataOf('service')).toEqual(['frontend', 'cart', 'billing', 'cart']);
        expect(layerOf('edge-labels')).toBeUndefined();
      });

      it('combines the nodes of the Endpoint level by service and endpoint', () => {
        render(
          <TraceGraph {...props} trace={repeatedNodesTrace} />,
          '?graphDetail=endpoint&graphCombineRepeatedNodes=on'
        );

        expect(nodeDataOf('endpoint')).toEqual(['GET /', 'GET /cart', 'charge', 'POST /cart']);
        expect(nodeDataOf('count')).toEqual([1, 2, 1, 1]);
        expect(edgeLabels()).toEqual([undefined, undefined, undefined, '1 err']);
      });

      it('draws the labels in a layer above the nodes and below the call order badges', () => {
        render(
          <TraceGraph {...props} trace={repeatedNodesTrace} />,
          '?graphCombineRepeatedNodes=on&graphCallOrder=on'
        );

        expect(digraph.props.layers.map(layer => layer.key).slice(-3)).toEqual([
          'nodes',
          'edge-labels',
          'call-order',
        ]);
        expect(layerOf('edge-labels')).toMatchObject({
          edges: true,
          layerType: 'html',
          setOnEdge: setOnEdgeLabel,
        });
      });

      it('passes the same function for the labels to Plexus when the graph is rendered again', async () => {
        render(<TraceGraph {...props} trace={repeatedNodesTrace} />, '?graphCombineRepeatedNodes=on');

        // Plexus draws every label again when it gets another function, and opening the help renders
        // `TraceGraph` again.
        await userEvent.click(screen.getByTestId('help-icon'));

        expect(screen.getByTestId('help-content')).toBeInTheDocument();
        expect(layerOf('edge-labels').setOnEdge).toBe(setOnEdgeLabel);
      });

      it('gives a label the class of the view, and the red class when a hop on its edge failed', () => {
        const propsOf = hasError =>
          setOnEdgeLabel({ edge: { from: '0', to: '1', hasError }, pathPoints: [] });

        expect(propsOf(false)).toEqual({ className: 'TraceGraph--edgeLabel' });
        expect(propsOf(true)).toEqual({ className: 'TraceGraph--edgeLabel is-error' });
      });

      it('adds no layer of labels to a combined graph in which every edge is one hop that did not fail', () => {
        const chainTrace = traceOfSpans([
          { id: 'f1', service: 'frontend', name: 'GET /', kind: 'server', start: 0, end: 100 },
          { id: 'c1', parent: 'f1', service: 'cart', name: 'GET /cart', kind: 'server', start: 10, end: 20 },
        ]);

        render(<TraceGraph {...props} trace={chainTrace} />, '?graphCombineRepeatedNodes=on');

        expect(edgeLabels()).toEqual([undefined]);
        expect(layerOf('edge-labels')).toBeUndefined();
      });

      it('changes nothing at the Span level, where its checkbox is disabled', async () => {
        const { unmount } = render(<TraceGraph {...props} trace={repeatedNodesTrace} />, '?graphDetail=span');
        const { vertices, edges } = digraph.props;
        unmount();

        render(
          <TraceGraph {...props} trace={repeatedNodesTrace} />,
          '?graphDetail=span&graphCombineRepeatedNodes=on'
        );

        expect(isSpanLevel()).toBe(true);
        expect(digraph.props.vertices.map(vertex => vertex.key)).toEqual(vertices.map(vertex => vertex.key));
        expect(digraph.props.edges).toEqual(edges);
        expect(layerOf('edge-labels')).toBeUndefined();
        fireEvent.mouseEnter(document.querySelector('.TraceGraphDisplayOptions'));
        expect(await screen.findByRole('checkbox', { name: 'Combine repeated nodes' })).toBeDisabled();
      });

      it.each([
        ['explains the labels in the help while an edge has one', '?graphCombineRepeatedNodes=on', true],
        ['leaves the labels out of the help while no edge has one', '', false],
      ])('%s', async (_, search, hasLegend) => {
        render(<TraceGraph {...props} trace={repeatedNodesTrace} />, search);

        await userEvent.click(screen.getByTestId('help-icon'));

        const legend = screen.getByTestId('help-content').querySelector('.TraceGraph--edgeLabelLegend');
        expect(legend !== null).toBe(hasLegend);
        if (hasLegend) {
          expect(legend.querySelector('.TraceGraph--edgeLabel').textContent).toBe(
            hopStatisticsLabel({ hops: 3, errors: 1 })
          );
          expect(legend).toHaveTextContent('Calls on the edge, and how many of them failed');
        }
      });
    });

    describe('the direction', () => {
      // The managers that the view created since the last `LayoutManager.mockClear()`.
      const createdManagers = () => LayoutManager.mock.results.map(result => result.value);
      const rankdirOfCreatedManagers = () => LayoutManager.mock.calls.map(([options]) => options.rankdir);

      beforeEach(() => {
        LayoutManager.mockClear();
      });

      it.each([
        ['"Auto" lays a graph whose repeated nodes are not combined out left to right', '', 'LR'],
        ['"Auto" lays a combined graph out top down', '?graphCombineRepeatedNodes=on', 'TB'],
        [
          '"Auto" lays a combined graph of the Endpoint level out top down',
          '?graphDetail=endpoint&graphCombineRepeatedNodes=on',
          'TB',
        ],
        [
          '"Left to right" applies to a combined graph',
          '?graphCombineRepeatedNodes=on&graphDirection=left-to-right',
          'LR',
        ],
        [
          '"Top down" applies to a graph whose repeated nodes are not combined',
          '?graphDirection=top-down',
          'TB',
        ],
      ])('%s', (_, search, rankdir) => {
        render(<TraceGraph {...props} trace={levelsTrace} />, search);

        expect(rankdirOfCreatedManagers()).toEqual([rankdir]);
        expect(digraph.props.layoutManager).toBe(createdManagers()[0]);
      });

      it('leaves the Span level left to right when the URL chooses "Top down"', async () => {
        const { unmount } = render(<TraceGraph {...props} trace={levelsTrace} />, '?graphDetail=span');
        const managerOptions = LayoutManager.mock.calls[0][0];
        unmount();
        LayoutManager.mockClear();

        render(
          <TraceGraph {...props} trace={levelsTrace} />,
          '?graphDetail=span&graphDirection=top-down&graphCombineRepeatedNodes=on'
        );

        expect(LayoutManager.mock.calls).toEqual([[managerOptions]]);
        expect(managerOptions.rankdir).toBe('LR');
        fireEvent.mouseEnter(document.querySelector('.TraceGraphDisplayOptions'));
        expect(await screen.findByLabelText('Top down')).toBeChecked();
        ['Auto', 'Left to right', 'Top down'].forEach(label =>
          expect(screen.getByLabelText(label)).toBeDisabled()
        );
      });

      it('keeps the graph and the manager of the Span level when "Top down" becomes the saved direction', () => {
        render(<TraceGraph {...props} trace={levelsTrace} />, '?graphDetail=span');
        expect(digraph.mountCount).toBe(1);

        act(() => useSavedTraceGraphOptionsStore.setState({ direction: EGraphDirection.TopDown }));

        expect(digraph.mountCount).toBe(1);
        expect(rankdirOfCreatedManagers()).toEqual(['LR']);
        expect(createdManagers()[0].stopAndRelease).not.toHaveBeenCalled();
      });

      it('lays the Service level out top down when "Top down" is the saved direction', () => {
        useSavedTraceGraphOptionsStore.setState({ direction: EGraphDirection.TopDown });

        render(<TraceGraph {...props} trace={levelsTrace} />, '');

        expect(rankdirOfCreatedManagers()).toEqual(['TB']);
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
        expect(screen.getByTestId('location-search')).toHaveTextContent('?graphDirection=top-down');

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

      it('lays the Span level out left to right when the user goes to it from a top-down graph', async () => {
        render(<TraceGraph {...props} trace={levelsTrace} />, '?graphDirection=top-down');

        await chooseOption('Spans');

        expect(rankdirOfCreatedManagers()).toEqual(['TB', 'LR']);
        expect(createdManagers()[0].stopAndRelease).toHaveBeenCalledTimes(1);
        expect(digraph.props.layoutManager).toBe(createdManagers()[1]);
        expect(digraph.mountCount).toBe(2);
      });
    });

    it('marks the outline of a node whose visits are all synthetic', () => {
      render(<TraceGraph {...props} trace={levelsTrace} />, '');
      const [, cart, postgresql] = digraph.props.vertices;

      expect(renderBorderOf(postgresql)).toHaveClass('VisitNode--border', 'is-synthetic');
      expect(renderBorderOf(cart)).toHaveClass('VisitNode--border');
      expect(renderBorderOf(cart)).not.toHaveClass('is-synthetic');
    });

    it('dashes an edge on which every hop is a message', () => {
      render(<TraceGraph {...props} trace={levelsTrace} />, '');
      // Plexus hands the layer the edge of the layout, which holds the edge of the graph in `edge`.
      const edgeTo = service => ({
        edge: digraph.props.edges.find(edge => edge.to === String(nodeDataOf('service').indexOf(service))),
        pathPoints: [],
      });
      const { setOnEdge } = layerOf('edges');

      expect(setOnEdge(edgeTo('mailer'))).toEqual({ strokeDasharray: 4 });
      expect(setOnEdge(edgeTo('orders'))).toEqual({ strokeDasharray: 4 });
      // One of the two hops to worker is a synchronous call.
      expect(setOnEdge(edgeTo('worker'))).toEqual({});
      expect(setOnEdge(edgeTo('cart'))).toEqual({});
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

    it('colors the nodes of the Service level by the option of the URL', () => {
      render(<TraceGraph {...props} trace={levelsTrace} />, '?graphColor=time');

      // cart takes 40% of the trace, which is above the 20% that gives the full color.
      expect(
        renderNodeOf(digraph.props.vertices[1]).querySelector('.VisitNode--body').getAttribute('style')
      ).toContain('var(--feedback-error) 100%');
    });

    it('writes a changed option to the URL, draws its graph and saves nothing', async () => {
      render(<TraceGraph {...props} trace={levelsTrace} />, '?uiFind=cart');

      await chooseOption('Endpoints');

      expect(screen.getByTestId('location-search')).toHaveTextContent('?uiFind=cart&graphDetail=endpoint');
      expect(useSavedTraceGraphOptionsStore.getState()).toEqual({});
      expect(nodeDataOf('endpoint')).toContain('POST /cart');
    });

    describe('"Set as my default"', () => {
      const saveButton = () => screen.getByRole('button', { name: 'Set as my default' });

      it('is disabled until an option changes, saves the changed option, and is disabled again', async () => {
        render(<TraceGraph {...props} trace={levelsTrace} />, '');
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

      it('does not save the Span level at which a trace of one service opens', async () => {
        render(<TraceGraph {...props} trace={oneServiceTrace} />, '');
        expect(isSpanLevel()).toBe(true);

        await chooseOption('Time');
        await userEvent.click(saveButton());

        expect(useSavedTraceGraphOptionsStore.getState()).toEqual({ colorBy: 'time' });
      });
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
        expect(screen.getByTestId('location-search')).toHaveTextContent('graphCallOrder=on');

        await chooseOption('Call order');

        expect(layerOf('call-order')).toBeUndefined();
        expect(digraph.mountCount).toBe(1);
        expect(screen.getByTestId('location-search')).toHaveTextContent('graphCallOrder=off');
      }
    );

    it('computes the call order only while the option is on, and once for each graph', async () => {
      const getCallOrderNumbers = vi.spyOn(callOrder, 'getCallOrderNumbers');
      render(<TraceGraph {...props} trace={levelsTrace} />, '');

      await chooseOption('Time');
      expect(getCallOrderNumbers).not.toHaveBeenCalled();

      await chooseOption('Call order');
      expect(getCallOrderNumbers).toHaveBeenCalledTimes(1);
      const renderBadge = layerOf('call-order').renderNode;

      // A change of the coloring renders the graph again and changes neither the graph nor the numbers.
      await chooseOption('Self time');
      expect(getCallOrderNumbers).toHaveBeenCalledTimes(1);
      expect(layerOf('call-order').renderNode).toBe(renderBadge);

      await chooseOption('Endpoints');
      expect(getCallOrderNumbers).toHaveBeenCalledTimes(2);

      await chooseOption('Call order');
      await chooseOption('Spans');
      expect(getCallOrderNumbers).toHaveBeenCalledTimes(2);
      getCallOrderNumbers.mockRestore();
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

    it('disables the split by instance at the Span level', async () => {
      render(<TraceGraph {...props} trace={levelsTrace} />, '?graphDetail=span');

      fireEvent.mouseEnter(document.querySelector('.TraceGraphDisplayOptions'));

      expect(await screen.findByRole('checkbox', { name: 'Split by instance' })).toBeDisabled();
    });

    describe('the spacing', () => {
      const createdManagers = () => LayoutManager.mock.results.map(result => result.value);
      const spacingOfCreatedManagers = () =>
        LayoutManager.mock.calls.map(([{ nodesep, ranksep }]) => ({ nodesep, ranksep }));
      const compactSpacing = { nodesep: 0.12, ranksep: 0.5 };
      // The layout applies the defaults of Plexus to a manager that has neither value.
      const comfortableSpacing = { nodesep: undefined, ranksep: undefined };

      beforeEach(() => {
        LayoutManager.mockClear();
      });

      it.each([
        ['is compact when nothing sets it', '', compactSpacing],
        ['is compact at the Span level', '?graphDetail=span', compactSpacing],
        ['is the compact spacing that the URL chooses', '?graphSpacing=compact', compactSpacing],
        ['is the comfortable spacing that the URL chooses', '?graphSpacing=comfortable', comfortableSpacing],
        [
          'is comfortable at the Span level when the URL chooses it',
          '?graphDetail=span&graphSpacing=comfortable',
          comfortableSpacing,
        ],
        ['is compact when the URL has a value that is not known', '?graphSpacing=dense', compactSpacing],
      ])('%s', (_, search, spacing) => {
        render(<TraceGraph {...props} trace={levelsTrace} />, search);

        expect(spacingOfCreatedManagers()).toEqual([spacing]);
        expect(digraph.props.layoutManager).toBe(createdManagers()[0]);
      });

      it('passes no spacing key to the manager of the comfortable spacing', () => {
        render(<TraceGraph {...props} trace={levelsTrace} />, '?graphSpacing=comfortable');

        const [[managerOptions]] = LayoutManager.mock.calls;
        expect(managerOptions).not.toHaveProperty('nodesep');
        expect(managerOptions).not.toHaveProperty('ranksep');
      });

      it('is the saved spacing', () => {
        useSavedTraceGraphOptionsStore.setState({ spacing: EGraphSpacing.Comfortable });

        render(<TraceGraph {...props} trace={levelsTrace} />, '');

        expect(spacingOfCreatedManagers()).toEqual([comfortableSpacing]);
      });

      it('draws a new graph with a new manager when the spacing changes, and releases each manager once', async () => {
        const { unmount } = render(<TraceGraph {...props} trace={levelsTrace} />, '');

        await chooseOption('Comfortable');

        const [compactManager, comfortableManager] = createdManagers();
        expect(spacingOfCreatedManagers()).toEqual([compactSpacing, comfortableSpacing]);
        expect(compactManager.stopAndRelease).toHaveBeenCalledTimes(1);
        expect(comfortableManager.stopAndRelease).not.toHaveBeenCalled();
        expect(digraph.props.layoutManager).toBe(comfortableManager);
        expect(digraph.mountCount).toBe(2);
        expect(screen.getByTestId('location-search')).toHaveTextContent('?graphSpacing=comfortable');

        unmount();

        expect(compactManager.stopAndRelease).toHaveBeenCalledTimes(1);
        expect(comfortableManager.stopAndRelease).toHaveBeenCalledTimes(1);
      });

      it('draws a new graph of the Span level when the spacing changes', async () => {
        render(<TraceGraph {...props} trace={levelsTrace} />, '?graphDetail=span');

        await chooseOption('Comfortable');

        expect(spacingOfCreatedManagers()).toEqual([compactSpacing, comfortableSpacing]);
        expect(digraph.mountCount).toBe(2);
      });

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
      expect(help.querySelector('.VisitNode--legend')).toHaveTextContent('ServiceInstance×VisitsTime');
      expect(help).toHaveTextContent('A callee that reported no spans');
      expect(help.querySelector('.OpNode--legendNode')).not.toBeInTheDocument();
    });

    it.each(['', '?graphDetail=endpoint'])(
      'explains the edges and the self time of visit nodes in the help, for the URL "%s"',
      async search => {
        render(<TraceGraph {...props} trace={levelsTrace} />, search);

        await userEvent.click(screen.getByTestId('help-icon'));

        const help = screen.getByTestId('help-content');
        expect(
          Array.from(help.querySelectorAll('.TraceGraph--legendText'), text => text.textContent)
        ).toEqual(['Call', 'Messages only', 'Failed']);
        expect(help.lastElementChild).toHaveTextContent(
          'Self time of a node is the sum of the self times of its visits. The self time of a visit is its ' +
            'duration minus the time during which it waits for the visits that it calls.'
        );
        expect(help).not.toHaveTextContent('in a span');
      }
    );

    it('explains the node of the Endpoint level in the help', async () => {
      render(<TraceGraph {...props} trace={levelsTrace} />, '?graphDetail=endpoint');

      await userEvent.click(screen.getByTestId('help-icon'));

      expect(screen.getByTestId('help-content').querySelector('.VisitNode--legend')).toHaveTextContent(
        'ServiceInstanceEndpoint×VisitsTime'
      );
    });
  });
});
