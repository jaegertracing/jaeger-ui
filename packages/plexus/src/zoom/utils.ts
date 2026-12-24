// Copyright (c) 2019 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import { zoomIdentity, ZoomTransform } from 'd3-zoom';

const SCALE_MAX = 10;
const SCALE_MIN = 0.03;
const SCALE_MARGIN = 0.05;

export const DEFAULT_SCALE_EXTENT: [typeof SCALE_MIN, typeof SCALE_MAX] = [SCALE_MIN, SCALE_MAX];

// How a graph is fitted into the view when it opens and when the user resets the zoom, and how far the
// user can zoom out and pan.
export type TZoomFitOptions = {
  // The fitted graph is the largest that fits in the view above `bottomMargin`, less a margin, with the
  // width and the height each divided by fitDivisor.
  fitDivisor: number;
  // The opening scale is the fitted scale limited to [openingScaleMin, openingScaleMax].
  openingScaleMin: number;
  openingScaleMax: number;
  // Height in px of a margin at the bottom of the view. A graph that, at its current scale, is not taller
  // than the view above the margin is outside the margin in two cases: when the graph opens, and when a
  // graph that opens above its fitted scale is zoomed out to its smallest scale. Panning can move the
  // graph into the margin: the pan limits keep a part of the graph over the center of the view above the
  // margin. The margin applies only to a view that is taller than the margin.
  bottomMargin: number;
  // Distance in px between the edge of the view and an edge of the graph that the view opens at, on an
  // axis on which the graph is not centered. A graph that opens above its fitted scale, or that has an
  // opening point, is not centered on an axis on which it is longer than the view. Without it a node at
  // that edge of the graph opens on the edge of the view, which clips the outer half of its border.
  openingPadding: number;
};

// A point of the graph, in graph coordinates, that is in view when a graph that does not fit at its
// opening scale opens.
export type TOpeningPoint = { x: number; y: number };

export const DEFAULT_ZOOM_FIT_OPTIONS: TZoomFitOptions = {
  fitDivisor: 1.5,
  openingScaleMin: SCALE_MIN,
  openingScaleMax: SCALE_MAX,
  bottomMargin: 0,
  openingPadding: 0,
};

function boundValue(min: number, max: number, value: number) {
  if (value < min) {
    return min;
  }
  return value > max ? max : value;
}

// The height of the view that the graph is fitted into and centered in. A view that is not taller than
// the bottom margin has no height above it, and a graph placed there would be outside the view, so the
// margin is ignored for such a view.
function getFitHeight(viewHeight: number, fitOptions: TZoomFitOptions) {
  const { bottomMargin } = fitOptions;
  return viewHeight > bottomMargin ? viewHeight - bottomMargin : viewHeight;
}

// The scale at which the whole graph is in view, or the smallest scale that Plexus allows when the graph
// does not fit at that scale.
function getFittedScale(
  width: number,
  height: number,
  viewWidth: number,
  viewHeight: number,
  fitOptions: TZoomFitOptions
) {
  const { fitDivisor } = fitOptions;
  return Math.max(
    SCALE_MIN,
    Math.min(
      ((1 - SCALE_MARGIN) * viewWidth) / fitDivisor / width,
      ((1 - SCALE_MARGIN) * getFitHeight(viewHeight, fitOptions)) / fitDivisor / height,
      SCALE_MAX
    )
  );
}

// The scale at which the graph opens: the fitted scale within the limits of the options.
function getOpeningScale(
  width: number,
  height: number,
  viewWidth: number,
  viewHeight: number,
  fitOptions: TZoomFitOptions
) {
  const fittedScale = getFittedScale(width, height, viewWidth, viewHeight, fitOptions);
  return boundValue(fitOptions.openingScaleMin, fitOptions.openingScaleMax, fittedScale);
}

function opensAboveFittedScale(
  width: number,
  height: number,
  viewWidth: number,
  viewHeight: number,
  fitOptions: TZoomFitOptions
) {
  return (
    getOpeningScale(width, height, viewWidth, viewHeight, fitOptions) >
    getFittedScale(width, height, viewWidth, viewHeight, fitOptions)
  );
}

// The smallest scale the user can reach is the smaller of the fitted and the opening scale. A graph that
// opens above its fitted scale can be zoomed out to its fitted scale, which shows the whole graph unless
// the graph does not fit at the smallest scale that Plexus allows. A graph that opens below its fitted
// scale cannot be zoomed out further than it opens.
export function getScaleExtent(
  width: number,
  height: number,
  viewWidth: number,
  viewHeight: number,
  fitOptions: TZoomFitOptions
): [number, number] {
  const scaleMin = Math.min(
    getFittedScale(width, height, viewWidth, viewHeight, fitOptions),
    getOpeningScale(width, height, viewWidth, viewHeight, fitOptions)
  );
  return [scaleMin, SCALE_MAX];
}

