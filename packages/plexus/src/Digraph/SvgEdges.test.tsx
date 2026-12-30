// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render } from '@testing-library/react';
import { vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  svgEdge: vi.fn((_props: Record<string, unknown>) => undefined),
}));

vi.mock('./SvgEdge', async () => {
  const ReactModule = await import('react');
  return {
    default: function MockSvgEdge(props: { layoutEdge: TLayoutEdge } & Record<string, unknown>) {
      mocks.svgEdge(props);
      const edgeId = `${props.layoutEdge.edge.from}->${props.layoutEdge.edge.to}`;
      const [mountedEdge] = ReactModule.useState(() => edgeId);
      return ReactModule.createElement('g', {
        'data-testid': 'mock-svg-edge',
        'data-mounted': mountedEdge,
        'data-current': edgeId,
      });
    },
  };
});

import SvgEdges from './SvgEdges';
import { TAnyProps, TRendererUtils } from './types';
import { TLayoutEdge } from '../types';
import { zoomIdentity } from '../zoom/ZoomManager';

const createLayoutEdge = (from: string, to: string, label?: string): TLayoutEdge => ({
  edge: { from, to, label },
  pathPoints: [
    [0, 0],
    [10, 20],
  ],
});

const createRenderUtils = (): TRendererUtils => ({
  getGlobalId: id => `global-${id}`,
  getZoomTransform: () => zoomIdentity,
});

