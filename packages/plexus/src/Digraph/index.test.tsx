// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { assertType, vi } from 'vitest';
import Digraph from './index';
import { TLayer } from './types';
import LayoutManager from '../LayoutManager';
import { TCancelled, TEdge, TLayoutDone, TVertex } from '../types';
import ZoomManager, { zoomIdentity } from '../zoom/ZoomManager';

const vertices: TVertex<{ name: string }>[] = [
  { key: 'a', name: 'a' },
  { key: 'b', name: 'b' },
];
const edges: TEdge[] = [{ from: 'a', to: 'b' }];

const renderNodeLayer: TLayer = {
  key: 'test-layer',
  layerType: 'html',
  renderNode: () => <div />,
};

const renderEdgeLayer: TLayer = {
  edges: true,
  key: 'edges',
  layerType: 'svg',
};

const renderEdgeLabelLayer: TLayer = {
  edges: true,
  key: 'edge-labels',
  layerType: 'html',
};

const createMeasurableLayer = (key = 'nodes') =>
  ({
    key,
    layerType: 'html',
    measurable: true,
    measureNode: () => ({ height: 10, width: 10 }),
    renderNode: () => <div />,
  }) as TLayer;

const createLayoutManager = () => ({
  getLayout: vi.fn(() => ({
    layout: new Promise<never>(() => {}),
    positions: new Promise<never>(() => {}),
  })),
});

type TTestLayoutDone = TLayoutDone<{ name: string }, unknown>;

const completedLayout: TTestLayoutDone = {
  edges: [
    {
      edge: edges[0],
      pathPoints: [
        [0, 0],
        [20, 0],
      ],
    },
  ],
  graph: { height: 10, scale: 1, width: 20 },
  isCancelled: false,
  vertices: vertices.map((vertex, index) => ({
    height: 10,
    left: index * 20,
    top: 0,
    vertex,
    width: 10,
  })),
};

const createPendingLayoutManager = () => {
  let resolveLayout: (result: TTestLayoutDone | TCancelled) => void = () => {};
  const layout = new Promise<TTestLayoutDone | TCancelled>(resolve => {
    resolveLayout = resolve;
  });
  return {
    layoutManager: {
      getLayout: vi.fn(() => ({ layout, positions: new Promise<never>(() => {}) })),
    },
    resolveLayout,
  };
};

const createTransitionLayoutManager = () => {
  let completeLayout: (result: TTestLayoutDone) => void = () => {};
  const layout = {
    then: (onFulfilled: (result: TTestLayoutDone) => void) => {
      completeLayout = onFulfilled;
      return layout;
    },
  } as unknown as Promise<TTestLayoutDone>;
  return {
    completeLayout: (result: TTestLayoutDone) => completeLayout(result),
    layoutManager: {
      getLayout: vi.fn(() => ({ layout, positions: new Promise<never>(() => {}) })),
    },
  };
};

