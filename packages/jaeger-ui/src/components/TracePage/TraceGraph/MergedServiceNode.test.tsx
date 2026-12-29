// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { TLayoutVertex } from '@jaegertracing/plexus/lib/types';

import MergedServiceNode, {
  getMergedServiceNodeRenderer,
  MergedServiceNodeLegend,
  renderMergedServiceNodeBorder,
} from './MergedServiceNode';
import type { TMergedServiceNodeData, TMergedServiceNodeVertex } from './mergedServiceNodeGraph';
import { EColorBy } from './options';
import type { Microseconds } from '../../../types/units';

const data: TMergedServiceNodeData = {
  service: 'service-a',
  count: 1,
  errors: 0,
  isSynthetic: false,
  duration: 12000 as Microseconds,
  selfTime: 3000 as Microseconds,
  percentOfTrace: 10,
  percentSelfTime: 25,
  spans: [],
  serviceNodeIndexes: [],
};

function linesOf(container: HTMLElement): (string | null)[] {
  return Array.from(container.querySelector('.MergedServiceNode--body')!.children).map(
    line => line.textContent
  );
}

describe('<MergedServiceNode>', () => {
  it('shows the service and the time of the node on two lines', () => {
    const { container } = render(<MergedServiceNode {...data} colorBy={EColorBy.Service} />);

    expect(linesOf(container)).toEqual(['service-a', '12ms']);
  });

  it('shows the number of service nodes before the time when the node stands for several', () => {
    const { container } = render(<MergedServiceNode {...data} count={3} colorBy={EColorBy.Service} />);

    expect(linesOf(container)).toEqual(['service-a', '×312ms']);
    expect(container.querySelector('.MergedServiceNode--count')).toHaveTextContent('×3');
  });

  it('shows the instance after the service', () => {
    const { container } = render(<MergedServiceNode {...data} instance="i-1" colorBy={EColorBy.Service} />);

    expect(linesOf(container)).toEqual(['service-ai-1', '12ms']);
  });

  it('shows the endpoint on a line between the service and the time', () => {
    const { container } = render(
      <MergedServiceNode {...data} endpoint="GET /list" colorBy={EColorBy.Service} />
    );

    expect(linesOf(container)).toEqual(['service-a', 'GET /list', '12ms']);
  });

  it('shows the error count before the time when a service node has an error', () => {
    const { container } = render(
      <MergedServiceNode {...data} count={3} errors={2} colorBy={EColorBy.Service} />
    );

    expect(container.querySelector('.MergedServiceNode--errors')).toHaveTextContent('2 errors');
    expect(linesOf(container)).toEqual(['service-a', '×32 errors12ms']);
  });

  it('shows no error count when no service node has an error', () => {
    const { container } = render(<MergedServiceNode {...data} colorBy={EColorBy.Service} />);

    expect(container.querySelector('.MergedServiceNode--errors')).toBeNull();
  });

  it.each([
    ['a node without a failed call', false, 0, 'MergedServiceNode'],
    ['a synthetic node without a failed call', true, 0, 'MergedServiceNode is-synthetic'],
    ['a node with a failed call', false, 1, 'MergedServiceNode is-error'],
    ['a synthetic node with a failed call', true, 1, 'MergedServiceNode is-synthetic is-error'],
  ])('sets the state classes of %s', (_description, isSynthetic, errors, nodeClass) => {
    const { container } = render(
      <MergedServiceNode {...data} isSynthetic={isSynthetic} errors={errors} colorBy={EColorBy.Service} />
    );

    expect(container.firstElementChild!.getAttribute('class')).toBe(nodeClass);
  });

  it.each([
    [EColorBy.Service, /var\(--span-color-\d+\) 80%/],
    [EColorBy.Time, /var\(--feedback-error\) 50%/],
    [EColorBy.SelfTime, /var\(--feedback-error\) 25%/],
  ])('fills the node by %s', (colorBy, fill) => {
    const { container } = render(<MergedServiceNode {...data} colorBy={colorBy} />);

    expect(container.querySelector('.MergedServiceNode--body')!.getAttribute('style')).toMatch(fill);
  });
});

describe('getMergedServiceNodeRenderer', () => {
  it('renders the node of a vertex with the coloring', () => {
    const renderNode = getMergedServiceNodeRenderer(EColorBy.Time);

    const { container } = render(<>{renderNode({ key: '0', data })}</>);

    expect(linesOf(container)).toEqual(['service-a', '12ms']);
    expect(container.querySelector('.MergedServiceNode--body')!.getAttribute('style')).toContain(
      '--feedback-error'
    );
  });
});

describe('renderMergedServiceNodeBorder', () => {
  // The borders that the border layer draws for a node.
  function bordersOf(isSynthetic: boolean, errors = 0): Element[] {
    const layoutVertex = {
      vertex: { key: '0', data: { ...data, isSynthetic, errors } },
      width: 150,
      height: 40,
      left: 0,
      top: 0,
    } as TLayoutVertex<TMergedServiceNodeVertex>;
    const { container } = render(<svg>{renderMergedServiceNodeBorder(layoutVertex)}</svg>);
    return Array.from(container.querySelectorAll('rect'));
  }

  function borderOf(isSynthetic: boolean): Element {
    return bordersOf(isSynthetic)[0];
  }

  it('draws a border of the size of the node', () => {
    const border = borderOf(false);

    expect(border).toHaveAttribute('width', '150');
    expect(border).toHaveAttribute('height', '40');
    expect(border).toHaveClass('MergedServiceNode--border');
    expect(border).not.toHaveClass('is-synthetic');
  });

  it('marks the border of a node whose service nodes are all synthetic, which the stylesheet draws dashed', () => {
    expect(borderOf(true)).toHaveClass('MergedServiceNode--border', 'is-synthetic');
  });

  it.each([
    ['a node with a failed call', false],
    ['a synthetic node with a failed call', true],
  ])('draws no border for %s, whose red outline is inside the node', (_description, isSynthetic) => {
    expect(bordersOf(isSynthetic, 1)).toEqual([]);
  });
});

describe('<MergedServiceNodeLegend>', () => {
  it('names the lines of a node of the Service level and explains the dashed border', () => {
    const { container } = render(<MergedServiceNodeLegend hasEndpoint={false} />);

    expect(linesOf(container)).toEqual(['ServiceInstance', '×CountErrorsTime']);
    expect(screen.getByText('A callee that reported no spans').parentElement).toHaveClass('is-synthetic');
  });

  it('names the endpoint line of a node of the Endpoint level', () => {
    const { container } = render(<MergedServiceNodeLegend hasEndpoint />);

    expect(linesOf(container)).toEqual(['ServiceInstance', 'Endpoint', '×CountErrorsTime']);
  });

  it('shows a node with a failed call: an outline in the error color', () => {
    render(<MergedServiceNodeLegend hasEndpoint={false} />);

    expect(screen.getByText('A node with errors').parentElement).toHaveClass('is-error');
  });
});
