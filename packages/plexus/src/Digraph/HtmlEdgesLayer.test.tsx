// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { render } from '@testing-library/react';
import { zoomIdentity } from 'd3-zoom';

import HtmlEdgesLayer from './HtmlEdgesLayer';
import { ELayoutPhase, TExposedGraphState } from './types';
import { TLayoutEdge } from '../types';

describe('HtmlEdgesLayer', () => {
  const pathPoints: [number, number][] = [
    [0, 0],
    [10, 0],
    [20, 0],
    [30, 0],
  ];

  const layoutEdges: TLayoutEdge<{}>[] = [
    { edge: { from: 'a', to: 'b', label: '3' }, pathPoints },
    { edge: { from: 'b', to: 'c' }, pathPoints },
    { edge: { from: 'c', to: 'd', label: '8' }, pathPoints },
  ];

  const createGraphState = (
    edges: TLayoutEdge<{}>[] | null,
    zoomTransform = zoomIdentity
  ): TExposedGraphState<{}, {}> => ({
    edges: [],
    layoutEdges: edges,
    layoutGraph: null,
    layoutPhase: ELayoutPhase.Done,
    layoutVertices: null,
    renderUtils: {
      getGlobalId: (id: string) => `global-${id}`,
      getZoomTransform: () => zoomTransform,
    },
    vertices: [],
    zoomTransform,
  });

  const getClassName = (name: string) => `test-${name}`;

  it('returns null when layoutEdges is null', () => {
    const { container } = render(
      <HtmlEdgesLayer getClassName={getClassName} graphState={createGraphState(null)} />
    );
    expect(container.firstChild).toBeNull();
  });

  it('draws one element for each edge that has a label', () => {
    const { container } = render(
      <HtmlEdgesLayer getClassName={getClassName} graphState={createGraphState(layoutEdges)} />
    );
    const layer = container.querySelector('.test-HtmlEdgesLayer')!;
    const labels = Array.from(layer.querySelectorAll('.test-HtmlEdge')).map(element => element.textContent);
    expect(labels).toEqual(['3', '8']);
  });

  it('passes renderEdge and setOnEdge to each edge', () => {
    const { container } = render(
      <HtmlEdgesLayer
        getClassName={getClassName}
        graphState={createGraphState(layoutEdges)}
        renderEdge={layoutEdge => `${layoutEdge.edge.from}-${layoutEdge.edge.to}`}
        setOnEdge={{ className: 'view-edge' }}
      />
    );
    const texts = Array.from(container.querySelectorAll('.view-edge')).map(element => element.textContent);
    expect(texts).toEqual(['a-b', 'b-c', 'c-d']);
  });

  it('applies the zoom transform of the graph when it is a standalone layer', () => {
    const zoomTransform = zoomIdentity.translate(15, 25).scale(2);
    const { container } = render(
      <HtmlEdgesLayer
        standalone
        getClassName={getClassName}
        graphState={createGraphState(layoutEdges, zoomTransform)}
      />
    );
    const layer = container.querySelector<HTMLElement>('.test-HtmlEdgesLayer')!;
    expect(layer.style.transform).toBe('translate(15px, 25px) scale(2)');
  });
});
