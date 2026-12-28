// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { fireEvent, render } from '@testing-library/react';

import MiniMap from './MiniMap';

type TMiniMapProps = React.ComponentProps<typeof MiniMap>;

function makeProps(overrides: Partial<TMiniMapProps> = {}): TMiniMapProps {
  return {
    contentHeight: 100,
    contentWidth: 100,
    viewAll: vi.fn(),
    zoomIn: vi.fn(),
    zoomOut: vi.fn(),
    viewportHeight: 100,
    viewportWidth: 100,
    ...overrides,
  };
}

function getScale(transform: string) {
  const match = transform.match(/scale\(([^,]+), ([^)]+)\)/);
  if (!match) {
    throw new Error(`Expected a scale in transform: ${transform}`);
  }
  return [Number(match[1]), Number(match[2])];
}

describe('MiniMap', () => {
  it('uses the default class prefix and an optional custom class', () => {
    const { container, rerender } = render(<MiniMap {...makeProps()} />);
    const root = container.firstElementChild as HTMLElement;

    expect(root.classList.contains('plexus-MiniMap')).toBe(true);
    expect(container.querySelectorAll('.plexus-MiniMap--item')).toHaveLength(4);
    expect(container.querySelector('.plexus-MiniMap--map')).not.toBeNull();
    expect(container.querySelector('.plexus-MiniMap--mapActive')).not.toBeNull();
    expect(container.querySelectorAll('.plexus-MiniMap--button')).toHaveLength(3);

    rerender(<MiniMap {...makeProps()} className="custom-map" classNamePrefix="my-prefix" />);
    expect(root.classList.contains('my-prefix-MiniMap')).toBe(true);
    expect(root.classList.contains('custom-map')).toBe(true);
    expect(container.querySelector('.my-prefix-MiniMap--mapActive')).not.toBeNull();
    expect(container.querySelectorAll('.my-prefix-MiniMap--button')).toHaveLength(3);
  });

  it('calls the matching zoom and view handlers for each button', () => {
    const props = makeProps();
    const { container } = render(<MiniMap {...props} />);
    const buttons = container.querySelectorAll('.plexus-MiniMap--button');

    fireEvent.click(buttons[0]);
    expect(props.zoomIn).toHaveBeenCalledTimes(1);
    expect(props.zoomOut).toHaveBeenCalledTimes(0);
    expect(props.viewAll).toHaveBeenCalledTimes(0);

    fireEvent.click(buttons[1]);
    expect(props.zoomIn).toHaveBeenCalledTimes(1);
    expect(props.zoomOut).toHaveBeenCalledTimes(1);
    expect(props.viewAll).toHaveBeenCalledTimes(0);

    fireEvent.click(buttons[2]);
    expect(props.zoomIn).toHaveBeenCalledTimes(1);
    expect(props.zoomOut).toHaveBeenCalledTimes(1);
    expect(props.viewAll).toHaveBeenCalledTimes(1);
  });

  it.each([
    { name: 'tall content', contentHeight: 200, contentWidth: 100, width: 40, height: 80 },
    { name: 'wide content', contentHeight: 100, contentWidth: 200, width: 80, height: 40 },
    { name: 'square content', contentHeight: 100, contentWidth: 100, width: 80, height: 80 },
  ])('sizes the map for $name', ({ contentHeight, contentWidth, width, height }) => {
    const { container } = render(<MiniMap {...makeProps({ contentHeight, contentWidth })} />);
    const map = container.querySelector<HTMLElement>('.plexus-MiniMap--map')!;
    const active = container.querySelector<HTMLElement>('.plexus-MiniMap--mapActive')!;

    for (const element of [map, active]) {
      expect(element.style.width).toBe(`${width}px`);
      expect(element.style.height).toBe(`${height}px`);
    }
  });

  it('shows the full content when the viewport matches it', () => {
    const { container } = render(
      <MiniMap {...makeProps({ contentHeight: 200, contentWidth: 100, k: 1, x: 0, y: 0 })} />
    );
    const active = container.querySelector<HTMLElement>('.plexus-MiniMap--mapActive')!;

    expect(active.style.transform).toContain('translate(0.00px, 0.00px)');
    expect(getScale(active.style.transform)).toEqual([1, 0.5]);
    expect(active.style.transformOrigin).toBe('0 0');
  });

  it('shows the visible region after panning and zooming', () => {
    const { container } = render(
      <MiniMap
        {...makeProps({
          contentHeight: 100,
          contentWidth: 100,
          k: 1.5,
          x: -25,
          y: -10,
          viewportHeight: 100,
          viewportWidth: 100,
        })}
      />
    );
    const active = container.querySelector<HTMLElement>('.plexus-MiniMap--mapActive')!;

    expect(active.style.transform).toContain('translate(13.33px, 5.33px)');
    const [scaleX, scaleY] = getScale(active.style.transform);
    expect(scaleX).toBeCloseTo(2 / 3, 5);
    expect(scaleY).toBeCloseTo(2 / 3, 5);
  });

  it('clamps the active region to the map when the viewport is larger than the content', () => {
    const { container } = render(
      <MiniMap
        {...makeProps({
          contentHeight: 100,
          contentWidth: 100,
          k: 1,
          x: 20,
          y: 30,
          viewportHeight: 200,
          viewportWidth: 200,
        })}
      />
    );
    const active = container.querySelector<HTMLElement>('.plexus-MiniMap--mapActive')!;

    expect(active.style.transform).toContain('translate(0.00px, 0.00px)');
    expect(getScale(active.style.transform)).toEqual([1, 1]);
  });
});
