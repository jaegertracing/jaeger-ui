// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { TZoomFitOptions } from './utils';
import ZoomManager from './ZoomManager';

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

describe('ZoomManager', () => {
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
