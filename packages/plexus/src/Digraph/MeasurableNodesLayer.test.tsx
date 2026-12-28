// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render } from '@testing-library/react';
import { zoomIdentity } from 'd3-zoom';

import MeasurableNodesLayer from './MeasurableNodesLayer';
import { ELayerType, ELayoutPhase, TExposedGraphState } from './types';
import { TLayoutVertex, TVertex } from '../types';

type TTestVertex = { key: string; label: string };

const verticesA: TVertex<TTestVertex>[] = [
  { key: 'v1', label: 'First' },
  { key: 'v2', label: 'Second' },
];

const verticesB: TVertex<TTestVertex>[] = [{ key: 'v3', label: 'Third' }];

const getClassName = (name: string) => `Plexus--${name}`;

function makeGraphState(
  layoutPhase: ELayoutPhase,
  vertices: TVertex<TTestVertex>[] = verticesA,
  layoutVertices: TLayoutVertex<TTestVertex>[] | null = null
): TExposedGraphState<TTestVertex> {
  return {
    edges: [],
    layoutEdges: null,
    layoutGraph: null,
    layoutPhase,
    layoutVertices,
    renderUtils: {
      getGlobalId: (name: string) => `id-${name}`,
      getZoomTransform: () => zoomIdentity,
    },
    vertices,
    zoomTransform: zoomIdentity,
  };
}

