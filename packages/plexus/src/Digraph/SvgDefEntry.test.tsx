// Copyright (c) 2027 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render } from '@testing-library/react';
import { zoomIdentity } from 'd3-zoom';

import SvgDefEntry from './SvgDefEntry';
import { ELayoutPhase, TExposedGraphState } from './types';

function makeGraphState(zoomScale: number): TExposedGraphState {
  const zoomTransform = zoomIdentity.scale(zoomScale);
  return {
    edges: [],
    layoutEdges: null,
    layoutGraph: null,
    layoutPhase: ELayoutPhase.Done,
    layoutVertices: null,
    renderUtils: {
      getGlobalId: vi.fn((localId: string) => `digraph-0--${localId}`),
      getZoomTransform: () => zoomTransform,
    },
    vertices: [],
    zoomTransform,
  };
}

const getClassName = (name: string) => `Plexus--${name}`;

describe('SvgDefEntry', () => {
  it.each([
    { zoomScale: 1, expectedScale: 2 },
    { zoomScale: 0.325, expectedScale: 4 },
    { zoomScale: 0.1, expectedScale: 6 },
  ])(
    'renders the default marker scaled to $expectedScale at zoom k=$zoomScale',
    ({ zoomScale, expectedScale }) => {
      const graphState = makeGraphState(zoomScale);

      const { container } = render(
        <svg>
          <defs>
            <SvgDefEntry getClassName={getClassName} graphState={graphState} localId="arrow" />
          </defs>
        </svg>
      );

      expect(graphState.renderUtils.getGlobalId).toHaveBeenCalledWith('arrow');

      const marker = container.querySelector('marker');
      expect(marker).not.toBeNull();
      expect(marker?.getAttribute('id')).toBe('digraph-0--arrow');
      expect(marker?.getAttribute('class')).toBe('Plexus--DefEntry');
      expect(marker?.getAttribute('markerUnits')).toBe('userSpaceOnUse');
      expect(marker?.getAttribute('orient')).toBe('auto');
      expect(marker?.getAttribute('markerWidth')).toBe(String(expectedScale * 8));
      expect(marker?.getAttribute('markerHeight')).toBe(String(expectedScale * 8));
      expect(marker?.getAttribute('refX')).toBe(String(expectedScale * 8));
      expect(marker?.getAttribute('refY')).toBe(String(expectedScale * 3));

      const path = marker?.querySelector('path');
      expect(path?.getAttribute('d')).toBe(
        `M0,0 L0,${expectedScale * 6} L${expectedScale * 9},${expectedScale * 3} z`
      );
    }
  );

  it('merges className and extra attributes from setOnEntry onto the default marker', () => {
    const graphState = makeGraphState(1);
    const setOnEntry = vi.fn(() => ({
      className: 'custom-arrow',
      fill: '#333',
      orient: 'auto-start-reverse',
      'data-marker': 'primary',
    }));

    const { container } = render(
      <svg>
        <defs>
          <SvgDefEntry
            getClassName={getClassName}
            graphState={graphState}
            localId="arrow-primary"
            setOnEntry={setOnEntry}
          />
        </defs>
      </svg>
    );

    expect(setOnEntry).toHaveBeenCalledWith(graphState);
    const marker = container.querySelector('marker');
    expect(marker?.getAttribute('class')).toBe('Plexus--DefEntry custom-arrow');
    expect(marker?.getAttribute('fill')).toBe('#333');
    expect(marker?.getAttribute('orient')).toBe('auto-start-reverse');
    expect(marker?.getAttribute('data-marker')).toBe('primary');
  });

  it('delegates rendering to custom renderEntry with merged entryProps and global id', () => {
    const graphState = makeGraphState(1);
    const renderEntry = vi.fn((_gs, entryProps, id: string) => (
      <linearGradient id={id} {...entryProps}>
        <stop offset="0%" stopColor="red" />
      </linearGradient>
    ));

    const { container } = render(
      <svg>
        <defs>
          <SvgDefEntry
            getClassName={getClassName}
            graphState={graphState}
            localId="grad"
            renderEntry={renderEntry}
            setOnEntry={{ className: 'extra-def', 'data-kind': 'gradient' }}
          />
        </defs>
      </svg>
    );

    expect(renderEntry).toHaveBeenCalledTimes(1);
    expect(renderEntry).toHaveBeenCalledWith(
      graphState,
      { className: 'Plexus--DefEntry extra-def', style: undefined, 'data-kind': 'gradient' },
      'digraph-0--grad'
    );

    const gradient = container.querySelector('linearGradient');
    expect(gradient).not.toBeNull();
    expect(gradient?.getAttribute('id')).toBe('digraph-0--grad');
    expect(gradient?.getAttribute('class')).toBe('Plexus--DefEntry extra-def');
    expect(gradient?.getAttribute('data-kind')).toBe('gradient');
  });

  it('memoizes renders when props are unchanged', () => {
    const graphState = makeGraphState(1);
    const renderEntry = vi.fn((_gs, entryProps, id: string) => <g id={id} {...entryProps} />);
    const props = {
      getClassName,
      graphState,
      localId: 'memo-def',
      renderEntry,
    };

    const { rerender } = render(
      <svg>
        <defs>
          <SvgDefEntry {...props} />
        </defs>
      </svg>
    );
    expect(renderEntry).toHaveBeenCalledTimes(1);

    rerender(
      <svg>
        <defs>
          <SvgDefEntry {...props} />
        </defs>
      </svg>
    );
    expect(renderEntry).toHaveBeenCalledTimes(1);

    rerender(
      <svg>
        <defs>
          <SvgDefEntry {...props} localId="memo-def-2" />
        </defs>
      </svg>
    );
    expect(renderEntry).toHaveBeenCalledTimes(2);
  });
});
