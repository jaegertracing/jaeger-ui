// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { render } from '@testing-library/react';
import { zoomIdentity } from 'd3-zoom';

import SvgEdge from './SvgEdge';
import { TLayoutEdge } from '../types';
import { TRendererUtils } from './types';

type TMarkerProps = {
  markerEndId?: string;
  markerStartId?: string;
};

describe('SvgEdge', () => {
  const pathPoints: [number, number][] = [
    [10, 20],
    [30, 40],
    [50, 60],
  ];

  const renderUtils: TRendererUtils = {
    getGlobalId: (id: string) => `global-${id}`,
    getZoomTransform: () => zoomIdentity,
  };

  const getClassName = (name: string) => `plexus-${name}`;

  const makeLayoutEdge = (from: string, to: string): TLayoutEdge<{}> => ({
    edge: { from, to },
    pathPoints,
  });

  const renderEdge = (layoutEdge: TLayoutEdge<{}>, markerProps: TMarkerProps = {}) =>
    render(
      <svg>
        <SvgEdge
          getClassName={getClassName}
          layoutEdge={layoutEdge}
          renderUtils={renderUtils}
          {...markerProps}
        />
      </svg>
    );

  it('renders the path with the class name and no label when label is omitted', () => {
    const { container } = renderEdge(makeLayoutEdge('a', 'b'));
    const path = container.querySelector('path');
    expect(path).not.toBeNull();
    expect(path!.getAttribute('class')).toBe('plexus-SvgEdge');
    expect(path!.getAttribute('d')).toBe('M 10 20 C 30 40 50 60');
    expect(container.querySelector('text')).toBeNull();
  });

  it('resolves marker ids through renderUtils.getGlobalId', () => {
    const { container } = renderEdge(makeLayoutEdge('a', 'b'), {
      markerEndId: 'arrow-end',
      markerStartId: 'arrow-start',
    });
    const path = container.querySelector('path')!;
    expect(path.getAttribute('marker-end')).toBe('url(#global-arrow-end)');
    expect(path.getAttribute('marker-start')).toBe('url(#global-arrow-start)');
  });
});
