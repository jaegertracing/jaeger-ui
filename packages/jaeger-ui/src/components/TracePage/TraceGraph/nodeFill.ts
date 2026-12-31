// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { EColorBy } from './options';
import colorGenerator from '../../../utils/color-generator';

// A node that takes this share of the trace duration, or more, has the full color in the "Time" coloring.
const FULL_COLOR_PERCENT_OF_TRACE = 20;

// nodeFill returns the CSS background of a node. `timeColor` is the CSS color that the node has at full
// opacity in the "Time" and "Self time" colorings.
export function nodeFill(
  colorBy: EColorBy,
  service: string,
  percentOfTrace: number,
  percentSelfTime: number,
  timeColor: string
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
      // The service color stays a token reference, so that it follows a theme change: a memoized node does
      // not re-render when the theme changes.
      return `color-mix(in srgb, ${colorGenerator.getColorByKey(service)} 80%, transparent)`;
  }
  // The browser drops a color-mix() whose share is outside 0% to 100%, which leaves the node without a fill.
  const share = Math.min(Math.max(opacity, 0), 1) * 100;
  return `color-mix(in srgb, ${timeColor} ${share}%, transparent)`;
}
