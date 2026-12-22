// Copyright (c) 2019 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import { zoomIdentity, ZoomTransform } from 'd3-zoom';

const SCALE_MAX = 10;
const SCALE_MIN = 0.03;
const SCALE_MARGIN = 0.05;

export const DEFAULT_SCALE_EXTENT: [typeof SCALE_MIN, typeof SCALE_MAX] = [SCALE_MIN, SCALE_MAX];

// How a graph is fitted into the view when it opens and when the user resets the zoom.
export type TZoomFitOptions = {
  // The fitted graph takes 95% of the width of the view, and of its height above `bottomMargin`, divided
  // by fitDivisor.
  fitDivisor: number;
  // The opening scale is the fitted scale limited to [openingScaleMin, openingScaleMax].
  openingScaleMin: number;
  openingScaleMax: number;
  // Height in px at the bottom of the view that the fitted graph is kept out of.
  bottomMargin: number;
};

export const DEFAULT_ZOOM_FIT_OPTIONS: TZoomFitOptions = {
  fitDivisor: 1.5,
  openingScaleMin: SCALE_MIN,
  openingScaleMax: SCALE_MAX,
  bottomMargin: 0,
};

function boundValue(min: number, max: number, value: number) {
  if (value < min) {
    return min;
  }
  return value > max ? max : value;
}

// The scale at which the whole graph is in view.
function getFittedScale(
  width: number,
  height: number,
  viewWidth: number,
  viewHeight: number,
  fitOptions: TZoomFitOptions
) {
  const { fitDivisor, bottomMargin } = fitOptions;
  return Math.max(
    SCALE_MIN,
    Math.min(
      ((1 - SCALE_MARGIN) * viewWidth) / fitDivisor / width,
      ((1 - SCALE_MARGIN) * (viewHeight - bottomMargin)) / fitDivisor / height,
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

// The smallest scale the user can reach is the smaller of the fitted and the opening scale. A graph that
// opens above its fitted scale can be zoomed out to the whole graph, and a graph that opens below it
// cannot be zoomed out further than it opens.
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
  const y = (viewHeight - fitOptions.bottomMargin - scale * height) / 2;
  return zoomIdentity.translate(x, y).scale(scale);
}

// The opening transform. The graph is centered in the view above the bottom margin. When the opening
// scale is above the fitted scale, the graph starts at its top or left edge on an axis on which it does
// not fit.
export function getOpeningTransform(
  width: number,
  height: number,
  viewWidth: number,
  viewHeight: number,
  fitOptions: TZoomFitOptions
) {
  const fittedScale = getFittedScale(width, height, viewWidth, viewHeight, fitOptions);
  const scale = getOpeningScale(width, height, viewWidth, viewHeight, fitOptions);
  const centered = getCenteredTransform(scale, width, height, viewWidth, viewHeight, fitOptions);
  const opensAboveFittedScale = scale > fittedScale;
  if (!opensAboveFittedScale) {
    return centered;
  }
  const x = scale * width > viewWidth ? 0 : centered.x;
  const y = scale * height > viewHeight - fitOptions.bottomMargin ? 0 : centered.y;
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
  const opensAboveFittedScale = getOpeningScale(width, height, viewWidth, viewHeight, fitOptions) > scaleMin;
  let x: number;
  let y: number;
  if (opensAboveFittedScale && k === scaleMin) {
    // A zoom step keeps the point at the center of the view in place, so a graph that opened at its top
    // or left edge would reach its fitted scale with a part outside the view. The fitted graph is
    // centered instead, so that the smallest scale shows the whole graph.
    ({ x, y } = getCenteredTransform(k, width, height, viewWidth, viewHeight, fitOptions));
  } else {
    // The graph covers the center of the view above the bottom margin. A graph that is centered there
    // is within these limits whatever its size, so a zoom step that leaves its scale unchanged does
    // not move it.
    const fitHeight = viewHeight - fitOptions.bottomMargin;
    x = boundValue(-width * k + viewWidth * 0.5, viewWidth * 0.5, tx);
    y = boundValue(-height * k + fitHeight * 0.5, fitHeight * 0.5, ty);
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
