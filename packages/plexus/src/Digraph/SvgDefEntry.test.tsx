// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { render } from '@testing-library/react';
import { zoomIdentity, ZoomTransform } from 'd3-zoom';

import SvgDefEntry from './SvgDefEntry';
import { ELayoutPhase, TExposedGraphState } from './types';

describe('SvgDefEntry', () => {
  const makeGraphState = (k = 1): TExposedGraphState => ({
    edges: [],
    layoutEdges: null,
    layoutGraph: null,
    layoutPhase: ELayoutPhase.Done,
    layoutVertices: null,
    renderUtils: {
      getGlobalId: (id: string) => `global-${id}`,
      getZoomTransform: () => zoomIdentity,
    },
    vertices: [],
    zoomTransform: new ZoomTransform(k, 0, 0),
  });

  const getClassName = (name: string) => `plexus-${name}`;

  it('renders the default marker with global id and zoom-scaled dimensions at k >= 1', () => {
    const { container } = render(
      <svg>
        <defs>
          <SvgDefEntry getClassName={getClassName} graphState={makeGraphState(1)} localId="arrow" />
        </defs>
      </svg>
    );

    const marker = container.querySelector('marker');
    expect(marker).not.toBeNull();
    expect(marker!.getAttribute('id')).toBe('global-arrow');
    expect(marker!.getAttribute('class')).toBe('plexus-DefEntry');
    // At k=1, getMarkerScale returns valueMax=2 -> 2 * 8 = 16, 2 * 3 = 6
    expect(marker!.getAttribute('markerWidth')).toBe('16');
    expect(marker!.getAttribute('markerHeight')).toBe('16');
    expect(marker!.getAttribute('refX')).toBe('16');
    expect(marker!.getAttribute('refY')).toBe('6');
    const path = marker!.querySelector('path');
    expect(path).not.toBeNull();
    expect(path!.getAttribute('d')).toBe('M0,0 L0,12 L18,6 z');
  });

  it('scales the default marker up to valueMin=6 when zoomed out (k <= 0.1)', () => {
    const { container } = render(
      <svg>
        <defs>
          <SvgDefEntry getClassName={getClassName} graphState={makeGraphState(0.1)} localId="arrow-small" />
        </defs>
      </svg>
    );

    const marker = container.querySelector('marker');
    expect(marker).not.toBeNull();
    // At k=0.1, getMarkerScale returns valueMin=6 -> 6 * 8 = 48, 6 * 3 = 18
    expect(marker!.getAttribute('markerWidth')).toBe('48');
    expect(marker!.getAttribute('markerHeight')).toBe('48');
    expect(marker!.getAttribute('refX')).toBe('48');
    expect(marker!.getAttribute('refY')).toBe('18');
  });

  it('merges props from setOnEntry onto the rendered marker', () => {
    const { container } = render(
      <svg>
        <defs>
          <SvgDefEntry
            getClassName={getClassName}
            graphState={makeGraphState(1)}
            localId="styled"
            setOnEntry={{ className: 'extra-marker', 'data-testid': 'marker-entry' }}
          />
        </defs>
      </svg>
    );

    const marker = container.querySelector('marker');
    expect(marker).not.toBeNull();
    expect(marker!.getAttribute('class')).toBe('plexus-DefEntry extra-marker');
    expect(marker!.getAttribute('data-testid')).toBe('marker-entry');
  });

  it('delegates to custom renderEntry with graphState, merged entryProps, and global id', () => {
    const graphState = makeGraphState(0.5);
    const renderEntry = vi.fn((_state, entryProps, id) => (
      <linearGradient id={id} data-class={entryProps?.className as string} />
    ));

    const { container } = render(
      <svg>
        <defs>
          <SvgDefEntry
            getClassName={getClassName}
            graphState={graphState}
            localId="grad"
            renderEntry={renderEntry}
            setOnEntry={{ className: 'custom-grad' }}
          />
        </defs>
      </svg>
    );

    expect(renderEntry).toHaveBeenCalledTimes(1);
    expect(renderEntry).toHaveBeenCalledWith(
      graphState,
      expect.objectContaining({ className: 'plexus-DefEntry custom-grad' }),
      'global-grad'
    );
    const gradient = container.querySelector('linearGradient');
    expect(gradient).not.toBeNull();
    expect(gradient!.getAttribute('id')).toBe('global-grad');
    expect(gradient!.getAttribute('data-class')).toBe('plexus-DefEntry custom-grad');
  });
});
