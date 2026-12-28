// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render } from '@testing-library/react';
import { zoomIdentity } from 'd3-zoom';

import Node from './Node';
import { ELayerType, TRendererUtils } from './types';
import { TLayoutVertex } from '../types';

const renderUtils: TRendererUtils = {
  getGlobalId: (name: string) => `global-${name}`,
  getZoomTransform: () => zoomIdentity,
};

const getClassName = (name: string) => `Plexus--${name}`;

const layoutVertex: TLayoutVertex<{ key: string; label: string }> = {
  vertex: { key: 'v1', label: 'Service A' },
  left: 10.6,
  top: 20.4,
  width: 120,
  height: 40,
};

describe('Node', () => {
  it('renders an HTML div with rounded translate transform and layout dimensions', () => {
    const renderNode = vi.fn((lv: typeof layoutVertex) => <span>{lv.vertex.label}</span>);

    const { container } = render(
      <Node
        getClassName={getClassName}
        layerType={ELayerType.Html}
        layoutVertex={layoutVertex}
        renderNode={renderNode}
        renderUtils={renderUtils}
      />
    );

    expect(renderNode).toHaveBeenCalledTimes(1);
    expect(renderNode).toHaveBeenCalledWith(layoutVertex, renderUtils);

    const wrapper = container.firstChild as HTMLElement;
    expect(wrapper.tagName).toBe('DIV');
    expect(wrapper.className).toBe('Plexus--Node');
    expect(wrapper.style.position).toBe('absolute');
    expect(wrapper.style.width).toBe('120px');
    expect(wrapper.style.height).toBe('40px');
    expect(wrapper.style.transform).toBe('translate(11px,20px)');
    expect(wrapper.getAttribute('transform')).toBeNull();
    expect(wrapper.textContent).toBe('Service A');
  });

  it('omits HTML transform when left or top is null', () => {
    const missingLeft = { ...layoutVertex, left: null } as unknown as typeof layoutVertex;
    const { container, rerender } = render(
      <Node
        getClassName={getClassName}
        layerType={ELayerType.Html}
        layoutVertex={missingLeft}
        renderNode={() => <span>no-left</span>}
        renderUtils={renderUtils}
      />
    );

    let wrapper = container.firstChild as HTMLElement;
    expect(wrapper.style.transform).toBe('');
    expect(wrapper.style.width).toBe('120px');
    expect(wrapper.style.height).toBe('40px');
    expect(wrapper.style.position).toBe('absolute');

    const missingTop = { ...layoutVertex, top: null } as unknown as typeof layoutVertex;
    rerender(
      <Node
        getClassName={getClassName}
        layerType={ELayerType.Html}
        layoutVertex={missingTop}
        renderNode={() => <span>no-top</span>}
        renderUtils={renderUtils}
      />
    );

    wrapper = container.firstChild as HTMLElement;
    expect(wrapper.style.transform).toBe('');

    const zeroOrigin = { ...layoutVertex, left: 0, top: 0 };
    rerender(
      <Node
        getClassName={getClassName}
        layerType={ELayerType.Html}
        layoutVertex={zeroOrigin}
        renderNode={() => <span>origin</span>}
        renderUtils={renderUtils}
      />
    );

    wrapper = container.firstChild as HTMLElement;
    expect(wrapper.style.transform).toBe('translate(0px,0px)');
  });

  it('renders an SVG g wrapper with translate attribute and no HTML inline positioning style', () => {
    const renderNode = vi.fn(() => <rect width={120} height={40} />);

    const { container } = render(
      <svg>
        <Node
          getClassName={getClassName}
          layerType={ELayerType.Svg}
          layoutVertex={layoutVertex}
          renderNode={renderNode}
          renderUtils={renderUtils}
        />
      </svg>
    );

    expect(renderNode).toHaveBeenCalledWith(layoutVertex, renderUtils);
    const group = container.querySelector('g');
    expect(group).not.toBeNull();
    expect(group?.getAttribute('class')).toBe('Plexus--Node');
    expect(group?.getAttribute('transform')).toBe('translate(11,20)');
    expect(group?.getAttribute('style')).toBeNull();
    expect(group?.querySelector('rect')).not.toBeNull();
  });

  it('returns null when renderNode returns a falsy value', () => {
    const renderNode = vi.fn(() => null);

    const { container } = render(
      <Node
        getClassName={getClassName}
        layerType={ELayerType.Html}
        layoutVertex={layoutVertex}
        renderNode={renderNode}
        renderUtils={renderUtils}
      />
    );

    expect(renderNode).toHaveBeenCalledWith(layoutVertex, renderUtils);
    expect(container.firstChild).toBeNull();
  });

  it('merges className, style, and custom attributes from setOnNode', () => {
    const setOnNode = vi.fn((lv: typeof layoutVertex) => ({
      className: 'is-selected',
      style: { opacity: 0.5 },
      'data-node-key': lv.vertex.key,
    }));

    const { container } = render(
      <Node
        getClassName={getClassName}
        layerType={ELayerType.Html}
        layoutVertex={layoutVertex}
        renderNode={() => <span>styled</span>}
        renderUtils={renderUtils}
        setOnNode={setOnNode}
      />
    );

    expect(setOnNode).toHaveBeenCalledWith(layoutVertex, renderUtils);
    const wrapper = container.firstChild as HTMLElement;
    expect(wrapper.classList.contains('Plexus--Node')).toBe(true);
    expect(wrapper.classList.contains('is-selected')).toBe(true);
    expect(wrapper.style.position).toBe('absolute');
    expect(wrapper.style.opacity).toBe('0.5');
    expect(wrapper.getAttribute('data-node-key')).toBe('v1');
  });

  it('memoizes renders when props are unchanged', () => {
    const renderNode = vi.fn(() => <span>memoized</span>);
    const props = {
      getClassName,
      layerType: ELayerType.Html,
      layoutVertex,
      renderNode,
      renderUtils,
    };

    const { rerender } = render(<Node {...props} />);
    expect(renderNode).toHaveBeenCalledTimes(1);

    rerender(<Node {...props} />);
    expect(renderNode).toHaveBeenCalledTimes(1);

    rerender(<Node {...props} layoutVertex={{ ...layoutVertex, left: 30 }} />);
    expect(renderNode).toHaveBeenCalledTimes(2);
  });
});
