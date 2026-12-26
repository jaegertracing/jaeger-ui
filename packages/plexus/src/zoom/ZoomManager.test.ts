// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { zoomIdentity } from 'd3-zoom';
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
});