describe('Digraph', () => {
  it('preserves the static helpers consumed by graph views', () => {
    expect(Digraph.propsFactories.classNameIsSmall).toBeTypeOf('function');
    expect(Digraph.propsFactories.scaleOpacity).toBeTypeOf('function');
    expect(Digraph.scaleProperty.opacity).toBe(Digraph.propsFactories.scaleOpacity);
  });

  it('renders an empty graph with default props', () => {
    const layoutManager = createLayoutManager();
    const { container } = render(
      <Digraph
        edges={[]}
        layers={[renderNodeLayer]}
        layoutManager={layoutManager as unknown as LayoutManager}
        measurableNodesKey="nodes"
        vertices={[]}
      />
    );

    expect(container.querySelector('.plexus-Digraph')).not.toBeNull();
  });

  it('starts layout after measurable nodes report their sizes', async () => {
    const layoutManager = createLayoutManager();
    render(
      <Digraph
        edges={edges}
        layers={[createMeasurableLayer()]}
        layoutManager={layoutManager as unknown as LayoutManager}
        measurableNodesKey="nodes"
        vertices={vertices}
      />
    );

    await waitFor(() => {
      expect(layoutManager.getLayout).toHaveBeenCalledWith(edges, expect.any(Array));
    });
  });

  it.each([
    {
      description: 'one vertex',
      edgelessVertices: vertices.slice(0, 1),
      expectedTransforms: ['translate(0px,0px)'],
    },
    {
      description: 'two unconnected vertices',
      edgelessVertices: vertices,
      expectedTransforms: ['translate(0px,0px)', 'translate(20px,0px)'],
    },
  ])(
    'lays out and renders $description when there are no edges',
    async ({ edgelessVertices, expectedTransforms }) => {
      const { layoutManager, resolveLayout } = createPendingLayoutManager();
      const noEdges: TEdge[] = [];
      const { container } = render(
        <Digraph
          edges={noEdges}
          layers={[renderEdgeLayer, createMeasurableLayer()]}
          layoutManager={layoutManager as unknown as LayoutManager}
          measurableNodesKey="nodes"
          vertices={edgelessVertices}
        />
      );

      await waitFor(() => {
        expect(layoutManager.getLayout).toHaveBeenCalledWith(
          noEdges,
          edgelessVertices.map(vertex => ({ height: 10, vertex, width: 10 }))
        );
      });
      await act(async () =>
        resolveLayout({
          ...completedLayout,
          edges: [],
          vertices: completedLayout.vertices.slice(0, edgelessVertices.length),
        })
      );

      const nodes = Array.from(
        container.querySelectorAll<HTMLElement>('.plexus-Digraph--MeasurableHtmlNode')
      );
      expect(nodes.map(node => node.style.transform)).toEqual(expectedTransforms);
      expect(nodes.filter(node => node.style.visibility === 'hidden')).toEqual([]);
      expect(container.querySelectorAll('.plexus-Digraph--SvgEdge')).toHaveLength(0);
    }
  );

  it('rejects measurements from a layer other than the configured one', () => {
    const layoutManager = createLayoutManager();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      expect(() =>
        render(
          <Digraph
            edges={edges}
            layers={[createMeasurableLayer('wrong-key')]}
            layoutManager={layoutManager as unknown as LayoutManager}
            measurableNodesKey="nodes"
            vertices={vertices}
          />
        )
      ).toThrow(/Key mismatch for measuring nodes/);
    } finally {
      consoleError.mockRestore();
    }
  });

  it('renders the minimap and disposes zoom listeners on unmount', () => {
    const layoutManager = createLayoutManager();
    const dispose = vi.spyOn(ZoomManager.prototype, 'dispose');

    try {
      const { container, unmount } = render(
        <Digraph
          edges={[]}
          layers={[renderNodeLayer]}
          layoutManager={layoutManager as unknown as LayoutManager}
          measurableNodesKey="nodes"
          minimap
          vertices={[]}
          zoom
        />
      );

      expect(container.querySelector('.plexus-MiniMap')).not.toBeNull();

      unmount();
      expect(dispose).toHaveBeenCalledTimes(1);
    } finally {
      dispose.mockRestore();
    }
  });

  it('resets the current transform before the first layout completes', () => {
    const layoutManager = createLayoutManager();
    const setElement = vi.spyOn(ZoomManager.prototype, 'setElement');

    try {
      render(
        <Digraph
          edges={[]}
          layers={[renderNodeLayer]}
          layoutManager={layoutManager as unknown as LayoutManager}
          measurableNodesKey="nodes"
          vertices={[]}
          zoom
        />
      );
      const zoomManager = setElement.mock.instances[0] as ZoomManager;

      act(() => zoomManager.zoomIn());
      expect(zoomManager.getTransform().k).toBe(1.2);

      act(() => zoomManager.resetZoom());
      expect(zoomManager.getTransform()).toBe(zoomIdentity);
      expect(zoomManager.getProps()).toMatchObject({ k: 1, x: 0, y: 0 });

      act(() => zoomManager.zoomIn());
      expect(zoomManager.getTransform().k).toBe(1.2);
    } finally {
      setElement.mockRestore();
    }
  });

  it('renders edges and sizes zoom when layout completes', async () => {
    const { layoutManager, resolveLayout } = createPendingLayoutManager();
    const setContentSize = vi.spyOn(ZoomManager.prototype, 'setContentSize');

    try {
      const { container } = render(
        <Digraph
          edges={edges}
          layers={[renderEdgeLayer, createMeasurableLayer()]}
          layoutManager={layoutManager as unknown as LayoutManager}
          measurableNodesKey="nodes"
          vertices={vertices}
          zoom
        />
      );
      await waitFor(() => expect(layoutManager.getLayout).toHaveBeenCalledTimes(1));

      await act(async () => resolveLayout(completedLayout));

      await waitFor(() => {
        expect(container.querySelector('.plexus-Digraph--SvgEdgesLayer')).not.toBeNull();
      });
      expect(setContentSize).toHaveBeenCalledWith(completedLayout.graph);
    } finally {
      setContentSize.mockRestore();
    }
  });

  it('keeps nodes hidden and draws no edges when the layout is cancelled', async () => {
    const { layoutManager, resolveLayout } = createPendingLayoutManager();
    const setContentSize = vi.spyOn(ZoomManager.prototype, 'setContentSize');

    try {
      const { container } = render(
        <Digraph
          edges={edges}
          layers={[renderEdgeLayer, createMeasurableLayer()]}
          layoutManager={layoutManager as unknown as LayoutManager}
          measurableNodesKey="nodes"
          vertices={vertices}
          zoom
        />
      );
      await waitFor(() => expect(layoutManager.getLayout).toHaveBeenCalledTimes(1));

      await act(async () => resolveLayout({ isCancelled: true }));

      const nodes = Array.from(
        container.querySelectorAll<HTMLElement>('.plexus-Digraph--MeasurableHtmlNode')
      );
      expect(nodes.map(node => node.style.visibility)).toEqual(['hidden', 'hidden']);
      expect(container.querySelector('.plexus-Digraph--SvgEdgesLayer')).toBeNull();
      expect(setContentSize).not.toHaveBeenCalled();
    } finally {
      setContentSize.mockRestore();
    }
  });

  it('measures, lays out and draws the layers of HTML and SVG layer groups', async () => {
    const { layoutManager, resolveLayout } = createPendingLayoutManager();
    const layers: [TLayer, TLayer] = [
      {
        key: 'svg-group',
        layerType: 'svg',
        defs: [{ localId: 'arrow' }],
        layers: [{ edges: true, key: 'edges', markerEndId: 'arrow' }],
        setOnContainer: { 'data-testid': 'svg-group' },
      },
      {
        key: 'html-group',
        layerType: 'html',
        layers: [{ key: 'nodes', measurable: true, renderNode: vertex => vertex.key }],
        setOnContainer: { 'data-testid': 'html-group' },
      },
    ];
    const { getByTestId } = render(
      <Digraph
        edges={edges}
        layers={layers}
        layoutManager={layoutManager as unknown as LayoutManager}
        measurableNodesKey="nodes"
        vertices={vertices}
      />
    );
    await waitFor(() => {
      expect(layoutManager.getLayout).toHaveBeenCalledWith(
        edges,
        vertices.map(vertex => ({ height: 0, vertex, width: 0 }))
      );
    });
    expect(getByTestId('svg-group').querySelector('.plexus-Digraph--SvgEdge')).toBeNull();

    await act(async () => resolveLayout(completedLayout));

    const nodes = Array.from(
      getByTestId('html-group').querySelectorAll<HTMLElement>('.plexus-Digraph--MeasurableHtmlNode')
    );
    expect(nodes.map(node => [node.textContent, node.style.transform])).toEqual([
      ['a', 'translate(0px,0px)'],
      ['b', 'translate(20px,0px)'],
    ]);
    const svgGroup = getByTestId('svg-group');
    const marker = svgGroup.querySelector('defs > marker');
    expect(marker).not.toBeNull();
    expect(svgGroup.querySelector('.plexus-Digraph--SvgEdge')?.getAttribute('marker-end')).toBe(
      `url(#${marker?.id})`
    );
  });

  it('throws for a layer that has no nodes, edges or nested layers', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      expect(() =>
        render(
          <Digraph
            edges={edges}
            layers={[{ key: 'empty', layerType: 'html' } as unknown as TLayer]}
            layoutManager={createLayoutManager() as unknown as LayoutManager}
            measurableNodesKey="nodes"
            vertices={vertices}
          />
        )
      ).toThrow('Unrecognized layer');
    } finally {
      consoleError.mockRestore();
    }
  });

  it('opens the graph with the zoom fit options that it had when it mounted', async () => {
    const { layoutManager, resolveLayout } = createPendingLayoutManager();
    const measurableLayer = createMeasurableLayer();
    const setElement = vi.spyOn(ZoomManager.prototype, 'setElement');
    const clientWidth = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(500);
    const clientHeight = vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(500);

    const renderGraph = (openingScaleMax: number) => (
      <Digraph
        edges={edges}
        layers={[renderEdgeLayer, measurableLayer]}
        layoutManager={layoutManager as unknown as LayoutManager}
        measurableNodesKey="nodes"
        vertices={vertices}
        zoom
        zoomFitOptions={{ openingScaleMax }}
      />
    );

    try {
      const { rerender } = render(renderGraph(1));
      await waitFor(() => expect(layoutManager.getLayout).toHaveBeenCalledTimes(1));
      const zoomManager = setElement.mock.instances[0] as ZoomManager;

      await act(async () => resolveLayout(completedLayout));

      // The graph is 20 by 10 and fits the view at a scale of 10, which the cap limits to 1.
      // x = (500 - 20) / 2; y = (500 - 10) / 2
      expect(zoomManager.getTransform()).toMatchObject({ k: 1, x: 240, y: 245 });

      rerender(renderGraph(2));
      act(() => zoomManager.resetZoom());
      expect(zoomManager.getTransform()).toMatchObject({ k: 1, x: 240, y: 245 });
    } finally {
      clientHeight.mockRestore();
      clientWidth.mockRestore();
      setElement.mockRestore();
    }
  });

  describe('with a graph that is too tall for the floor on the opening scale', () => {
    // The view is 1000 by 500 above the bottom margin, and the graph is 240 by 1200 at the floor of 0.6.
    // The center of vertex `b` is at (50, 1000).
    const tallLayout: TTestLayoutDone = {
      ...completedLayout,
      graph: { height: 2000, scale: 1, width: 400 },
      vertices: [
        { height: 100, left: 0, top: 0, vertex: vertices[0], width: 100 },
        { height: 100, left: 0, top: 950, vertex: vertices[1], width: 100 },
      ],
    };

    // Mounts the graph with the first key. When a second key is given, the graph mounts without the
    // layer that measures the nodes, and it gets that layer together with the second key, so that the
    // layout is requested by a render that has the second key.
    const openTallGraph = async (openingVertexKey?: string, openingVertexKeyAfterMount?: string) => {
      const { layoutManager, resolveLayout } = createPendingLayoutManager();
      const measurableLayer = createMeasurableLayer();
      const setElement = vi.spyOn(ZoomManager.prototype, 'setElement');
      const clientWidth = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1000);
      const clientHeight = vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(600);
      const renderGraph = (key: string | undefined, layers: [TLayer, ...TLayer[]]) => (
        <Digraph
          edges={edges}
          layers={layers}
          layoutManager={layoutManager as unknown as LayoutManager}
          measurableNodesKey="nodes"
          openingVertexKey={key}
          vertices={vertices}
          zoom
          zoomFitOptions={{ openingScaleMin: 0.6, bottomMargin: 100 }}
        />
      );
      try {
        if (openingVertexKeyAfterMount === undefined) {
          render(renderGraph(openingVertexKey, [renderEdgeLayer, measurableLayer]));
        } else {
          const { rerender } = render(renderGraph(openingVertexKey, [renderEdgeLayer]));
          expect(layoutManager.getLayout).not.toHaveBeenCalled();
          rerender(renderGraph(openingVertexKeyAfterMount, [renderEdgeLayer, measurableLayer]));
        }
        await waitFor(() => expect(layoutManager.getLayout).toHaveBeenCalledTimes(1));
        const zoomManager = setElement.mock.instances[0] as ZoomManager;
        await act(async () => resolveLayout(tallLayout));
        const openingTransform = zoomManager.getTransform();
        act(() => zoomManager.zoomIn());
        act(() => zoomManager.resetZoom());
        return { openingTransform, resetTransform: zoomManager.getTransform() };
      } finally {
        clientHeight.mockRestore();
        clientWidth.mockRestore();
        setElement.mockRestore();
      }
    };

    it('opens with the vertex of the opening vertex key in the center, and resets the zoom to it', async () => {
      const { openingTransform, resetTransform } = await openTallGraph('b');
      // x = (1000 - 240) / 2; y = 500 / 2 - 0.6 * 1000
      expect(openingTransform).toMatchObject({ k: 0.6, x: 380, y: -350 });
      expect(resetTransform).toMatchObject({ k: 0.6, x: 380, y: -350 });
    });

    it('keeps the opening vertex key that it had when it mounted', async () => {
      // With vertex `a`, whose center is at (50, 50), the view would end at the top edge, where y = 0.
      const { openingTransform, resetTransform } = await openTallGraph('b', 'a');
      expect(openingTransform).toMatchObject({ k: 0.6, x: 380, y: -350 });
      expect(resetTransform).toMatchObject({ k: 0.6, x: 380, y: -350 });
    });

    it('opens on the top edge when the opening vertex key names no vertex', async () => {
      const { openingTransform, resetTransform } = await openTallGraph('no-such-vertex');
      expect(openingTransform).toMatchObject({ k: 0.6, x: 380, y: 0 });
      expect(resetTransform).toMatchObject({ k: 0.6, x: 380, y: 0 });
    });

    it('opens on the top edge without an opening vertex key', async () => {
      const { openingTransform } = await openTallGraph();
      expect(openingTransform).toMatchObject({ k: 0.6, x: 380, y: 0 });
    });
  });

  it('restores completed layout and zoom size after Activity reveals the graph', async () => {
    const { layoutManager, resolveLayout } = createPendingLayoutManager();
    const measurableLayer = createMeasurableLayer();
    const setContentSize = vi.spyOn(ZoomManager.prototype, 'setContentSize');

    try {
      const { container, rerender } = render(
        <React.Activity mode="visible">
          <Digraph
            edges={edges}
            layers={[renderEdgeLayer, measurableLayer]}
            layoutManager={layoutManager as unknown as LayoutManager}
            measurableNodesKey="nodes"
            vertices={vertices}
            zoom
          />
        </React.Activity>
      );
      await waitFor(() => expect(layoutManager.getLayout).toHaveBeenCalledTimes(1));

      rerender(
        <React.Activity mode="hidden">
          <Digraph
            edges={edges}
            layers={[renderEdgeLayer, measurableLayer]}
            layoutManager={layoutManager as unknown as LayoutManager}
            measurableNodesKey="nodes"
            vertices={vertices}
            zoom
          />
        </React.Activity>
      );
      await act(async () => resolveLayout(completedLayout));
      expect(setContentSize).not.toHaveBeenCalled();

      rerender(
        <React.Activity mode="visible">
          <Digraph
            edges={edges}
            layers={[renderEdgeLayer, measurableLayer]}
            layoutManager={layoutManager as unknown as LayoutManager}
            measurableNodesKey="nodes"
            vertices={vertices}
            zoom
          />
        </React.Activity>
      );

      await waitFor(() => {
        expect(container.querySelector('.plexus-Digraph--SvgEdgesLayer')).not.toBeNull();
      });
      expect(setContentSize).toHaveBeenCalledWith(completedLayout.graph);
    } finally {
      setContentSize.mockRestore();
    }
  });

  it('restores zoom size when revealed before a hidden layout state update commits', async () => {
    const { completeLayout, layoutManager } = createTransitionLayoutManager();
    const measurableLayer = createMeasurableLayer();
    const setElement = vi.spyOn(ZoomManager.prototype, 'setElement');

    const renderActivity = (mode: 'hidden' | 'visible') => (
      <React.Activity mode={mode}>
        <Digraph
          edges={edges}
          layers={[renderEdgeLayer, measurableLayer]}
          layoutManager={layoutManager as unknown as LayoutManager}
          measurableNodesKey="nodes"
          minimap
          vertices={vertices}
          zoom
        />
      </React.Activity>
    );

    try {
      const { container, rerender } = render(renderActivity('visible'));
      await waitFor(() => expect(layoutManager.getLayout).toHaveBeenCalledTimes(1));
      const zoomManager = setElement.mock.instances[0] as ZoomManager;

      rerender(renderActivity('hidden'));
      act(() => {
        React.startTransition(() => completeLayout(completedLayout));
        rerender(renderActivity('visible'));
      });

      await waitFor(() => {
        expect(container.querySelector('.plexus-Digraph--SvgEdgesLayer')).not.toBeNull();
        expect(zoomManager.getProps()).toMatchObject({ contentHeight: 10, contentWidth: 20 });
      });
    } finally {
      setElement.mockRestore();
    }
  });

  it('preserves zoom size and transform when Activity hides an already completed graph', async () => {
    const { layoutManager, resolveLayout } = createPendingLayoutManager();
    const measurableLayer = createMeasurableLayer();
    const setElement = vi.spyOn(ZoomManager.prototype, 'setElement');

    const renderActivity = (mode: 'hidden' | 'visible') => (
      <React.Activity mode={mode}>
        <Digraph
          edges={edges}
          layers={[renderEdgeLayer, measurableLayer]}
          layoutManager={layoutManager as unknown as LayoutManager}
          measurableNodesKey="nodes"
          minimap
          vertices={vertices}
          zoom
        />
      </React.Activity>
    );

    try {
      const { container, rerender } = render(renderActivity('visible'));
      await waitFor(() => expect(layoutManager.getLayout).toHaveBeenCalledTimes(1));
      await act(async () => resolveLayout(completedLayout));
      await waitFor(() => {
        expect(container.querySelector('.plexus-Digraph--SvgEdgesLayer')).not.toBeNull();
      });
      const zoomManager = setElement.mock.instances[0] as ZoomManager;
      const userTransform = zoomIdentity.translate(42, 17).scale(2.5);
      (zoomManager as unknown as { currentTransform: typeof userTransform }).currentTransform = userTransform;
      expect(zoomManager.getProps()).toMatchObject({ contentHeight: 10, contentWidth: 20 });

      rerender(renderActivity('hidden'));
      rerender(renderActivity('visible'));

      await waitFor(() => expect(setElement).toHaveBeenCalledTimes(2));
      expect(setElement.mock.calls[1][0]).toBe(setElement.mock.calls[0][0]);
      expect(zoomManager.getProps()).toMatchObject({
        contentHeight: 10,
        contentWidth: 20,
        k: 2.5,
        x: 42,
        y: 17,
      });
      await waitFor(() => {
        expect(
          container.querySelector('.plexus-Digraph--SvgLayer--transformer')?.getAttribute('transform')
        ).toBe('translate(42,17) scale(2.5)');
      });
      expect(container.querySelector('.plexus-Digraph--SvgEdgesLayer')).not.toBeNull();
      expect(container.querySelector('.plexus-MiniMap')).not.toBeNull();
    } finally {
      setElement.mockRestore();
    }
  });

  it('restores zoom size when a pending layout resolves under Suspense', async () => {
    const { layoutManager, resolveLayout } = createPendingLayoutManager();
    const measurableLayer = createMeasurableLayer();
    const setElement = vi.spyOn(ZoomManager.prototype, 'setElement');
    const suspensePromise = new Promise<never>(() => {});

    const Suspender = ({ suspend }: { suspend: boolean }) => {
      if (suspend) {
        throw suspensePromise;
      }
      return null;
    };
    const renderSuspense = (suspend: boolean) => (
      <React.Suspense fallback={<div data-testid="suspense-fallback" />}>
        <Digraph
          edges={edges}
          layers={[renderEdgeLayer, measurableLayer]}
          layoutManager={layoutManager as unknown as LayoutManager}
          measurableNodesKey="nodes"
          minimap
          vertices={vertices}
          zoom
        />
        <Suspender suspend={suspend} />
      </React.Suspense>
    );

    try {
      const { container, rerender } = render(renderSuspense(false));
      await waitFor(() => expect(layoutManager.getLayout).toHaveBeenCalledTimes(1));

      rerender(renderSuspense(true));
      await waitFor(() =>
        expect(container.querySelector('[data-testid="suspense-fallback"]')).not.toBeNull()
      );
      await act(async () => resolveLayout(completedLayout));
      const zoomManager = setElement.mock.instances[0] as ZoomManager;
      expect(zoomManager.getProps()).toMatchObject({ contentHeight: 1, contentWidth: 1 });

      rerender(renderSuspense(false));

      await waitFor(() => {
        expect(container.querySelector('.plexus-Digraph--SvgEdgesLayer')).not.toBeNull();
        expect(zoomManager.getProps()).toMatchObject({ contentHeight: 10, contentWidth: 20 });
      });
      expect(setElement).toHaveBeenCalledTimes(2);
      expect(container.querySelector('.plexus-MiniMap')).not.toBeNull();
    } finally {
      setElement.mockRestore();
    }
  });

  it('skips zoom updates when layout completes after unmount', async () => {
    const { layoutManager, resolveLayout } = createPendingLayoutManager();
    const setContentSize = vi.spyOn(ZoomManager.prototype, 'setContentSize');

    try {
      const { unmount } = render(
        <Digraph
          edges={edges}
          layers={[createMeasurableLayer()]}
          layoutManager={layoutManager as unknown as LayoutManager}
          measurableNodesKey="nodes"
          vertices={vertices}
          zoom
        />
      );
      await waitFor(() => expect(layoutManager.getLayout).toHaveBeenCalledTimes(1));
      unmount();

      await act(async () => {
        resolveLayout({
          edges: [],
          graph: { height: 10, scale: 1, width: 10 },
          isCancelled: false,
          vertices: [],
        });
      });

      expect(setContentSize).not.toHaveBeenCalled();
    } finally {
      setContentSize.mockRestore();
    }
  });

  it('moves and scales an edge label with its edge when the graph is zoomed', async () => {
    const { layoutManager, resolveLayout } = createPendingLayoutManager();
    const setElement = vi.spyOn(ZoomManager.prototype, 'setElement');
    const labelledEdges: TEdge[] = [{ from: 'a', to: 'b', label: '7' }];

    try {
      const { container } = render(
        <Digraph
          edges={labelledEdges}
          layers={[renderEdgeLayer, createMeasurableLayer(), renderEdgeLabelLayer]}
          layoutManager={layoutManager as unknown as LayoutManager}
          measurableNodesKey="nodes"
          vertices={vertices}
          zoom
        />
      );
      const zoomManager = setElement.mock.instances[0] as ZoomManager;
      await waitFor(() => expect(layoutManager.getLayout).toHaveBeenCalledTimes(1));
      expect(container.querySelector('.plexus-Digraph--HtmlEdgesLayer')).toBeNull();

      await act(async () =>
        resolveLayout({
          ...completedLayout,
          edges: [
            {
              edge: labelledEdges[0],
              pathPoints: [
                [0, 0],
                [5, 0],
                [15, 0],
                [20, 0],
              ],
            },
          ],
        })
      );

      const getLabelLayer = () => container.querySelector<HTMLElement>('.plexus-Digraph--HtmlEdgesLayer')!;
      const getEdgeTransform = () =>
        container
          .querySelector('.plexus-Digraph--SvgEdgesLayer')!
          .closest('g[transform]')!
          .getAttribute('transform');
      await waitFor(() => expect(getLabelLayer()).not.toBeNull());
      expect(getLabelLayer().querySelector('.plexus-Digraph--HtmlEdge')!.textContent).toBe('7');
      // The label layer comes after the nodes layer, so labels are drawn above nodes.
      expect(getLabelLayer().previousElementSibling!.className).toContain('MeasurableNodesLayer');

      const transformBeforeZoom = getLabelLayer().style.transform;
      act(() => zoomManager.zoomIn());
      const { x, y, k } = zoomManager.getTransform();

      expect(getLabelLayer().style.transform).not.toBe(transformBeforeZoom);
      expect(getLabelLayer().style.transform).toBe(
        `translate(${x.toFixed()}px, ${y.toFixed()}px) scale(${k})`
      );
      expect(getEdgeTransform()).toBe(`translate(${x.toFixed()},${y.toFixed()}) scale(${k})`);
    } finally {
      setElement.mockRestore();
    }
  });

  // `pnpm run tsc-lint` runs this test: `assertType` does nothing at run time.
  it('takes markers on an SVG edges layer and rejects them on an HTML edges layer', () => {
    assertType<TLayer>({ edges: true, key: 'e', layerType: 'svg', markerEndId: 'a', markerStartId: 'b' });
    // @ts-expect-error An HTML edges layer draws no path, so it takes no end marker.
    assertType<TLayer>({ edges: true, key: 'e', layerType: 'html', markerEndId: 'a' });
    // @ts-expect-error An HTML edges layer draws no path, so it takes no start marker.
    assertType<TLayer>({ edges: true, key: 'e', layerType: 'html', markerStartId: 'b' });
  });
});
