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

type TSvgEdgesProps = React.ComponentProps<typeof SvgEdges>;

const defaultGetClassName = (name: string) => `plexus-${name}`;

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

const createProps = (overrides: Partial<TSvgEdgesProps> = {}): TSvgEdgesProps => ({
  getClassName: defaultGetClassName,
  layoutEdges: [createLayoutEdge('a', 'b')],
  renderUtils: createRenderUtils(),
  ...overrides,
});

const renderInSvg = (props: TSvgEdgesProps) => {
  const result = render(
    <svg>
      <SvgEdges {...props} />
    </svg>
  );
  return {
    ...result,
    rerenderInSvg: (nextProps: TSvgEdgesProps) =>
      result.rerender(
        <svg>
          <SvgEdges {...nextProps} />
        </svg>
      ),
  };
};

describe('SvgEdges', () => {
  beforeEach(() => {
    mocks.svgEdge.mockClear();
  });

  it('renders nothing when layoutEdges is empty', () => {
    const { container } = renderInSvg(createProps({ layoutEdges: [] }));
    const svg = container.querySelector('svg');
    expect(svg?.children).toHaveLength(0);
    expect(mocks.svgEdge).not.toHaveBeenCalled();
  });

  it('renders an SvgEdge for each layout edge and forwards all props', () => {
    const layoutEdges = [createLayoutEdge('a', 'b', 'edge-1'), createLayoutEdge('b', 'c', 'edge-2')];
    const setOnEdge = vi.fn((): TAnyProps | null => ({ stroke: 'red' }));
    const props = createProps({
      layoutEdges,
      markerEndId: 'end-marker',
      markerStartId: 'start-marker',
      setOnEdge,
    });

    const { getAllByTestId } = renderInSvg(props);

    expect(getAllByTestId('mock-svg-edge')).toHaveLength(2);
    expect(mocks.svgEdge).toHaveBeenCalledTimes(2);
    expect(mocks.svgEdge.mock.calls[0][0]).toEqual({
      getClassName: props.getClassName,
      layoutEdge: layoutEdges[0],
      markerEndId: 'end-marker',
      markerStartId: 'start-marker',
      renderUtils: props.renderUtils,
      setOnEdge,
    });
    expect(mocks.svgEdge.mock.calls[1][0]).toEqual({
      getClassName: props.getClassName,
      layoutEdge: layoutEdges[1],
      markerEndId: 'end-marker',
      markerStartId: 'start-marker',
      renderUtils: props.renderUtils,
      setOnEdge,
    });
  });

  it('uses an unambiguous separator in edge keys so colliding endpoint pairs preserve identity on reorder', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const firstEdge = createLayoutEdge('1', '12');
      const secondEdge = createLayoutEdge('11', '2');
      const props = createProps({ layoutEdges: [firstEdge, secondEdge] });

      const { getAllByTestId, rerenderInSvg } = renderInSvg(props);
      const initialElements = getAllByTestId('mock-svg-edge');
      expect(initialElements).toHaveLength(2);

      rerenderInSvg({ ...props, layoutEdges: [secondEdge, firstEdge] });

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
      const props = createProps({
        markerEndId: 'end-1',
        markerStartId: 'start-1',
        setOnEdge: vi.fn((): TAnyProps | null => null),
      });
      const { rerenderInSvg } = renderInSvg(props);
      expect(mocks.svgEdge).toHaveBeenCalledTimes(1);

      mocks.svgEdge.mockClear();
      rerenderInSvg(props);
      expect(mocks.svgEdge).not.toHaveBeenCalled();
    });

    it('skips re-render when setOnEdge is a new array with identical callbacks', () => {
      const setter = (): TAnyProps | null => ({ stroke: 'blue' });
      const props = createProps({ setOnEdge: [setter] });
      const { rerenderInSvg } = renderInSvg(props);
      expect(mocks.svgEdge).toHaveBeenCalledTimes(1);

      mocks.svgEdge.mockClear();
      rerenderInSvg({ ...props, setOnEdge: [setter] });
      expect(mocks.svgEdge).not.toHaveBeenCalled();
    });

    it('re-renders when any compared prop changes', () => {
      const initialSetter = (): TAnyProps | null => null;
      const nextSetter = (): TAnyProps | null => ({ stroke: 'green' });
      const transitions: Array<Partial<TSvgEdgesProps>> = [
        { getClassName: (name: string) => `next-${name}` },
        { layoutEdges: [createLayoutEdge('b', 'c')] },
        { markerEndId: 'end-2' },
        { markerStartId: 'start-2' },
        { renderUtils: createRenderUtils() },
        { setOnEdge: nextSetter },
        { setOnEdge: [initialSetter] },
        { setOnEdge: [nextSetter] },
        { setOnEdge: [nextSetter, initialSetter] },
        { setOnEdge: undefined },
      ];

      let currentProps = createProps({
        markerEndId: 'end-1',
        markerStartId: 'start-1',
        setOnEdge: initialSetter,
      });
      const { rerenderInSvg } = renderInSvg(currentProps);

      for (const patch of transitions) {
        mocks.svgEdge.mockClear();
        currentProps = { ...currentProps, ...patch };
        rerenderInSvg(currentProps);
        expect(mocks.svgEdge).toHaveBeenCalledTimes(1);
      }
    });
  });
});
