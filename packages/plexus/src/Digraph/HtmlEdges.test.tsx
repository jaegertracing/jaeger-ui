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

type THtmlEdgesProps = React.ComponentProps<typeof HtmlEdges>;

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

const createProps = (overrides: Partial<THtmlEdgesProps> = {}): THtmlEdgesProps => ({
  getClassName: defaultGetClassName,
  layoutEdges: [createLayoutEdge('a', 'b')],
  renderUtils: createRenderUtils(),
  ...overrides,
});

describe('HtmlEdges', () => {
  beforeEach(() => {
    mocks.htmlEdge.mockClear();
  });

  it('renders nothing when layoutEdges is empty', () => {
    const { container } = render(<HtmlEdges {...createProps({ layoutEdges: [] })} />);
    expect(container.firstChild).toBeNull();
    expect(mocks.htmlEdge).not.toHaveBeenCalled();
  });

  it('renders an HtmlEdge for each layout edge and forwards props', () => {
    const layoutEdges = [createLayoutEdge('a', 'b', 'edge-1'), createLayoutEdge('b', 'c', 'edge-2')];
    const setOnEdge = vi.fn((): TAnyProps | null => ({ 'data-edge': 'true' }));
    const props = createProps({ layoutEdges, setOnEdge });

    const { getAllByTestId } = render(<HtmlEdges {...props} />);

    expect(getAllByTestId('mock-html-edge')).toHaveLength(2);
    expect(mocks.htmlEdge).toHaveBeenCalledTimes(2);
    expect(mocks.htmlEdge.mock.calls[0][0]).toEqual({
      getClassName: props.getClassName,
      layoutEdge: layoutEdges[0],
      renderUtils: props.renderUtils,
      setOnEdge,
    });
    expect(mocks.htmlEdge.mock.calls[1][0]).toEqual({
      getClassName: props.getClassName,
      layoutEdge: layoutEdges[1],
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

      const { getAllByTestId, rerender } = render(<HtmlEdges {...props} />);
      const initialElements = getAllByTestId('mock-html-edge');
      expect(initialElements).toHaveLength(2);

      rerender(<HtmlEdges {...props} layoutEdges={[secondEdge, firstEdge]} />);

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
      const props = createProps({ setOnEdge: vi.fn((): TAnyProps | null => null) });
      const { rerender } = render(<HtmlEdges {...props} />);
      expect(mocks.htmlEdge).toHaveBeenCalledTimes(1);

      mocks.htmlEdge.mockClear();
      rerender(<HtmlEdges {...props} />);
      expect(mocks.htmlEdge).not.toHaveBeenCalled();
    });

    it('skips re-render when setOnEdge is a new array with identical callbacks', () => {
      const setter = (): TAnyProps | null => ({ 'data-active': 'true' });
      const props = createProps({ setOnEdge: [setter] });
      const { rerender } = render(<HtmlEdges {...props} />);
      expect(mocks.htmlEdge).toHaveBeenCalledTimes(1);

      mocks.htmlEdge.mockClear();
      rerender(<HtmlEdges {...props} setOnEdge={[setter]} />);
      expect(mocks.htmlEdge).not.toHaveBeenCalled();
    });

    it('re-renders when getClassName, layoutEdges, renderUtils, or setOnEdge changes', () => {
      const initialSetter = (): TAnyProps | null => null;
      const nextSetter = (): TAnyProps | null => ({ 'data-updated': 'true' });
      const transitions: Array<Partial<THtmlEdgesProps>> = [
        { getClassName: (name: string) => `next-${name}` },
        { layoutEdges: [createLayoutEdge('b', 'c')] },
        { renderUtils: createRenderUtils() },
        { setOnEdge: nextSetter },
        { setOnEdge: [initialSetter] },
        { setOnEdge: [nextSetter] },
        { setOnEdge: [nextSetter, initialSetter] },
        { setOnEdge: undefined },
      ];

      let currentProps = createProps({ setOnEdge: initialSetter });
      const { rerender } = render(<HtmlEdges {...currentProps} />);

      for (const patch of transitions) {
        mocks.htmlEdge.mockClear();
        currentProps = { ...currentProps, ...patch };
        rerender(<HtmlEdges {...currentProps} />);
        expect(mocks.htmlEdge).toHaveBeenCalledTimes(1);
      }
    });
  });
});
