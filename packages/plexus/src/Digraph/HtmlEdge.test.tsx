// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { render } from '@testing-library/react';
import { zoomIdentity } from 'd3-zoom';

import HtmlEdge from './HtmlEdge';
import { TLayoutEdge } from '../types';
import { TAnyProps, TRenderEdgeFn, TRendererUtils } from './types';

type TOptionalProps = {
  renderEdge?: TRenderEdgeFn<{}>;
  setOnEdge?: TAnyProps;
};

describe('HtmlEdge', () => {
  // A straight path from (10,20) to (50,60), whose midpoint is (30,40).
  const pathPoints: [number, number][] = [
    [10, 20],
    [20, 30],
    [40, 50],
    [50, 60],
  ];

  // A loop that leaves and enters the right side of a node whose right edge is at x = 0. The middle
  // of the straight line between its ends is (0,0), on the node, and its far point is (40,0).
  const selfLoopPathPoints: [number, number][] = [
    [0, -10],
    [20, -10],
    [40, -5],
    [40, 0],
    [40, 5],
    [20, 10],
    [0, 10],
  ];

  const renderUtils: TRendererUtils = {
    getGlobalId: (id: string) => `global-${id}`,
    getZoomTransform: () => zoomIdentity,
  };

  const getClassName = (name: string) => `plexus-${name}`;

  const makeLayoutEdge = (
    from: string,
    to: string,
    label?: string,
    points: [number, number][] = pathPoints
  ): TLayoutEdge<{}> => ({
    edge: { from, to, label },
    pathPoints: points,
  });

  const renderHtmlEdge = (layoutEdge: TLayoutEdge<{}>, optionalProps: TOptionalProps = {}) =>
    render(
      <HtmlEdge
        getClassName={getClassName}
        layoutEdge={layoutEdge}
        renderUtils={renderUtils}
        {...optionalProps}
      />
    );

  const getElement = (container: HTMLElement) => container.querySelector<HTMLElement>('.plexus-HtmlEdge')!;

  it('draws no element for an edge without a label', () => {
    const { container } = renderHtmlEdge(makeLayoutEdge('a', 'b'));
    expect(container.firstChild).toBeNull();
  });

  it('centers the label on the midpoint of the path for a normal edge', () => {
    const label = '42';
    const { container } = renderHtmlEdge(makeLayoutEdge('a', 'b', label));
    const element = getElement(container);
    expect(element.textContent).toBe(label);
    expect(parseFloat(element.style.left)).toBeCloseTo(30, 5);
    expect(parseFloat(element.style.top)).toBeCloseTo(40, 5);
    expect(element.style.position).toBe('absolute');
    expect(element.style.transform).toBe('translate(-50%, -50%)');
  });

  it('centers the label of a self-referencing edge on the far point of its loop regardless of count length', () => {
    const shortCount = renderHtmlEdge(makeLayoutEdge('a', 'a', '5', selfLoopPathPoints));
    const shortElement = getElement(shortCount.container);
    expect(parseFloat(shortElement.style.left)).toBeCloseTo(40, 0);
    expect(parseFloat(shortElement.style.top)).toBeCloseTo(0, 0);

    const longCount = renderHtmlEdge(makeLayoutEdge('a', 'a', '1234567890', selfLoopPathPoints));
    const longElement = getElement(longCount.container);
    expect(longElement.style.left).toBe(shortElement.style.left);
    expect(longElement.style.top).toBe(shortElement.style.top);
  });

  it('draws the label in a box of system colors when the view sets no class', () => {
    const { container } = renderHtmlEdge(makeLayoutEdge('a', 'b', '42'));
    const element = getElement(container);
    expect(element.style.background.toLowerCase()).toBe('canvas');
    expect(element.style.color.toLowerCase()).toBe('canvastext');
    expect(element.style.border.toLowerCase()).toBe('1px solid graytext');
  });

  it('leaves the colors to the class that the view sets through setOnEdge', () => {
    const { container } = renderHtmlEdge(makeLayoutEdge('a', 'b', '42'), {
      setOnEdge: { className: 'view-label' },
    });
    const element = getElement(container);
    expect(element.className).toBe('plexus-HtmlEdge view-label');
    expect(element.style.background).toBe('');
    expect(element.style.color).toBe('');
    expect(element.style.border).toBe('');
    expect(element.style.position).toBe('absolute');
  });

  it('draws the result of renderEdge in place of the label', () => {
    const layoutEdge = makeLayoutEdge('a', 'b', '42');
    const renderEdge = vi.fn(() => <em>custom</em>);
    const { container } = renderHtmlEdge(layoutEdge, { renderEdge });
    const element = getElement(container);
    expect(renderEdge).toHaveBeenCalledWith(layoutEdge, renderUtils);
    expect(element.querySelector('em')!.textContent).toBe('custom');
    expect(element.textContent).toBe('custom');
    expect(element.style.background).toBe('');
    expect(parseFloat(element.style.left)).toBeCloseTo(30, 5);
  });

  it('draws no element when renderEdge returns nothing', () => {
    const { container } = renderHtmlEdge(makeLayoutEdge('a', 'b', '42'), { renderEdge: () => null });
    expect(container.firstChild).toBeNull();
  });
});