describe('MeasurableNodesLayer', () => {
  let offsetWidthSpy: ReturnType<typeof vi.spyOn>;
  let offsetHeightSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    offsetWidthSpy = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(110);
    offsetHeightSpy = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(42);
  });

  afterEach(() => {
    offsetWidthSpy.mockRestore();
    offsetHeightSpy.mockRestore();
  });

  it('renders an HTML layer and measures node DOM dimensions during CalcSizes', () => {
    const setSizeVertices = vi.fn();

    const { container } = render(
      <MeasurableNodesLayer<TTestVertex>
        getClassName={getClassName}
        graphState={makeGraphState(ELayoutPhase.CalcSizes)}
        layerType={ELayerType.Html}
        renderNode={v => <span>{v.label}</span>}
        senderKey="nodes-html"
        setOnContainer={{ 'data-layer': 'custom-container' }}
        setOnNode={v => ({ 'data-vertex': v.key })}
        setSizeVertices={setSizeVertices}
      />
    );

    const layer = container.querySelector('.Plexus--MeasurableNodesLayer');
    expect(layer).not.toBeNull();
    expect(layer?.tagName).toBe('DIV');
    expect(layer?.getAttribute('data-layer')).toBe('custom-container');
    expect(container.querySelector('[data-vertex="v1"]')?.textContent).toBe('First');
    expect(container.querySelector('[data-vertex="v2"]')?.textContent).toBe('Second');

    expect(setSizeVertices).toHaveBeenCalledTimes(1);
    expect(setSizeVertices).toHaveBeenCalledWith('nodes-html', [
      { vertex: verticesA[0], width: 110, height: 42 },
      { vertex: verticesA[1], width: 110, height: 42 },
    ]);
  });

  it('renders an SVG layer and measures via getBBox during CalcSizes', () => {
    const setSizeVertices = vi.fn();
    const origGetBBox = (SVGElement.prototype as unknown as { getBBox?: () => DOMRect }).getBBox;
    const mockGetBBox = vi.fn(() => ({ width: 88, height: 26 }) as DOMRect);
    (SVGElement.prototype as unknown as { getBBox: () => DOMRect }).getBBox = mockGetBBox;

    try {
      const { container } = render(
        <svg>
          <MeasurableNodesLayer<TTestVertex>
            getClassName={getClassName}
            graphState={makeGraphState(ELayoutPhase.CalcSizes)}
            layerType={ELayerType.Svg}
            renderNode={v => <text>{v.label}</text>}
            senderKey="nodes-svg"
            setSizeVertices={setSizeVertices}
          />
        </svg>
      );

      const layer = container.querySelector('g.Plexus--MeasurableNodesLayer');
      expect(layer).not.toBeNull();
      expect(mockGetBBox).toHaveBeenCalledTimes(2);
      expect(setSizeVertices).toHaveBeenCalledTimes(1);
      expect(setSizeVertices).toHaveBeenCalledWith('nodes-svg', [
        { vertex: verticesA[0], width: 88, height: 26 },
        { vertex: verticesA[1], width: 88, height: 26 },
      ]);
    } finally {
      if (origGetBBox) {
        (SVGElement.prototype as unknown as { getBBox: () => DOMRect }).getBBox = origGetBBox;
      } else {
        delete (SVGElement.prototype as unknown as { getBBox?: () => DOMRect }).getBBox;
      }
    }
  });

  it('does not call setSizeVertices outside CalcSizes and forwards layoutVertices to nodes', () => {
    const setSizeVertices = vi.fn();
    const layoutVertices: TLayoutVertex<TTestVertex>[] = [
      { vertex: verticesA[0], left: 15, top: 25, width: 110, height: 42 },
      { vertex: verticesA[1], left: 150, top: 25, width: 110, height: 42 },
    ];

    const { container } = render(
      <MeasurableNodesLayer<TTestVertex>
        getClassName={getClassName}
        graphState={makeGraphState(ELayoutPhase.Done, verticesA, layoutVertices)}
        layerType={ELayerType.Html}
        renderNode={v => <span>{v.label}</span>}
        senderKey="nodes-done"
        setOnNode={v => ({ 'data-vertex': v.key })}
        setSizeVertices={setSizeVertices}
      />
    );

    expect(setSizeVertices).not.toHaveBeenCalled();
    const firstNode = container.querySelector('[data-vertex="v1"]') as HTMLElement;
    expect(firstNode.style.transform).toBe('translate(15px,25px)');
  });

  it('supports custom measureNode with wrapper and wrapper-size utilities', () => {
    const setSizeVertices = vi.fn();
    const seenWrappers: Array<HTMLDivElement | null | undefined> = [];
    const seenSizes: Array<{ width: number; height: number }> = [];

    const measureNode: NonNullable<
      React.ComponentProps<typeof MeasurableNodesLayer<TTestVertex>>['measureNode']
    > = vi.fn((vertex, utils) => {
      expect(utils.layerType).toBe(ELayerType.Html);
      const wrapper = utils.getWrapper();
      seenWrappers.push('htmlWrapper' in wrapper ? wrapper.htmlWrapper : undefined);
      const measured = utils.getWrapperSize();
      seenSizes.push(measured);
      return {
        width: measured.width + (vertex.key === 'v1' ? 10 : 20),
        height: measured.height + 8,
      };
    });

    render(
      <MeasurableNodesLayer<TTestVertex>
        getClassName={getClassName}
        graphState={makeGraphState(ELayoutPhase.CalcSizes)}
        layerType={ELayerType.Html}
        measureNode={measureNode}
        renderNode={v => <span>{v.label}</span>}
        senderKey="nodes-custom"
        setSizeVertices={setSizeVertices}
      />
    );

    expect(measureNode).toHaveBeenCalledTimes(2);
    expect(seenWrappers[0]).toBeInstanceOf(HTMLDivElement);
    expect(seenWrappers[1]).toBeInstanceOf(HTMLDivElement);
    expect(seenWrappers[0]).not.toBe(seenWrappers[1]);
    expect(seenSizes).toEqual([
      { width: 110, height: 42 },
      { width: 110, height: 42 },
    ]);
    expect(setSizeVertices).toHaveBeenCalledWith('nodes-custom', [
      { vertex: verticesA[0], width: 120, height: 50 },
      { vertex: verticesA[1], width: 130, height: 50 },
    ]);
  });

  it('provides svgWrapper and Svg layerType to custom measureNode in SVG mode', () => {
    const setSizeVertices = vi.fn();
    const origGetBBox = (SVGElement.prototype as unknown as { getBBox?: () => DOMRect }).getBBox;
    (SVGElement.prototype as unknown as { getBBox: () => DOMRect }).getBBox = vi.fn(
      () => ({ width: 64, height: 24 }) as DOMRect
    );

    const seenWrappers: Array<SVGGElement | null | undefined> = [];
    const measureNode: NonNullable<
      React.ComponentProps<typeof MeasurableNodesLayer<TTestVertex>>['measureNode']
    > = vi.fn((_vertex, utils) => {
      expect(utils.layerType).toBe(ELayerType.Svg);
      const wrapper = utils.getWrapper();
      seenWrappers.push('svgWrapper' in wrapper ? wrapper.svgWrapper : undefined);
      const measured = utils.getWrapperSize();
      return { width: measured.width + 6, height: measured.height + 4 };
    });

    try {
      render(
        <svg>
          <MeasurableNodesLayer<TTestVertex>
            getClassName={getClassName}
            graphState={makeGraphState(ELayoutPhase.CalcSizes, verticesB)}
            layerType={ELayerType.Svg}
            measureNode={measureNode}
            renderNode={v => <text>{v.label}</text>}
            senderKey="nodes-svg-custom"
            setSizeVertices={setSizeVertices}
          />
        </svg>
      );

      expect(seenWrappers[0]?.tagName).toBe('g');
      expect(setSizeVertices).toHaveBeenCalledWith('nodes-svg-custom', [
        { vertex: verticesB[0], width: 70, height: 28 },
      ]);
    } finally {
      if (origGetBBox) {
        (SVGElement.prototype as unknown as { getBBox: () => DOMRect }).getBBox = origGetBBox;
      } else {
        delete (SVGElement.prototype as unknown as { getBBox?: () => DOMRect }).getBBox;
      }
    }
  });

  it('recreates node refs and re-measures when the vertices prop grows', () => {
    const setSizeVertices = vi.fn();

    const { rerender } = render(
      <MeasurableNodesLayer<TTestVertex>
        getClassName={getClassName}
        graphState={makeGraphState(ELayoutPhase.CalcSizes, verticesB)}
        layerType={ELayerType.Html}
        renderNode={v => <span>{v.label}</span>}
        senderKey="nodes-update"
        setSizeVertices={setSizeVertices}
      />
    );

    expect(setSizeVertices).toHaveBeenLastCalledWith('nodes-update', [
      { vertex: verticesB[0], width: 110, height: 42 },
    ]);

    offsetWidthSpy.mockReturnValue(200);
    offsetHeightSpy.mockReturnValue(60);

    rerender(
      <MeasurableNodesLayer<TTestVertex>
        getClassName={getClassName}
        graphState={makeGraphState(ELayoutPhase.CalcSizes, verticesA)}
        layerType={ELayerType.Html}
        renderNode={v => <span>{v.label}</span>}
        senderKey="nodes-update"
        setSizeVertices={setSizeVertices}
      />
    );

    expect(setSizeVertices).toHaveBeenLastCalledWith('nodes-update', [
      { vertex: verticesA[0], width: 200, height: 60 },
      { vertex: verticesA[1], width: 200, height: 60 },
    ]);
  });
});