// The transform that centers the graph, at the given scale, in the view above the bottom margin.
function getCenteredTransform(
  scale: number,
  width: number,
  height: number,
  viewWidth: number,
  viewHeight: number,
  fitOptions: TZoomFitOptions
) {
  const x = (viewWidth - scale * width) / 2;
  const y = (getFitHeight(viewHeight, fitOptions) - scale * height) / 2;
  return zoomIdentity.translate(x, y).scale(scale);
}

// The translation on one axis on which the graph is not centered. It puts the opening coordinate at the
// center of the view, and stops where the view would show more than the opening padding beyond an end of
// the graph. Without an opening coordinate, the view starts the opening padding before the start of the
// graph.
function getOversizedAxisTranslation(
  scale: number,
  graphLength: number,
  viewLength: number,
  openingPadding: number,
  openingCoordinate: number | undefined
) {
  if (openingCoordinate === undefined) {
    return openingPadding;
  }
  return boundValue(
    viewLength - scale * graphLength - openingPadding,
    openingPadding,
    viewLength / 2 - scale * openingCoordinate
  );
}

// Without an opening point, a graph that does not open above its fitted scale keeps the centered position
// that it had before the opening point existed, so that the views that name no vertex do not change.
// Any other graph is centered on an axis on which it fits in the view, and is placed by
// getOversizedAxisTranslation() on an axis on which it is longer than the view.
export function getOpeningTransform(
  width: number,
  height: number,
  viewWidth: number,
  viewHeight: number,
  fitOptions: TZoomFitOptions,
  openingPoint?: TOpeningPoint
) {
  const scale = getOpeningScale(width, height, viewWidth, viewHeight, fitOptions);
  const centeredTransform = getCenteredTransform(scale, width, height, viewWidth, viewHeight, fitOptions);
  if (!openingPoint && !opensAboveFittedScale(width, height, viewWidth, viewHeight, fitOptions)) {
    return centeredTransform;
  }
  const { openingPadding } = fitOptions;
  const fitHeight = getFitHeight(viewHeight, fitOptions);
  const x =
    scale * width > viewWidth
      ? getOversizedAxisTranslation(scale, width, viewWidth, openingPadding, openingPoint?.x)
      : centeredTransform.x;
  const y =
    scale * height > fitHeight
      ? getOversizedAxisTranslation(scale, height, fitHeight, openingPadding, openingPoint?.y)
      : centeredTransform.y;
  return zoomIdentity.translate(x, y).scale(scale);
}

export function constrainZoom(
  transform: ZoomTransform,
  width: number,
  height: number,
  viewWidth: number,
  viewHeight: number,
  fitOptions: TZoomFitOptions
) {
  const { k: tk, x: tx, y: ty } = transform;
  const [scaleMin] = getScaleExtent(width, height, viewWidth, viewHeight, fitOptions);
  const k = Math.max(tk, scaleMin);
  const fitHeight = getFitHeight(viewHeight, fitOptions);
  // The limits keep a part of the graph over the center of the view above the bottom margin. A graph
  // that is centered there is within these limits whatever its size, so a zoom step that leaves its
  // scale unchanged does not move it.
  let x = boundValue(-width * k + viewWidth * 0.5, viewWidth * 0.5, tx);
  let y = boundValue(-height * k + fitHeight * 0.5, fitHeight * 0.5, ty);
  if (k === scaleMin && opensAboveFittedScale(width, height, viewWidth, viewHeight, fitOptions)) {
    // A zoom step keeps the point at the center of the view in place, so when the view shows the top or
    // the left edge of the graph on an axis on which the graph does not fit, the graph would reach its
    // smallest scale with a part outside the view. The graph is centered instead on each axis on which
    // it fits at the smallest scale. On an axis on which it does not fit even then, the pan limits
    // apply, so that the user can reach both ends of the graph.
    const centeredTransform = getCenteredTransform(k, width, height, viewWidth, viewHeight, fitOptions);
    if (k * width <= viewWidth) {
      x = centeredTransform.x;
    }
    if (k * height <= fitHeight) {
      y = centeredTransform.y;
    }
  }
  if (k !== tk || x !== tx || y !== ty) {
    return zoomIdentity.translate(x, y).scale(k);
  }
  return transform;
}

export function getZoomStyle(transform: ZoomTransform): React.CSSProperties {
  const { x, y, k } = transform;
  return {
    transform: `translate(${x.toFixed()}px, ${y.toFixed()}px) scale(${k})`,
    transformOrigin: '0 0',
  };
}

export function getZoomAttr(transform: ZoomTransform): string {
  const { x, y, k } = transform;
  return `translate(${x.toFixed()},${y.toFixed()}) scale(${k})`;
}
