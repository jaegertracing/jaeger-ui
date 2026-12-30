// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render } from '@testing-library/react';
import { vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  htmlEdge: vi.fn((_props: Record<string, unknown>) => undefined),
}));

vi.mock('./HtmlEdge', async () => {
  const ReactModule = await import('react');
  return {
    default: function MockHtmlEdge(props: { layoutEdge: TLayoutEdge } & Record<string, unknown>) {
      mocks.htmlEdge(props);
      const edgeId = `${props.layoutEdge.edge.from}->${props.layoutEdge.edge.to}`;
      const [mountedEdge] = ReactModule.useState(() => edgeId);
      return ReactModule.createElement('div', {
        'data-testid': 'mock-html-edge',
        'data-mounted': mountedEdge,
        'data-current': edgeId,
      });
    },
  };
});

import HtmlEdges from './HtmlEdges';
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

describe('HtmlEdges', () => {
  const defaultGetClassName = (name: string) => `plexus-${name}`;

  beforeEach(() => {
    mocks.htmlEdge.mockClear();
  });

  it('renders nothing when layoutEdges is empty', () => {
    const renderUtils = createRenderUtils();
    const { container } = render(
      <HtmlEdges getClassName={defaultGetClassName} layoutEdges={[]} renderUtils={renderUtils} />
    );
    expect(container.firstChild).toBeNull();
    expect(mocks.htmlEdge).not.toHaveBeenCalled();
  });

  it('renders an HtmlEdge for each layout edge and forwards props', () => {
    const renderUtils = createRenderUtils();
    const layoutEdges = [createLayoutEdge('a', 'b', 'edge-1'), createLayoutEdge('b', 'c', 'edge-2')];
    const setOnEdge = vi.fn((): TAnyProps | null => ({ 'data-edge': 'true' }));

    const { getAllByTestId } = render(
      <HtmlEdges
        getClassName={defaultGetClassName}
        layoutEdges={layoutEdges}
        renderUtils={renderUtils}
        setOnEdge={setOnEdge}
      />
    );

    expect(getAllByTestId('mock-html-edge')).toHaveLength(2);
    expect(mocks.htmlEdge).toHaveBeenCalledTimes(2);
    expect(mocks.htmlEdge.mock.calls[0][0]).toEqual({
      getClassName: defaultGetClassName,
      layoutEdge: layoutEdges[0],
      renderUtils,
      setOnEdge,
    });
    expect(mocks.htmlEdge.mock.calls[1][0]).toEqual({
      getClassName: defaultGetClassName,
      layoutEdge: layoutEdges[1],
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
        <HtmlEdges
          getClassName={defaultGetClassName}
          layoutEdges={[firstEdge, secondEdge]}
          renderUtils={renderUtils}
        />
      );

      const initialElements = getAllByTestId('mock-html-edge');
      expect(initialElements).toHaveLength(2);

      rerender(
        <HtmlEdges
          getClassName={defaultGetClassName}
          layoutEdges={[secondEdge, firstEdge]}
          renderUtils={renderUtils}
        />
      );

      const elements = getAllByTestId('mock-html-edge');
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
        <HtmlEdges
          getClassName={defaultGetClassName}
          layoutEdges={layoutEdges}
          renderUtils={renderUtils}
          setOnEdge={setOnEdge}
        />
      );
      expect(mocks.htmlEdge).toHaveBeenCalledTimes(1);

      mocks.htmlEdge.mockClear();
      rerender(
        <HtmlEdges
          getClassName={defaultGetClassName}
          layoutEdges={layoutEdges}
          renderUtils={renderUtils}
          setOnEdge={setOnEdge}
        />
      );
      expect(mocks.htmlEdge).not.toHaveBeenCalled();
    });

    it('skips re-render when setOnEdge is a new array with identical callbacks', () => {
      const renderUtils = createRenderUtils();
      const layoutEdges = [createLayoutEdge('a', 'b')];
      const setter = (): TAnyProps | null => ({ 'data-active': 'true' });

      const { rerender } = render(
        <HtmlEdges
          getClassName={defaultGetClassName}
          layoutEdges={layoutEdges}
          renderUtils={renderUtils}
          setOnEdge={[setter]}
        />
      );
      expect(mocks.htmlEdge).toHaveBeenCalledTimes(1);

      mocks.htmlEdge.mockClear();
      rerender(
        <HtmlEdges
          getClassName={defaultGetClassName}
          layoutEdges={layoutEdges}
          renderUtils={renderUtils}
          setOnEdge={[setter]}
        />
      );
      expect(mocks.htmlEdge).not.toHaveBeenCalled();
    });

    it('re-renders when getClassName, layoutEdges, renderUtils, or setOnEdge changes', () => {
      const renderUtils = createRenderUtils();
      const layoutEdges = [createLayoutEdge('a', 'b')];
      const initialSetter = (): TAnyProps | null => null;

      const { rerender } = render(
        <HtmlEdges
          getClassName={defaultGetClassName}
          layoutEdges={layoutEdges}
          renderUtils={renderUtils}
          setOnEdge={initialSetter}
        />
      );

      mocks.htmlEdge.mockClear();
      const nextGetClassName = (name: string) => `next-${name}`;
      rerender(
        <HtmlEdges
          getClassName={nextGetClassName}
          layoutEdges={layoutEdges}
          renderUtils={renderUtils}
          setOnEdge={initialSetter}
        />
      );
      expect(mocks.htmlEdge).toHaveBeenCalledTimes(1);

      mocks.htmlEdge.mockClear();
      const nextLayoutEdges = [createLayoutEdge('b', 'c')];
      rerender(
        <HtmlEdges
          getClassName={nextGetClassName}
          layoutEdges={nextLayoutEdges}
          renderUtils={renderUtils}
          setOnEdge={initialSetter}
        />
      );
      expect(mocks.htmlEdge).toHaveBeenCalledTimes(1);

      mocks.htmlEdge.mockClear();
      const nextRenderUtils = createRenderUtils();
      rerender(
        <HtmlEdges
          getClassName={nextGetClassName}
          layoutEdges={nextLayoutEdges}
          renderUtils={nextRenderUtils}
          setOnEdge={initialSetter}
        />
      );
      expect(mocks.htmlEdge).toHaveBeenCalledTimes(1);

      mocks.htmlEdge.mockClear();
      const nextSetter = (): TAnyProps | null => ({ 'data-updated': 'true' });
      rerender(
        <HtmlEdges
          getClassName={nextGetClassName}
          layoutEdges={nextLayoutEdges}
          renderUtils={nextRenderUtils}
          setOnEdge={nextSetter}
        />
      );
      expect(mocks.htmlEdge).toHaveBeenCalledTimes(1);

      mocks.htmlEdge.mockClear();
      rerender(
        <HtmlEdges
          getClassName={nextGetClassName}
          layoutEdges={nextLayoutEdges}
          renderUtils={nextRenderUtils}
          setOnEdge={[initialSetter]}
        />
      );
      expect(mocks.htmlEdge).toHaveBeenCalledTimes(1);

      mocks.htmlEdge.mockClear();
      rerender(
        <HtmlEdges
          getClassName={nextGetClassName}
          layoutEdges={nextLayoutEdges}
          renderUtils={nextRenderUtils}
          setOnEdge={[nextSetter]}
        />
      );
      expect(mocks.htmlEdge).toHaveBeenCalledTimes(1);

      mocks.htmlEdge.mockClear();
      rerender(
        <HtmlEdges
          getClassName={nextGetClassName}
          layoutEdges={nextLayoutEdges}
          renderUtils={nextRenderUtils}
          setOnEdge={[nextSetter, initialSetter]}
        />
      );
      expect(mocks.htmlEdge).toHaveBeenCalledTimes(1);
    });
  });
});
