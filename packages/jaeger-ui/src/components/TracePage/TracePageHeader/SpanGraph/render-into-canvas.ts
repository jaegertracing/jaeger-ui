// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import { TNil } from '../../../../types';

// exported for tests
export const DEFAULT_BG_COLOR = '#fff';
export const ITEM_ALPHA = 0.8;
export const MIN_ITEM_HEIGHT = 2;
export const MAX_TOTAL_HEIGHT = 200;
export const MIN_ITEM_WIDTH = 10;
export const MIN_TOTAL_HEIGHT = 60;
export const MAX_ITEM_HEIGHT = 6;

export default function renderIntoCanvas(
  canvas: HTMLCanvasElement,
  items: { valueWidth: number; valueOffset: number; colorKey: string }[],
  totalValueWidth: number,
  getFillColor: (colorKey: string) => [number, number, number],
  backgroundColor: string = DEFAULT_BG_COLOR
) {
  const fillCache: Map<string, string | TNil> = new Map();
  const cHeight =
    items.length < MIN_TOTAL_HEIGHT ? MIN_TOTAL_HEIGHT : Math.min(items.length, MAX_TOTAL_HEIGHT);
  const cWidth = window.innerWidth * 2;

  canvas.width = cWidth;

  canvas.height = cHeight;
  const itemHeight = Math.min(MAX_ITEM_HEIGHT, Math.max(MIN_ITEM_HEIGHT, cHeight / items.length));
  const itemYChange = cHeight / items.length;

  const ctx = canvas.getContext('2d', { alpha: false }) as CanvasRenderingContext2D;
  ctx.fillStyle = backgroundColor;
  ctx.fillRect(0, 0, cWidth, cHeight);
  for (let i = 0; i < items.length; i++) {
    const { valueWidth, valueOffset, colorKey } = items[i];
    const x = totalValueWidth > 0 ? (valueOffset / totalValueWidth) * cWidth : 0;
    let width = totalValueWidth > 0 ? (valueWidth / totalValueWidth) * cWidth : 0;
    if (width < MIN_ITEM_WIDTH) {
      width = MIN_ITEM_WIDTH;
    }
    let fillStyle = fillCache.get(colorKey);
    if (!fillStyle) {
      fillStyle = `rgba(${getFillColor(colorKey).concat(ITEM_ALPHA).join()})`;
      fillCache.set(colorKey, fillStyle);
    }
    ctx.fillStyle = fillStyle;
    ctx.fillRect(x, i * itemYChange, width, itemHeight);
  }
}
