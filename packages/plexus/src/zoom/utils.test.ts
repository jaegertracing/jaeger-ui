// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { zoomIdentity } from 'd3-zoom';
import {
  getScaleExtent,
  getOpeningTransform,
  constrainZoom,
  getZoomStyle,
  getZoomAttr,
  DEFAULT_SCALE_EXTENT,
  DEFAULT_ZOOM_FIT_OPTIONS,
} from './utils';

describe('zoom/utils', () => {
  describe('getScaleExtent', () => {
    it('returns a scale extent based on dimensions', () => {
      const width = 100;
      const height = 100;
      const viewWidth = 500;
      const viewHeight = 500;
      // getFittedScale = Math.max(0.03, Math.min(0.95 * 500 / 1.5 / 100, 0.95 * 500 / 1.5 / 100, 10))
      // 0.95 * 500 / 150 = 475 / 150 = 3.1666...
      const [min, max] = getScaleExtent(width, height, viewWidth, viewHeight, DEFAULT_ZOOM_FIT_OPTIONS);
      expect(min).toBeCloseTo(3.1666);
      expect(max).toBe(10);
    });

    it('caps min scale at SCALE_MIN', () => {
      const width = 10000;
      const height = 10000;
      const viewWidth = 100;
      const viewHeight = 100;
      // getFittedScale = Math.max(0.03, Math.min(0.95 * 100 / 1.5 / 10000, ...))
      // 0.95 * 100 / 15000 = 95 / 15000 = 0.00633...
      // Math.max(0.03, 0.00633) = 0.03
      const [min, max] = getScaleExtent(width, height, viewWidth, viewHeight, DEFAULT_ZOOM_FIT_OPTIONS);
      expect(min).toBe(DEFAULT_SCALE_EXTENT[0]);
      expect(max).toBe(DEFAULT_SCALE_EXTENT[1]);
    });

    it('caps min scale at SCALE_MAX', () => {
      const width = 1;
      const height = 1;
      const viewWidth = 1000;
      const viewHeight = 1000;
      // getFittedScale = Math.max(0.03, Math.min(0.95 * 1000 / 1.5 / 1, ..., 10))
      // 0.95 * 1000 / 1.5 = 950 / 1.5 = 633.33...
      // Math.min(633.33, 633.33, 10) = 10
      const [min, max] = getScaleExtent(width, height, viewWidth, viewHeight, DEFAULT_ZOOM_FIT_OPTIONS);
      expect(min).toBe(DEFAULT_SCALE_EXTENT[1]);
      expect(max).toBe(DEFAULT_SCALE_EXTENT[1]);
    });

    it('fits the graph with the divisor of the options', () => {
      // fitted scale = 0.95 * 500 / 1 / 1000 = 0.475, and 0.3166... with the default divisor of 1.5
      const [min] = getScaleExtent(1000, 1000, 500, 500, { ...DEFAULT_ZOOM_FIT_OPTIONS, fitDivisor: 1 });
      expect(min).toBeCloseTo(0.475);
    });

    it('fits the graph into the height above the bottom margin', () => {
      // fitted scale = 0.95 * (600 - 100) / 1.5 / 1000 = 0.3166..., and 0.38 without the margin
      const [min] = getScaleExtent(1000, 1000, 1000, 600, { ...DEFAULT_ZOOM_FIT_OPTIONS, bottomMargin: 100 });
      expect(min).toBeCloseTo(0.3167);
    });

    it('stops at the opening scale for a graph that opens at the cap', () => {
      // fitted scale = 0.95 * 500 / 1.5 / 100 = 3.1666..., which the cap limits to 1
      const [min, max] = getScaleExtent(100, 100, 500, 500, {
        ...DEFAULT_ZOOM_FIT_OPTIONS,
        openingScaleMax: 1,
      });
      expect(min).toBe(1);
      expect(max).toBe(10);
    });

    it('reaches the fitted scale for a graph that opens at the floor', () => {
      // fitted scale = 0.95 * 500 / 1.5 / 1000 = 0.3166..., which the floor raises to 0.6
      const [min] = getScaleExtent(1000, 1000, 500, 500, {
        ...DEFAULT_ZOOM_FIT_OPTIONS,
        openingScaleMin: 0.6,
      });
      expect(min).toBeCloseTo(0.3167);
    });
  });

  describe('getOpeningTransform', () => {
    it('returns a zoom transform that centers content', () => {
      const width = 100;
      const height = 100;
      const viewWidth = 500;
      const viewHeight = 500;
      // getFittedScale = 3.1666...
      // scaledWidth = 316.66...
      // x = (500 - 316.66...) / 2 = 183.33 / 2 = 91.66...
      const transform = getOpeningTransform(width, height, viewWidth, viewHeight, DEFAULT_ZOOM_FIT_OPTIONS);
      expect(transform.k).toBeCloseTo(3.1666);
      expect(transform.x).toBeCloseTo(91.666);
      expect(transform.y).toBeCloseTo(91.666);
    });

    it('centers a graph that the default options cannot fit at the smallest scale', () => {
      // fitted scale = 0.03, the smallest scale; scaled size = 300; x = y = (100 - 300) / 2
      const transform = getOpeningTransform(10000, 10000, 100, 100, DEFAULT_ZOOM_FIT_OPTIONS);
      expect(transform.k).toBe(0.03);
      expect(transform.x).toBe(-100);
      expect(transform.y).toBe(-100);
    });

    it('opens a small graph at the cap, centered above the bottom margin', () => {
      const fitOptions = { ...DEFAULT_ZOOM_FIT_OPTIONS, openingScaleMax: 1, bottomMargin: 100 };
      // x = (500 - 100) / 2; y = (600 - 100 - 100) / 2
      const transform = getOpeningTransform(100, 100, 500, 600, fitOptions);
      expect(transform.k).toBe(1);
      expect(transform.x).toBe(200);
      expect(transform.y).toBe(200);
    });

    it('opens at the fitted scale between the limits', () => {
      const fitOptions = {
        fitDivisor: 1,
        openingScaleMin: 0.6,
        openingScaleMax: 1,
        bottomMargin: 100,
        openingPadding: 0,
      };
      // fitted scale = min(0.95 * 1000 / 1000, 0.95 * (600 - 100) / 500) = 0.95
      // x = (1000 - 950) / 2; y = (500 - 475) / 2
      const transform = getOpeningTransform(1000, 500, 1000, 600, fitOptions);
      expect(transform.k).toBeCloseTo(0.95);
      expect(transform.x).toBeCloseTo(25);
      expect(transform.y).toBeCloseTo(12.5);
    });

    it('opens at the floor from the left edge of a graph that is too wide', () => {
      const fitOptions = { ...DEFAULT_ZOOM_FIT_OPTIONS, openingScaleMin: 0.6, bottomMargin: 100 };
      // scaled size = 1200 by 240, in a view of 1000 by 500 above the margin; y = (500 - 240) / 2
      const transform = getOpeningTransform(2000, 400, 1000, 600, fitOptions);
      expect(transform.k).toBe(0.6);
      expect(transform.x).toBe(0);
      expect(transform.y).toBe(130);
    });

    it('opens at the floor from the top edge of a graph that is too tall', () => {
      const fitOptions = { ...DEFAULT_ZOOM_FIT_OPTIONS, openingScaleMin: 0.6, bottomMargin: 100 };
      // scaled size = 240 by 1200, in a view of 1000 by 500 above the margin; x = (1000 - 240) / 2
      const transform = getOpeningTransform(400, 2000, 1000, 600, fitOptions);
      expect(transform.k).toBe(0.6);
      expect(transform.x).toBe(380);
      expect(transform.y).toBe(0);
    });

    it('opens a graph that is too wide with the padding between its left edge and the edge of the view', () => {
      const fitOptions = {
        ...DEFAULT_ZOOM_FIT_OPTIONS,
        openingScaleMin: 0.6,
        bottomMargin: 100,
        openingPadding: 16,
      };
      const transform = getOpeningTransform(2000, 400, 1000, 600, fitOptions);
      expect(transform.k).toBe(0.6);
      expect(transform.x).toBe(16);
      // The graph fits on this axis, so it stays centered: y = (500 - 240) / 2
      expect(transform.y).toBe(130);
      expect(constrainZoom(transform, 2000, 400, 1000, 600, fitOptions)).toBe(transform);
    });

    it('opens a graph that is too tall with the padding between its top edge and the edge of the view', () => {
      const fitOptions = {
        ...DEFAULT_ZOOM_FIT_OPTIONS,
        openingScaleMin: 0.6,
        bottomMargin: 100,
        openingPadding: 16,
      };
      const transform = getOpeningTransform(400, 2000, 1000, 600, fitOptions);
      expect(transform.k).toBe(0.6);
      expect(transform.x).toBe(380);
      expect(transform.y).toBe(16);
      expect(constrainZoom(transform, 400, 2000, 1000, 600, fitOptions)).toBe(transform);
    });

    it('centers a graph that fits with less than two paddings to spare', () => {
      const fitOptions = {
        ...DEFAULT_ZOOM_FIT_OPTIONS,
        openingScaleMin: 0.6,
        bottomMargin: 100,
        openingPadding: 16,
      };
      // scaled size = 990 by 480, in a view of 1000 by 500 above the margin
      const transform = getOpeningTransform(1650, 800, 1000, 600, fitOptions);
      expect(transform.k).toBe(0.6);
      expect(transform.x).toBe(5);
      expect(transform.y).toBe(10);
      expect(constrainZoom(transform, 1650, 800, 1000, 600, fitOptions)).toBe(transform);
    });

    it('centers a graph that fits with room for two paddings, with every edge a padding inside the view', () => {
      const openingPadding = 16;
      const fitOptions = {
        ...DEFAULT_ZOOM_FIT_OPTIONS,
        openingScaleMin: 0.6,
        bottomMargin: 100,
        openingPadding,
      };
      // scaled size = 960 by 420, in a view of 1000 by 500 above the margin
      const transform = getOpeningTransform(1600, 700, 1000, 600, fitOptions);
      expect(transform.k).toBe(0.6);
      expect(transform.x).toBe(20);
      expect(transform.y).toBe(40);
      expect(transform.x + 960).toBeLessThanOrEqual(1000 - openingPadding);
      expect(transform.y + 420).toBeLessThanOrEqual(500 - openingPadding);
    });

    it('opens the graph inside a view that is shorter than the bottom margin', () => {
      const fitOptions = { ...DEFAULT_ZOOM_FIT_OPTIONS, fitDivisor: 1, openingScaleMax: 1, bottomMargin: 96 };
      const viewHeight = 50;
      // The view has no height above the margin, so the graph is fitted into the whole view.
      // fitted scale = min(0.95 * 500 / 100, 0.95 * 50 / 100) = 0.475; y = (50 - 47.5) / 2
      const transform = getOpeningTransform(100, 100, 500, viewHeight, fitOptions);
      expect(transform.k).toBeCloseTo(0.475);
      expect(transform.x).toBeCloseTo(226.25);
      expect(transform.y).toBeCloseTo(1.25);
      expect(transform.y + transform.k * 100).toBeLessThanOrEqual(viewHeight);
      expect(constrainZoom(transform, 100, 100, 500, viewHeight, fitOptions)).toBe(transform);
    });

    describe('with an opening point', () => {
      const fitOptions = { ...DEFAULT_ZOOM_FIT_OPTIONS, openingScaleMin: 0.6, bottomMargin: 100 };

      // The graph is 400 by 2000 and its scaled size is 240 by 1200, in a view of 1000 by 500 above the
      // margin. The graph fits on the x axis, where x = (1000 - 240) / 2 whatever the point is.
      it.each([
        {
          name: 'centers the view on a point in the middle of the height',
          point: { x: 50, y: 1000 },
          y: -350,
        },
        { name: 'ends the view at the top edge for a point near that edge', point: { x: 50, y: 100 }, y: 0 },
        {
          name: 'ends the view at the bottom edge for a point near that edge',
          point: { x: 350, y: 1950 },
          y: -700,
        },
      ])('for a graph that is too tall, $name', ({ point, y }) => {
        // y = 500 / 2 - 0.6 * point.y, limited to [500 - 1200, 0]
        const transform = getOpeningTransform(400, 2000, 1000, 600, fitOptions, point);
        expect(transform.k).toBe(0.6);
        expect(transform.x).toBe(380);
        expect(transform.y).toBe(y);
        expect(constrainZoom(transform, 400, 2000, 1000, 600, fitOptions)).toBe(transform);
      });

      // The graph is 2000 by 400 and its scaled size is 1200 by 240. The graph fits on the y axis, where
      // y = (500 - 240) / 2 whatever the point is.
      it.each([
        {
          name: 'centers the view on a point in the middle of the width',
          point: { x: 1000, y: 50 },
          x: -100,
        },
        { name: 'ends the view at the left edge for a point near that edge', point: { x: 100, y: 50 }, x: 0 },
        {
          name: 'ends the view at the right edge for a point near that edge',
          point: { x: 1950, y: 350 },
          x: -200,
        },
      ])('for a graph that is too wide, $name', ({ point, x }) => {
        // x = 1000 / 2 - 0.6 * point.x, limited to [1000 - 1200, 0]
        const transform = getOpeningTransform(2000, 400, 1000, 600, fitOptions, point);
        expect(transform.k).toBe(0.6);
        expect(transform.x).toBe(x);
        expect(transform.y).toBe(130);
        expect(constrainZoom(transform, 2000, 400, 1000, 600, fitOptions)).toBe(transform);
      });

      it.each([
        { name: 'the top edge', point: { x: 50, y: 100 }, y: 16 },
        { name: 'the bottom edge', point: { x: 350, y: 1950 }, y: -716 },
      ])(
        'keeps the padding between $name of a graph that is too tall and the edge of the view',
        ({ point, y }) => {
          const paddedOptions = { ...fitOptions, openingPadding: 16 };
          // y = 500 / 2 - 0.6 * point.y, limited to [500 - 1200 - 16, 16]
          const transform = getOpeningTransform(400, 2000, 1000, 600, paddedOptions, point);
          expect(transform.y).toBe(y);
          expect(constrainZoom(transform, 400, 2000, 1000, 600, paddedOptions)).toBe(transform);
        }
      );

      it('centers a graph that fits at the opening scale, whatever the point is', () => {
        const fittingOptions = {
          fitDivisor: 1,
          openingScaleMin: 0.6,
          openingScaleMax: 1,
          bottomMargin: 100,
          openingPadding: 16,
        };
        // fitted scale = 0.95, so the centered graph has y = (500 - 475) / 2, which is less than the padding
        const transform = getOpeningTransform(1000, 500, 1000, 600, fittingOptions, { x: 900, y: 400 });
        expect(transform.y).toBeCloseTo(12.5);
        expect(transform).toEqual(getOpeningTransform(1000, 500, 1000, 600, fittingOptions));
      });

      describe('for a graph that the floor opens above its fitted scale and that fits in the view', () => {
        const openingPadding = 16;
        const paddedOptions = { ...fitOptions, openingPadding };

        it('centers the graph when it has less than two paddings to spare, whatever the point is', () => {
          // scaled size = 990 by 480, in a view of 1000 by 500 above the margin
          const transform = getOpeningTransform(1650, 800, 1000, 600, paddedOptions, { x: 1650, y: 800 });
          expect(transform.k).toBe(0.6);
          expect(transform.x).toBe(5);
          expect(transform.y).toBe(10);
        });

        it('centers the graph when it has room for two paddings, whatever the point is', () => {
          // scaled size = 960 by 420, in a view of 1000 by 500 above the margin
          const transform = getOpeningTransform(1600, 700, 1000, 600, paddedOptions, { x: 1600, y: 700 });
          expect(transform.x).toBe(20);
          expect(transform.y).toBe(40);
          expect(transform.x + 960).toBeLessThanOrEqual(1000 - openingPadding);
          expect(transform.y + 420).toBeLessThanOrEqual(500 - openingPadding);
        });
      });
    });

    describe('with a graph that is too tall for the smallest scale', () => {
      // The graph is 400 by 100000. Its fitted scale is 0.03, the smallest scale, at which its size is
      // 12 by 3000 in a view of 1000 by 600. The graph fits on the x axis, where x = (1000 - 12) / 2.
      it('centers the view on an opening point', () => {
        const point = { x: 50, y: 30000 };
        const transform = getOpeningTransform(400, 100000, 1000, 600, DEFAULT_ZOOM_FIT_OPTIONS, point);
        expect(transform.k).toBe(0.03);
        expect(transform.x).toBeCloseTo(494);
        // y = 600 / 2 - 0.03 * 30000, within [600 - 3000, 0]. The centered graph has y = -1200.
        expect(transform.y).toBeCloseTo(-600);
        expect(constrainZoom(transform, 400, 100000, 1000, 600, DEFAULT_ZOOM_FIT_OPTIONS)).toBe(transform);
      });
    });
  });

  describe('constrainZoom', () => {
    const width = 100;
    const height = 100;
    const viewWidth = 500;
    const viewHeight = 500;
    // fittedScale = 3.1666...
    // minX = -100 * k + 250
    // maxX = 250

    it('returns the same transform if within bounds', () => {
      const transform = zoomIdentity.translate(100, 100).scale(4);
      const constrained = constrainZoom(
        transform,
        width,
        height,
        viewWidth,
        viewHeight,
        DEFAULT_ZOOM_FIT_OPTIONS
      );
      expect(constrained.x).toBe(transform.x);
      expect(constrained.y).toBe(transform.y);
      expect(constrained.k).toBe(transform.k);
    });

    it('adjusts k if below fitted scale', () => {
      const transform = zoomIdentity.translate(100, 100).scale(1);
      const constrained = constrainZoom(
        transform,
        width,
        height,
        viewWidth,
        viewHeight,
        DEFAULT_ZOOM_FIT_OPTIONS
      );
      expect(constrained.k).toBeCloseTo(3.1666);
    });

    it('adjusts x if out of bounds', () => {
      const k = 4;
      // minX = -100 * 4 + 250 = -150
      // maxX = 250
      const transform = zoomIdentity.translate(300, 100).scale(k);
      const constrained = constrainZoom(
        transform,
        width,
        height,
        viewWidth,
        viewHeight,
        DEFAULT_ZOOM_FIT_OPTIONS
      );
      expect(constrained.x).toBe(250);

      const transform2 = zoomIdentity.translate(-200, 100).scale(k);
      const constrained2 = constrainZoom(
        transform2,
        width,
        height,
        viewWidth,
        viewHeight,
        DEFAULT_ZOOM_FIT_OPTIONS
      );
      expect(constrained2.x).toBe(-150);
    });

    it('adjusts y if out of bounds', () => {
      const k = 4;
      // minY = -100 * 4 + 250 = -150
      // maxY = 250
      const transform = zoomIdentity.translate(100, 300).scale(k);
      const constrained = constrainZoom(
        transform,
        width,
        height,
        viewWidth,
        viewHeight,
        DEFAULT_ZOOM_FIT_OPTIONS
      );
      expect(constrained.y).toBe(250);

      const transform2 = zoomIdentity.translate(100, -200).scale(k);
      const constrained2 = constrainZoom(
        transform2,
        width,
        height,
        viewWidth,
        viewHeight,
        DEFAULT_ZOOM_FIT_OPTIONS
      );
      expect(constrained2.y).toBe(-150);
    });

    it('keeps k at the cap or above for a graph that opens at the cap', () => {
      const fitOptions = { ...DEFAULT_ZOOM_FIT_OPTIONS, openingScaleMax: 1 };
      const transform = zoomIdentity.translate(100, 100).scale(0.8);
      const constrained = constrainZoom(transform, width, height, viewWidth, viewHeight, fitOptions);
      expect(constrained.k).toBe(1);
    });

    it('lets k go below the floor, down to the fitted scale', () => {
      const fitOptions = { ...DEFAULT_ZOOM_FIT_OPTIONS, openingScaleMin: 0.6 };
      // fitted scale = 0.95 * 500 / 1.5 / 1000 = 0.3166...
      const transformBelowFloor = zoomIdentity.translate(100, 100).scale(0.5);
      expect(constrainZoom(transformBelowFloor, 1000, 1000, viewWidth, viewHeight, fitOptions)).toBe(
        transformBelowFloor
      );

      const transformBelowFittedScale = zoomIdentity.translate(100, 100).scale(0.1);
      const constrained = constrainZoom(
        transformBelowFittedScale,
        1000,
        1000,
        viewWidth,
        viewHeight,
        fitOptions
      );
      expect(constrained.k).toBeCloseTo(0.3167);
    });

    it('centers the fitted graph above the bottom margin when a graph that opens at the floor is zoomed out fully', () => {
      const fitOptions = { ...DEFAULT_ZOOM_FIT_OPTIONS, openingScaleMin: 0.6, bottomMargin: 100 };
      // fitted scale = 0.95 * 500 / 1.5 / 1000 = 0.3166...; scaled size = 316.66... by 63.33...
      // x = (500 - 316.66...) / 2; y = (500 - 100 - 63.33...) / 2
      const transform = zoomIdentity.translate(-100, 300).scale(0.1);
      const constrained = constrainZoom(transform, 1000, 200, viewWidth, viewHeight, fitOptions);
      expect(constrained.k).toBeCloseTo(0.3167);
      expect(constrained.x).toBeCloseTo(91.667);
      expect(constrained.y).toBeCloseTo(168.333);
    });

    it('lets the user pan a graph that is too wide for the smallest scale', () => {
      const fitOptions = {
        ...DEFAULT_ZOOM_FIT_OPTIONS,
        fitDivisor: 1,
        openingScaleMin: 0.6,
        bottomMargin: 100,
      };
      // fitted scale = 0.95 * 1000 / 40000 = 0.02375, which the smallest scale raises to 0.03
      // scaled size = 1200 by 12, in a view of 1000 by 500 above the margin
      // minX = -1200 + 1000 / 2 = -700; maxX = 1000 / 2 = 500; y = (500 - 12) / 2
      const transformAtLeftEdge = zoomIdentity.translate(0, 0).scale(0.03);
      const constrainedAtLeftEdge = constrainZoom(transformAtLeftEdge, 40000, 400, 1000, 600, fitOptions);
      expect(constrainedAtLeftEdge.k).toBe(0.03);
      expect(constrainedAtLeftEdge.x).toBe(0);
      expect(constrainedAtLeftEdge.y).toBe(244);

      const transformAtRightEdge = zoomIdentity.translate(-200, 0).scale(0.03);
      const constrainedAtRightEdge = constrainZoom(transformAtRightEdge, 40000, 400, 1000, 600, fitOptions);
      expect(constrainedAtRightEdge.x).toBe(-200);
      expect(constrainedAtRightEdge.y).toBe(244);
    });

    it('limits y to the center of the view above the bottom margin', () => {
      const fitOptions = { ...DEFAULT_ZOOM_FIT_OPTIONS, bottomMargin: 100 };
      const k = 4;
      // minY = -100 * 4 + (500 - 100) / 2 = -200
      // maxY = (500 - 100) / 2 = 200
      const transform = zoomIdentity.translate(100, 300).scale(k);
      expect(constrainZoom(transform, width, height, viewWidth, viewHeight, fitOptions).y).toBe(200);

      const transform2 = zoomIdentity.translate(100, -300).scale(k);
      expect(constrainZoom(transform2, width, height, viewWidth, viewHeight, fitOptions).y).toBe(-200);
    });
  });

  describe('getZoomStyle', () => {
    it('returns CSS properties for identity transform', () => {
      expect(getZoomStyle(zoomIdentity)).toEqual({
        transform: 'translate(0px, 0px) scale(1)',
        transformOrigin: '0 0',
      });
    });

    it('returns CSS properties for a valid transform', () => {
      const transform = zoomIdentity.translate(10.5, 20.8).scale(2.5);
      expect(getZoomStyle(transform)).toEqual({
        transform: 'translate(11px, 21px) scale(2.5)',
        transformOrigin: '0 0',
      });
    });
  });

  describe('getZoomAttr', () => {
    it('returns attr string for identity transform', () => {
      expect(getZoomAttr(zoomIdentity)).toBe('translate(0,0) scale(1)');
    });

    it('returns attr string for a valid transform', () => {
      const transform = zoomIdentity.translate(10.5, 20.8).scale(2.5);
      expect(getZoomAttr(transform)).toBe('translate(11,21) scale(2.5)');
    });
  });

  describe('DEFAULT_SCALE_EXTENT', () => {
    it('is an array of [0.03, 10]', () => {
      expect(DEFAULT_SCALE_EXTENT).toEqual([0.03, 10]);
    });
  });
});
