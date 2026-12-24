// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { EColorBy } from './options';
import colorGenerator from '../../../utils/color-generator';

// A node that takes this share of the trace duration, or more, has the full color in the "Time" coloring.
const FULL_COLOR_PERCENT_OF_TRACE = 20;

// The CSS color that a node has in the "Time" and "Self time" colorings, at an opacity from 0 to 1.
export type TColorAtOpacity = (opacity: number) => string;

// colorOfToken returns the color of a design token as a reference to the token, because a node is
// memoized on props that do not include the theme, and a resolved color would survive a change of theme.
export function colorOfToken(token: string): TColorAtOpacity {
  return opacity => `color-mix(in srgb, var(${token}) ${opacity * 100}%, transparent)`;
}

// nodeFill returns the CSS background of a node. The Span level and the other levels differ in
// `timeColorAtOpacity`, the color of the "Time" and "Self time" colorings.
export function nodeFill(
  colorBy: EColorBy,
  service: string,
  percentOfTrace: number,
  percentSelfTime: number,
  timeColorAtOpacity: TColorAtOpacity
): string {
  let opacity: number;
  switch (colorBy) {
    case EColorBy.Time:
      opacity = percentOfTrace / FULL_COLOR_PERCENT_OF_TRACE;
      break;
    case EColorBy.SelfTime:
      opacity = percentSelfTime / 100;
      break;
    default:
      // The service color is a reference to a token for the reason that colorOfToken gives.
      return `color-mix(in srgb, ${colorGenerator.getColorByKey(service)} 80%, transparent)`;
  }
  // The browser drops a color-mix() whose share is outside 0% to 100%, which leaves the node without a fill.
  return timeColorAtOpacity(Math.min(Math.max(opacity, 0), 1));
}
