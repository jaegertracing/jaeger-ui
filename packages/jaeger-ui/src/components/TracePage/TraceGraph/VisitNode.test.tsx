// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { TLayoutVertex } from '@jaegertracing/plexus/lib/types';

import VisitNode, { getVisitNodeRenderer, VisitNodeLegend, renderVisitNodeBorder } from './VisitNode';
import type { TVisitNodeData, TVisitNodeVertex } from './visitNodeGraph';
import { EColorBy } from './options';
import type { Microseconds } from '../../../types/units';

const data: TVisitNodeData = {
  service: 'cart',
  count: 1,
  isSynthetic: false,
  duration: 12000 as Microseconds,
  selfTime: 3000 as Microseconds,
  percentOfTrace: 10,
  percentSelfTime: 25,
  spans: [],
};

// The text of each line of the node, from the top.
function linesOf(container: HTMLElement): (string | null)[] {
  return Array.from(container.querySelector('.VisitNode--body')!.children).map(line => line.textContent);
}

describe('<VisitNode>', () => {
  it('shows the service and the time of the node on two lines', () => {
    const { container } = render(<VisitNode {...data} colorBy={EColorBy.Service} />);

    expect(linesOf(container)).toEqual(['cart', '12ms']);
  });

  it('shows the number of visits before the time when the node stands for several', () => {
    const { container } = render(<VisitNode {...data} count={3} colorBy={EColorBy.Service} />);

    expect(linesOf(container)).toEqual(['cart', '×312ms']);
    expect(container.querySelector('.VisitNode--count')).toHaveTextContent('×3');
  });

  it('shows the instance after the service', () => {
    const { container } = render(<VisitNode {...data} instance="i-1" colorBy={EColorBy.Service} />);

    expect(container.querySelector('.VisitNode--service strong')).toHaveTextContent('cart');
    expect(container.querySelector('.VisitNode--instance')).toHaveTextContent('i-1');
  });

  it('shows the endpoint on a line between the service and the time', () => {
    const { container } = render(<VisitNode {...data} endpoint="GET /cart" colorBy={EColorBy.Service} />);

    expect(linesOf(container)).toEqual(['cart', 'GET /cart', '12ms']);
  });

  it.each([
    [EColorBy.Service, /var\(--span-color-\d+\) 80%/],
    [EColorBy.Time, /var\(--feedback-error\) 50%/],
    [EColorBy.SelfTime, /var\(--feedback-error\) 25%/],
  ])('fills the node by %s', (colorBy, fill) => {
    const { container } = render(<VisitNode {...data} colorBy={colorBy} />);

    expect(container.querySelector('.VisitNode--body')!.getAttribute('style')).toMatch(fill);
  });
});

describe('getVisitNodeRenderer', () => {
  it('renders the node of a vertex with the coloring', () => {
    const renderNode = getVisitNodeRenderer(EColorBy.Time);

    const { container } = render(<>{renderNode({ key: '0', data })}</>);

    expect(linesOf(container)).toEqual(['cart', '12ms']);
    expect(container.querySelector('.VisitNode--body')!.getAttribute('style')).toContain('--feedback-error');
  });
});

describe('renderVisitNodeBorder', () => {
  function borderOf(isSynthetic: boolean): Element {
    const layoutVertex = {
      vertex: { key: '0', data: { ...data, isSynthetic } },
      width: 150,
      height: 40,
      left: 0,
      top: 0,
    } as TLayoutVertex<TVisitNodeVertex>;
    const { container } = render(<svg>{renderVisitNodeBorder(layoutVertex)}</svg>);
    return container.querySelector('rect')!;
  }

  it('draws an outline of the size of the node', () => {
    const border = borderOf(false);

    expect(border).toHaveAttribute('width', '150');
    expect(border).toHaveAttribute('height', '40');
    expect(border).toHaveClass('VisitNode--border');
    expect(border).not.toHaveClass('is-synthetic');
  });

  it('marks the outline of a node whose visits are all synthetic, which the stylesheet draws dashed', () => {
    expect(borderOf(true)).toHaveClass('VisitNode--border', 'is-synthetic');
  });
});

describe('<VisitNodeLegend>', () => {
  it('names the lines of a node of the Service level and explains the dashed outline', () => {
    const { container } = render(<VisitNodeLegend hasEndpoint={false} />);

    expect(linesOf(container)).toEqual(['ServiceInstance', '×VisitsTime']);
    expect(screen.getByText('A callee that reported no spans').parentElement).toHaveClass('is-synthetic');
  });

  it('names the endpoint line of a node of the Endpoint level', () => {
    const { container } = render(<VisitNodeLegend hasEndpoint />);

    expect(linesOf(container)).toEqual(['ServiceInstance', 'Endpoint', '×VisitsTime']);
  });
});