describe('SvgEdges', () => {
  const defaultGetClassName = (name: string) => `plexus-${name}`;

  beforeEach(() => {
    mocks.svgEdge.mockClear();
  });

  it('renders nothing when layoutEdges is empty', () => {
    const renderUtils = createRenderUtils();
    const { container } = render(
      <svg>
        <SvgEdges getClassName={defaultGetClassName} layoutEdges={[]} renderUtils={renderUtils} />
      </svg>
    );
    const svg = container.querySelector('svg');
    expect(svg?.children).toHaveLength(0);
    expect(mocks.svgEdge).not.toHaveBeenCalled();
  });

  it('renders an SvgEdge for each layout edge and forwards all props', () => {
    const renderUtils = createRenderUtils();
    const layoutEdges = [createLayoutEdge('a', 'b', 'edge-1'), createLayoutEdge('b', 'c', 'edge-2')];
    const setOnEdge = vi.fn((): TAnyProps | null => ({ stroke: 'red' }));

    const { getAllByTestId } = render(
      <svg>
        <SvgEdges
          getClassName={defaultGetClassName}
          layoutEdges={layoutEdges}
          markerEndId="end-marker"
          markerStartId="start-marker"
          renderUtils={renderUtils}
          setOnEdge={setOnEdge}
        />
      </svg>
    );

    expect(getAllByTestId('mock-svg-edge')).toHaveLength(2);
    expect(mocks.svgEdge).toHaveBeenCalledTimes(2);
    expect(mocks.svgEdge.mock.calls[0][0]).toEqual({
      getClassName: defaultGetClassName,
      layoutEdge: layoutEdges[0],
      markerEndId: 'end-marker',
      markerStartId: 'start-marker',
      renderUtils,
      setOnEdge,
    });
    expect(mocks.svgEdge.mock.calls[1][0]).toEqual({
      getClassName: defaultGetClassName,
      layoutEdge: layoutEdges[1],
      markerEndId: 'end-marker',
      markerStartId: 'start-marker',
      renderUtils,
      setOnEdge,
    });
  });

  it('uses an unambiguous separator in edge keys so colliding endpoint pairs preserve identity on reorder', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const renderUtils = createRenderUtils();
      const firstEdge = createLayoutEdge('1', '12');
      const secondEdge = createLayoutEdge('11', '2');

      const { getAllByTestId, rerender } = render(
        <svg>
          <SvgEdges
            getClassName={defaultGetClassName}
            layoutEdges={[firstEdge, secondEdge]}
            renderUtils={renderUtils}
          />
        </svg>
      );

      const initialElements = getAllByTestId('mock-svg-edge');
      expect(initialElements).toHaveLength(2);

      rerender(
        <svg>
          <SvgEdges
            getClassName={defaultGetClassName}
            layoutEdges={[secondEdge, firstEdge]}
            renderUtils={renderUtils}
          />
        </svg>
      );

      const elements = getAllByTestId('mock-svg-edge');
      expect(elements).toHaveLength(2);
      expect(elements[0]).toBe(initialElements[1]);
      expect(elements[1]).toBe(initialElements[0]);
      expect(elements[0].getAttribute('data-mounted')).toBe('11->2');
      expect(elements[0].getAttribute('data-current')).toBe('11->2');
      expect(elements[1].getAttribute('data-mounted')).toBe('1->12');
      expect(elements[1].getAttribute('data-current')).toBe('1->12');
      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });

  describe('memoization', () => {
    it('skips re-render when props are unchanged', () => {
      const renderUtils = createRenderUtils();
      const layoutEdges = [createLayoutEdge('a', 'b')];
      const setOnEdge = vi.fn((): TAnyProps | null => null);

      const { rerender } = render(
        <svg>
          <SvgEdges
            getClassName={defaultGetClassName}
            layoutEdges={layoutEdges}
            markerEndId="end-1"
            markerStartId="start-1"
            renderUtils={renderUtils}
            setOnEdge={setOnEdge}
          />
        </svg>
      );
      expect(mocks.svgEdge).toHaveBeenCalledTimes(1);

      mocks.svgEdge.mockClear();
      rerender(
        <svg>
          <SvgEdges
            getClassName={defaultGetClassName}
            layoutEdges={layoutEdges}
            markerEndId="end-1"
            markerStartId="start-1"
            renderUtils={renderUtils}
            setOnEdge={setOnEdge}
          />
        </svg>
      );
      expect(mocks.svgEdge).not.toHaveBeenCalled();
    });

    it('skips re-render when setOnEdge is a new array with identical callbacks', () => {
      const renderUtils = createRenderUtils();
      const layoutEdges = [createLayoutEdge('a', 'b')];
      const setter = (): TAnyProps | null => ({ stroke: 'blue' });

      const { rerender } = render(
        <svg>
          <SvgEdges
            getClassName={defaultGetClassName}
            layoutEdges={layoutEdges}
            renderUtils={renderUtils}
            setOnEdge={[setter]}
          />
        </svg>
      );
      expect(mocks.svgEdge).toHaveBeenCalledTimes(1);

      mocks.svgEdge.mockClear();
      rerender(
        <svg>
          <SvgEdges
            getClassName={defaultGetClassName}
            layoutEdges={layoutEdges}
            renderUtils={renderUtils}
            setOnEdge={[setter]}
          />
        </svg>
      );
      expect(mocks.svgEdge).not.toHaveBeenCalled();
    });

    it('re-renders when any compared prop changes', () => {
      const renderUtils = createRenderUtils();
      const layoutEdges = [createLayoutEdge('a', 'b')];
      const initialSetter = (): TAnyProps | null => null;

      const { rerender } = render(
        <svg>
          <SvgEdges
            getClassName={defaultGetClassName}
            layoutEdges={layoutEdges}
            markerEndId="end-1"
            markerStartId="start-1"
            renderUtils={renderUtils}
            setOnEdge={initialSetter}
          />
        </svg>
      );

      mocks.svgEdge.mockClear();
      const nextGetClassName = (name: string) => `next-${name}`;
      rerender(
        <svg>
          <SvgEdges
            getClassName={nextGetClassName}
            layoutEdges={layoutEdges}
            markerEndId="end-1"
            markerStartId="start-1"
            renderUtils={renderUtils}
            setOnEdge={initialSetter}
          />
        </svg>
      );
      expect(mocks.svgEdge).toHaveBeenCalledTimes(1);

      mocks.svgEdge.mockClear();
      const nextLayoutEdges = [createLayoutEdge('b', 'c')];
      rerender(
        <svg>
          <SvgEdges
            getClassName={nextGetClassName}
            layoutEdges={nextLayoutEdges}
            markerEndId="end-1"
            markerStartId="start-1"
            renderUtils={renderUtils}
            setOnEdge={initialSetter}
          />
        </svg>
      );
      expect(mocks.svgEdge).toHaveBeenCalledTimes(1);

      mocks.svgEdge.mockClear();
      rerender(
        <svg>
          <SvgEdges
            getClassName={nextGetClassName}
            layoutEdges={nextLayoutEdges}
            markerEndId="end-2"
            markerStartId="start-1"
            renderUtils={renderUtils}
            setOnEdge={initialSetter}
          />
        </svg>
      );
      expect(mocks.svgEdge).toHaveBeenCalledTimes(1);

      mocks.svgEdge.mockClear();
      rerender(
        <svg>
          <SvgEdges
            getClassName={nextGetClassName}
            layoutEdges={nextLayoutEdges}
            markerEndId="end-2"
            markerStartId="start-2"
            renderUtils={renderUtils}
            setOnEdge={initialSetter}
          />
        </svg>
      );
      expect(mocks.svgEdge).toHaveBeenCalledTimes(1);

      mocks.svgEdge.mockClear();
      const nextRenderUtils = createRenderUtils();
      rerender(
        <svg>
          <SvgEdges
            getClassName={nextGetClassName}
            layoutEdges={nextLayoutEdges}
            markerEndId="end-2"
            markerStartId="start-2"
            renderUtils={nextRenderUtils}
            setOnEdge={initialSetter}
          />
        </svg>
      );
      expect(mocks.svgEdge).toHaveBeenCalledTimes(1);

      mocks.svgEdge.mockClear();
      const nextSetter = (): TAnyProps | null => ({ stroke: 'green' });
      rerender(
        <svg>
          <SvgEdges
            getClassName={nextGetClassName}
            layoutEdges={nextLayoutEdges}
            markerEndId="end-2"
            markerStartId="start-2"
            renderUtils={nextRenderUtils}
            setOnEdge={nextSetter}
          />
        </svg>
      );
      expect(mocks.svgEdge).toHaveBeenCalledTimes(1);

      mocks.svgEdge.mockClear();
      rerender(
        <svg>
          <SvgEdges
            getClassName={nextGetClassName}
            layoutEdges={nextLayoutEdges}
            markerEndId="end-2"
            markerStartId="start-2"
            renderUtils={nextRenderUtils}
            setOnEdge={[initialSetter]}
          />
        </svg>
      );
      expect(mocks.svgEdge).toHaveBeenCalledTimes(1);

      mocks.svgEdge.mockClear();
      rerender(
        <svg>
          <SvgEdges
            getClassName={nextGetClassName}
            layoutEdges={nextLayoutEdges}
            markerEndId="end-2"
            markerStartId="start-2"
            renderUtils={nextRenderUtils}
            setOnEdge={[nextSetter]}
          />
        </svg>
      );
      expect(mocks.svgEdge).toHaveBeenCalledTimes(1);

      mocks.svgEdge.mockClear();
      rerender(
        <svg>
          <SvgEdges
            getClassName={nextGetClassName}
            layoutEdges={nextLayoutEdges}
            markerEndId="end-2"
            markerStartId="start-2"
            renderUtils={nextRenderUtils}
            setOnEdge={[nextSetter, initialSetter]}
          />
        </svg>
      );
      expect(mocks.svgEdge).toHaveBeenCalledTimes(1);
    });
  });
});
