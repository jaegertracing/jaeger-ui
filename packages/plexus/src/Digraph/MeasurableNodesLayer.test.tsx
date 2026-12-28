// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render } from '@testing-library/react';
import { zoomIdentity } from 'd3-zoom';

import MeasurableNodesLayer from './MeasurableNodesLayer';
import { ELayerType, ELayoutPhase, TExposedGraphState } from './types';
import { TVertex } from '../types';

type TTestVertex = { key: string; label: string };

const verticesA: TVertex<TTestVertex>[] = [
  { key: 'v1', label: 'First' },
  { key: 'v2', label: 'Second' },
];

const verticesB: TVertex<TTestVertex>[] = [{ key: 'v3', label: 'Third' }];

const getClassName = (name: string) => `Plexus--${name}`;

function makeGraphState(
  layoutPhase: ELayoutPhase,
  vertices: TVertex<TTestVertex>[] = verticesA
): TExposedGraphState<TTestVertex> {
  return {
    edges: [],
    layoutEdges: null,
    layoutGraph: null,
    layoutPhase,
    layoutVertices: null,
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
        setOnNode={v => ({ 'data-vertex': v.key })}
        setSizeVertices={setSizeVertices}
      />
    );

    const layer = container.querySelector('.Plexus--MeasurableNodesLayer');
    expect(layer).not.toBeNull();
    expect(layer?.tagName).toBe('DIV');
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

  it('does not call setSizeVertices outside CalcSizes', () => {
    const setSizeVertices = vi.fn();

    render(
      <MeasurableNodesLayer<TTestVertex>
        getClassName={getClassName}
        graphState={makeGraphState(ELayoutPhase.Done)}
        layerType={ELayerType.Html}
        renderNode={v => <span>{v.label}</span>}
        senderKey="nodes-done"
        setSizeVertices={setSizeVertices}
      />
    );

    expect(setSizeVertices).not.toHaveBeenCalled();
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
