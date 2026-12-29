// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { zoomIdentity } from 'd3-zoom';
import { TZoomFitOptions } from './utils';
import ZoomManager from './ZoomManager';

function makeElement(width: number, height: number) {
  const elem = document.createElement('div');
  Object.defineProperty(elem, 'clientWidth', { configurable: true, value: width });
  Object.defineProperty(elem, 'clientHeight', { configurable: true, value: height });
  document.body.appendChild(elem);
  return elem;
}

describe('ZoomManager', () => {
  let elem: HTMLDivElement | undefined;

  afterEach(() => {
    elem?.remove();
    elem = undefined;
  });

  it('exposes the zoom helpers from zoom/utils as static methods', () => {
    const transform = zoomIdentity.translate(10.5, 20.8).scale(2.5);

    expect(ZoomManager.getZoomAttr(transform)).toBe('translate(11,21) scale(2.5)');
    expect(ZoomManager.getZoomStyle(transform)).toEqual({
      transform: 'translate(11px, 21px) scale(2.5)',
      transformOrigin: '0 0',
    });
  });

  it('returns identity defaults before an element or content size is attached', () => {
    const updateCallback = vi.fn();
    const manager = new ZoomManager(updateCallback);

    expect(manager.getTransform()).toBe(zoomIdentity);
    expect(manager.getProps()).toMatchObject({
      contentHeight: 1,
      contentWidth: 1,
      k: 1,
      viewportHeight: 1,
      viewportWidth: 1,
      x: 0,
      y: 0,
    });
  });

  it('reports identity through the callback when zoom controls are used before attaching an element', () => {
    const updateCallback = vi.fn();
    const manager = new ZoomManager(updateCallback);

    manager.zoomIn();
    expect(updateCallback).toHaveBeenLastCalledWith(zoomIdentity);

    updateCallback.mockClear();
    manager.zoomOut();
    expect(updateCallback).toHaveBeenLastCalledWith(zoomIdentity);

    updateCallback.mockClear();
    manager.resetZoom();
    expect(updateCallback).toHaveBeenLastCalledWith(zoomIdentity);
    expect(manager.getTransform()).toBe(zoomIdentity);
  });

  it('fits content inside the element when both size and element are known', () => {
    const updateCallback = vi.fn();
    const manager = new ZoomManager(updateCallback);
    elem = makeElement(500, 500);

    manager.setContentSize({ height: 100, width: 100 });
    expect(updateCallback).toHaveBeenLastCalledWith(zoomIdentity);

    manager.setElement(elem);

    const transform = manager.getTransform();
    // fitWithinContainer(100, 100, 500, 500): scale = 0.95 * 500 / 1.5 / 100
    expect(transform.k).toBeCloseTo(3.1666667);
    expect(transform.x).toBeCloseTo(91.6666667);
    expect(transform.y).toBeCloseTo(91.6666667);
    expect(updateCallback).toHaveBeenLastCalledWith(transform);

    expect(manager.getProps()).toMatchObject({
      contentHeight: 100,
      contentWidth: 100,
      k: transform.k,
      viewportHeight: 500,
      viewportWidth: 500,
      x: transform.x,
      y: transform.y,
    });
  });

  it('zooms in and out through d3 and keeps the reported props in sync', () => {
    const updateCallback = vi.fn();
    const manager = new ZoomManager(updateCallback);
    elem = makeElement(500, 500);
    manager.setContentSize({ height: 100, width: 100 });
    manager.setElement(elem);

    const fitted = manager.getTransform();

    manager.zoomIn();
    const zoomedIn = manager.getTransform();
    expect(zoomedIn.k).toBeCloseTo(fitted.k * 1.2);
    expect(updateCallback).toHaveBeenLastCalledWith(zoomedIn);
    expect(manager.getProps().k).toBeCloseTo(fitted.k * 1.2);

    manager.zoomOut();
    expect(manager.getTransform().k).toBeCloseTo(fitted.k);
    expect(updateCallback).toHaveBeenLastCalledWith(manager.getTransform());
  });

  it('does not zoom out below the fitted minimum scale', () => {
    const manager = new ZoomManager(vi.fn());
    elem = makeElement(500, 500);
    manager.setContentSize({ height: 100, width: 100 });
    manager.setElement(elem);

    const fitted = manager.getTransform();
    manager.zoomOut();

    expect(manager.getTransform().k).toBeCloseTo(fitted.k);
    expect(manager.getTransform().x).toBeCloseTo(fitted.x);
    expect(manager.getTransform().y).toBeCloseTo(fitted.y);
  });

  it('returns callbacks from getProps that zoom and reset the view', () => {
    const manager = new ZoomManager(vi.fn());
    elem = makeElement(500, 500);
    manager.setContentSize({ height: 100, width: 100 });
    manager.setElement(elem);
    const fitted = manager.getTransform();

    const props = manager.getProps();
    props.zoomIn();
    expect(manager.getTransform().k).toBeCloseTo(fitted.k * 1.2);
    expect(props.zoomIn).toBe(manager.zoomIn);
    expect(props.zoomOut).toBe(manager.zoomOut);
    expect(props.viewAll).toBe(manager.resetZoom);

    props.viewAll();
    expect(manager.getTransform().k).toBeCloseTo(fitted.k);
    expect(manager.getTransform().x).toBeCloseTo(fitted.x);
    expect(manager.getTransform().y).toBeCloseTo(fitted.y);
  });

  it('leaves the transform untouched when setElement is called again with the same element', () => {
    const updateCallback = vi.fn();
    const manager = new ZoomManager(updateCallback);
    elem = makeElement(500, 500);
    manager.setContentSize({ height: 100, width: 100 });
    manager.setElement(elem);
    manager.zoomIn();

    const zoomed = manager.getTransform();
    updateCallback.mockClear();
    manager.setElement(elem);

    expect(manager.getTransform()).toBe(zoomed);
    expect(updateCallback).not.toHaveBeenCalled();
  });

  it('refits when switched to a different element', () => {
    const manager = new ZoomManager(vi.fn());
    const first = makeElement(500, 500);
    const second = makeElement(250, 400);
    manager.setContentSize({ height: 100, width: 100 });

    try {
      manager.setElement(first);
      manager.zoomIn();
      expect(manager.getTransform().k).toBeCloseTo(3.8);

      manager.setElement(second);
      // fitWithinContainer(100, 100, 250, 400): min(0.95*250/150, 0.95*400/150) = 1.58333...
      const refitted = manager.getTransform();
      expect(refitted.k).toBeCloseTo(1.5833333);
      expect(refitted.x).toBeCloseTo(45.8333333);
      expect(refitted.y).toBeCloseTo(120.8333333);
      expect(manager.getProps()).toMatchObject({ viewportHeight: 400, viewportWidth: 250 });
    } finally {
      first.remove();
      second.remove();
    }
  });

  it('restores the last transform when reattached to the same element after dispose', () => {
    const updateCallback = vi.fn();
    const manager = new ZoomManager(updateCallback);
    elem = makeElement(500, 500);
    manager.setContentSize({ height: 100, width: 100 });
    manager.setElement(elem);
    manager.zoomIn();

    const beforeDispose = manager.getTransform();
    manager.dispose();
    updateCallback.mockClear();

    manager.setElement(elem);

    expect(manager.getTransform()).toBe(beforeDispose);
    expect(updateCallback).toHaveBeenLastCalledWith(beforeDispose);
  });

  it('resets the transform to identity when resetZoom is called after dispose', () => {
    const updateCallback = vi.fn();
    const manager = new ZoomManager(updateCallback);
    elem = makeElement(500, 500);
    manager.setContentSize({ height: 100, width: 100 });
    manager.setElement(elem);
    manager.zoomIn();
    expect(manager.getTransform().k).toBeGreaterThan(1);

    manager.dispose();
    updateCallback.mockClear();

    manager.resetZoom();

    expect(updateCallback).toHaveBeenLastCalledWith(zoomIdentity);
    expect(manager.getTransform()).toBe(zoomIdentity);
    expect(manager.getProps()).toMatchObject({
      contentHeight: 100,
      contentWidth: 100,
      k: 1,
      viewportHeight: 500,
      viewportWidth: 500,
      x: 0,
      y: 0,
    });
  });

  it('updates the content size used by props', () => {
    const manager = new ZoomManager(vi.fn());
    elem = makeElement(500, 500);
    manager.setElement(elem);

    manager.setContentSize({ height: 200, width: 300 });

    expect(manager.getProps()).toMatchObject({ contentHeight: 200, contentWidth: 300 });
  });

  it('resets the zoom when setContentSize is called with the same dimensions', () => {
    const manager = new ZoomManager(vi.fn());
    elem = makeElement(500, 500);
    manager.setContentSize({ height: 100, width: 100 });
    manager.setElement(elem);
    const fitted = manager.getTransform();

    manager.zoomIn();
    expect(manager.getTransform().k).toBeCloseTo(fitted.k * 1.2);

    manager.setContentSize({ height: 100, width: 100 });
    expect(manager.getTransform().k).toBeCloseTo(fitted.k);
    expect(manager.getTransform().x).toBeCloseTo(fitted.x);
    expect(manager.getTransform().y).toBeCloseTo(fitted.y);
  });

  function createView(width: number, height: number) {
    const view = document.createElement('div');
    Object.defineProperty(view, 'clientWidth', { value: width });
    Object.defineProperty(view, 'clientHeight', { value: height });
    return view;
  }

  function openGraph(
    graphSize: { height: number; width: number },
    viewSize: { height: number; width: number },
    fitOptions?: Partial<TZoomFitOptions>
  ) {
    const zoomManager = new ZoomManager(() => {}, fitOptions);
    zoomManager.setElement(createView(viewSize.width, viewSize.height));
    zoomManager.setContentSize(graphSize);
    return zoomManager;
  }

  it('opens a graph as it does without fit options', () => {
    const zoomManager = openGraph({ height: 100, width: 100 }, { height: 500, width: 500 });
    // fitted scale = 0.95 * 500 / 1.5 / 100 = 3.1666...; x = y = (500 - 316.66...) / 2
    const { k, x, y } = zoomManager.getTransform();
    expect(k).toBeCloseTo(3.1667);
    expect(x).toBeCloseTo(91.667);
    expect(y).toBeCloseTo(91.667);

    zoomManager.zoomOut();
    expect(zoomManager.getTransform().k).toBeCloseTo(3.1667);
  });

  it('opens a small graph at the cap and does not zoom out below it', () => {
    const zoomManager = openGraph(
      { height: 100, width: 100 },
      { height: 600, width: 500 },
      { fitDivisor: 1, openingScaleMax: 1, bottomMargin: 100 }
    );
    // x = (500 - 100) / 2; y = (600 - 100 - 100) / 2
    expect(zoomManager.getTransform()).toMatchObject({ k: 1, x: 200, y: 200 });

    zoomManager.zoomOut();
    expect(zoomManager.getTransform().k).toBe(1);
  });

  it('opens a large graph at the floor and zooms out to the fitted scale', () => {
    const zoomManager = openGraph(
      { height: 400, width: 2000 },
      { height: 600, width: 1000 },
      { fitDivisor: 1, openingScaleMin: 0.6, bottomMargin: 100 }
    );
    // fitted scale = 0.95 * 1000 / 2000 = 0.475; y = (600 - 100 - 0.6 * 400) / 2
    expect(zoomManager.getTransform()).toMatchObject({ k: 0.6, x: 0, y: 130 });

    zoomManager.zoomOut();
    expect(zoomManager.getTransform().k).toBeCloseTo(0.48);

    zoomManager.zoomOut();
    expect(zoomManager.getTransform().k).toBeCloseTo(0.475);
  });

  it('shows the whole graph above the bottom margin after zooming out fully from the floor', () => {
    const graphSize = { height: 400, width: 2000 };
    const viewSize = { height: 600, width: 1000 };
    const bottomMargin = 100;
    const zoomManager = openGraph(graphSize, viewSize, { fitDivisor: 1, openingScaleMin: 0.6, bottomMargin });

    // The second step reaches the fitted scale of 0.475, and the third cannot go below it.
    zoomManager.zoomOut();
    zoomManager.zoomOut();
    zoomManager.zoomOut();

    const { k, x, y } = zoomManager.getTransform();
    expect(k).toBeCloseTo(0.475);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + k * graphSize.width).toBeLessThanOrEqual(viewSize.width);
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y + k * graphSize.height).toBeLessThanOrEqual(viewSize.height - bottomMargin);
  });

  it('does not move a graph that opened at the cap on a zoom-out step', () => {
    const zoomManager = openGraph(
      { height: 30, width: 100 },
      { height: 600, width: 1000 },
      { fitDivisor: 1, openingScaleMax: 1, bottomMargin: 96 }
    );
    // x = (1000 - 100) / 2; y = (600 - 96 - 30) / 2
    expect(zoomManager.getTransform()).toMatchObject({ k: 1, x: 450, y: 237 });

    zoomManager.zoomOut();
    expect(zoomManager.getTransform()).toMatchObject({ k: 1, x: 450, y: 237 });
  });

  it('resets the zoom to the opening transform', () => {
    const zoomManager = openGraph(
      { height: 100, width: 100 },
      { height: 600, width: 500 },
      { fitDivisor: 1, openingScaleMax: 1, bottomMargin: 100 }
    );
    zoomManager.zoomIn();
    expect(zoomManager.getTransform().k).toBe(1.2);

    zoomManager.resetZoom();
    expect(zoomManager.getTransform()).toMatchObject({ k: 1, x: 200, y: 200 });
  });

  it('opens a graph that is too wide a padding short of its left edge, and resets the zoom to that position', () => {
    const zoomManager = openGraph(
      { height: 400, width: 2000 },
      { height: 600, width: 1000 },
      { fitDivisor: 1, openingScaleMin: 0.6, bottomMargin: 100, openingPadding: 16 }
    );
    expect(zoomManager.getTransform()).toMatchObject({ k: 0.6, x: 16, y: 130 });

    zoomManager.zoomIn();
    expect(zoomManager.getTransform().k).toBeCloseTo(0.72);

    zoomManager.resetZoom();
    expect(zoomManager.getTransform()).toMatchObject({ k: 0.6, x: 16, y: 130 });
  });

  it('opens a graph that is too tall on its opening point, and resets the zoom to that transform', () => {
    const zoomManager = new ZoomManager(() => {}, { openingScaleMin: 0.6, bottomMargin: 100 });
    zoomManager.setElement(createView(1000, 600));
    zoomManager.setOpeningPoint({ x: 50, y: 1000 });
    zoomManager.setContentSize({ height: 2000, width: 400 });
    // x = (1000 - 0.6 * 400) / 2; y = (600 - 100) / 2 - 0.6 * 1000
    expect(zoomManager.getTransform()).toMatchObject({ k: 0.6, x: 380, y: -350 });

    zoomManager.zoomIn();
    expect(zoomManager.getTransform().k).toBeCloseTo(0.72);

    zoomManager.resetZoom();
    expect(zoomManager.getTransform()).toMatchObject({ k: 0.6, x: 380, y: -350 });
  });
});
