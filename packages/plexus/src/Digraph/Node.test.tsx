// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { render } from '@testing-library/react';
import { zoomIdentity } from 'd3-zoom';

import Node from './Node';
import { ELayerType, TRendererUtils } from './types';
import { TLayoutVertex } from '../types';

describe('Node', () => {
  const renderUtils: TRendererUtils = {
    getGlobalId: (id: string) => `global-${id}`,
    getZoomTransform: () => zoomIdentity,
  };

  const getClassName = (name: string) => `plexus-${name}`;

  const makeLayoutVertex = (
    overrides: Partial<TLayoutVertex<{ label: string }>> = {}
  ): TLayoutVertex<{ label: string }> => ({
    vertex: { key: 'v1', label: 'service-a' },
    height: 40,
    width: 120,
    left: 10.6,
    top: 20.4,
    ...overrides,
  });

  it('returns null when renderNode returns null', () => {
    const { container } = render(
      <Node
        getClassName={getClassName}
        layerType={ELayerType.Html}
        layoutVertex={makeLayoutVertex()}
        renderNode={() => null}
        renderUtils={renderUtils}
      />
    );

    expect(container.firstChild).toBeNull();
  });

  it('renders an Html wrapper div with absolute positioning and rounded translate', () => {
    const lv = makeLayoutVertex();
    const { container } = render(
      <Node
        getClassName={getClassName}
        layerType={ELayerType.Html}
        layoutVertex={lv}
        renderNode={v => <span>{v.vertex.label}</span>}
        renderUtils={renderUtils}
      />
    );

    const div = container.firstElementChild as HTMLDivElement;
    expect(div.tagName).toBe('DIV');
    expect(div.className).toBe('plexus-Node');
    expect(div.style.position).toBe('absolute');
    expect(div.style.width).toBe('120px');
    expect(div.style.height).toBe('40px');
    expect(div.style.transform).toBe('translate(11px,20px)');
    expect(div.textContent).toBe('service-a');
  });

  it('omits Html transform when left or top is nullish', () => {
    const lv = makeLayoutVertex({ left: undefined as unknown as number, top: 15 });
    const { container } = render(
      <Node
        getClassName={getClassName}
        layerType={ELayerType.Html}
        layoutVertex={lv}
        renderNode={v => <span>{v.vertex.label}</span>}
        renderUtils={renderUtils}
      />
    );

    const div = container.firstElementChild as HTMLDivElement;
    expect(div.style.transform).toBe('');
  });

  it('renders an Svg g wrapper with transform attribute', () => {
    const lv = makeLayoutVertex({ left: 12.2, top: 34.8 });
    const { container } = render(
      <svg>
        <Node
          getClassName={getClassName}
          layerType={ELayerType.Svg}
          layoutVertex={lv}
          renderNode={v => <text>{v.vertex.label}</text>}
          renderUtils={renderUtils}
        />
      </svg>
    );

    const g = container.querySelector('g');
    expect(g).not.toBeNull();
    expect(g!.getAttribute('class')).toBe('plexus-Node');
    expect(g!.getAttribute('transform')).toBe('translate(12,35)');
    expect(g!.textContent).toBe('service-a');
  });

  it('merges custom className, style, and attributes from setOnNode', () => {
    const lv = makeLayoutVertex();
    const { container } = render(
      <Node
        getClassName={getClassName}
        layerType={ELayerType.Html}
        layoutVertex={lv}
        renderNode={v => <span>{v.vertex.label}</span>}
        renderUtils={renderUtils}
        setOnNode={vertex => ({
          className: 'custom-node',
          style: { opacity: 0.75 },
          'data-key': vertex.vertex.key,
        })}
      />
    );

    const div = container.firstElementChild as HTMLDivElement;
    expect(div.className).toBe('plexus-Node custom-node');
    expect(div.style.opacity).toBe('0.75');
    expect(div.style.position).toBe('absolute');
    expect(div.getAttribute('data-key')).toBe('v1');
  });
});
