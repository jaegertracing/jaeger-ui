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
  errors: 0,
  isSynthetic: false,
  duration: 12000 as Microseconds,
  selfTime: 3000 as Microseconds,
  percentOfTrace: 10,
  percentSelfTime: 25,
  spans: [],
  visitIndexes: [],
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

  it('has no pill when no visit failed', () => {
    const { container } = render(<VisitNode {...data} count={5} colorBy={EColorBy.Service} />);

    expect(container.querySelector('.VisitNode--errors')).not.toBeInTheDocument();
  });

  it.each([EColorBy.Service, EColorBy.Time, EColorBy.SelfTime])(
    'shows the number of failed visits in a pill after the service, colored by %s',
    colorBy => {
      const { container } = render(<VisitNode {...data} count={5} errors={2} colorBy={colorBy} />);

      const pill = container.querySelector('.VisitNode--service > .VisitNode--errors');
      expect(pill).toHaveTextContent(/^2$/);
      expect(pill).toHaveAttribute('title', '2 of 5 visits failed');
      expect(linesOf(container)).toEqual(['cart2', '×512ms']);
    }
  );

  it.each([
    [1, 1, '1 of 1 visit failed'],
    [2, 1, '1 of 2 visits failed'],
    [5, 2, '2 of 5 visits failed'],
  ])('says in the hover text of the pill that of %i visits %i failed', (count, errors, title) => {
    const { container } = render(
      <VisitNode {...data} count={count} errors={errors} colorBy={EColorBy.Service} />
    );

    expect(container.querySelector('.VisitNode--errors')).toHaveAttribute('title', title);
  });

  it.each([
    ['a node without a failed visit', false, 0, 'VisitNode'],
    ['a synthetic node without a failed visit', true, 0, 'VisitNode is-synthetic'],
    ['a node with a failed visit', false, 1, 'VisitNode is-error'],
    ['a synthetic node with a failed visit', true, 1, 'VisitNode is-synthetic is-error'],
  ])(
    'gives the node the classes is-synthetic and is-error for %s',
    (_description, isSynthetic, errors, nodeClass) => {
      const { container } = render(
        <VisitNode {...data} isSynthetic={isSynthetic} errors={errors} colorBy={EColorBy.Service} />
      );

      expect(container.firstElementChild!.getAttribute('class')).toBe(nodeClass);
    }
  );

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
  // The outlines that the layer of the borders draws for a node.
  function outlinesOf(isSynthetic: boolean, errors = 0): Element[] {
    const layoutVertex = {
      vertex: { key: '0', data: { ...data, isSynthetic, errors } },
      width: 150,
      height: 40,
      left: 0,
      top: 0,
    } as TLayoutVertex<TVisitNodeVertex>;
    const { container } = render(<svg>{renderVisitNodeBorder(layoutVertex)}</svg>);
    return Array.from(container.querySelectorAll('rect'));
  }

  function borderOf(isSynthetic: boolean): Element {
    return outlinesOf(isSynthetic)[0];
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

  it('draws one outline for a node without a failed visit', () => {
    expect(outlinesOf(false).map(outline => outline.getAttribute('class'))).toEqual(['VisitNode--border']);
  });

  it.each([
    ['a node with a failed visit', false],
    ['a synthetic node with a failed visit', true],
  ])('draws no outline for %s, whose red outline is inside the node', (_description, isSynthetic) => {
    expect(outlinesOf(isSynthetic, 1)).toEqual([]);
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

  it('shows a node with a failed visit: an outline in the error color and the pill', () => {
    render(<VisitNodeLegend hasEndpoint={false} />);

    const pill = screen.getByText('Failed visits');
    expect(pill).toHaveClass('VisitNode--errors');
    expect(pill.closest('.VisitNode--legendNode')).toHaveClass('is-error');
  });
});
