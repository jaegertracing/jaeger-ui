// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { render } from '@testing-library/react';
import { vi } from 'vitest';

import SpanGraph from './index';
import { ITEM_ALPHA, MIN_ITEM_WIDTH } from './render-into-canvas';
import { specToTrace } from '../../../../model/test/materializer-otlp';
import colorGenerator from '../../../../utils/color-generator';

describe('<SpanGraph> zero-duration traces', () => {
  const originalGetContext = HTMLCanvasElement.prototype.getContext;

  afterEach(() => {
    HTMLCanvasElement.prototype.getContext = originalGetContext;
    vi.restoreAllMocks();
  });

  it('draws visible finite bars with service colors when trace.duration is 0', () => {
    const trace = specToTrace({
      traceID: '00000000000000000000000000000001',
      serviceName: 'frontend',
      spans: [
        {
          spanID: '0000000000000001',
          name: 'GET /health',
          startTime: 1_700_000_000_000_000,
          duration: 0,
        },
        {
          spanID: '0000000000000002',
          name: 'cache.get',
          parentSpanID: '0000000000000001',
          serviceName: 'cache-svc',
          startTime: 1_700_000_000_000_000,
          duration: 0,
        },
      ],
    });
    expect(trace.duration).toBe(0);

    const fillRectCalls: Array<{
      fillStyle: string;
      x: number;
      y: number;
      width: number;
      height: number;
    }> = [];
    const ctx = {
      fillStyle: '',
      fillRect(x: number, y: number, width: number, height: number) {
        fillRectCalls.push({ fillStyle: this.fillStyle, x, y, width, height });
      },
    };
    HTMLCanvasElement.prototype.getContext = vi.fn(
      () => ctx
    ) as unknown as typeof HTMLCanvasElement.prototype.getContext;

    vi.spyOn(colorGenerator, 'getRgbColorByKey').mockImplementation((service: string) =>
      service === 'frontend' ? [10, 20, 30] : [40, 50, 60]
    );

    render(
      <SpanGraph
        trace={trace}
        viewRange={{ time: { current: [0, 1] } }}
        updateViewRangeTime={vi.fn()}
        updateNextViewRangeTime={vi.fn()}
      />
    );

    // First draw call fills the background; the remaining two draw the spans.
    expect(fillRectCalls).toHaveLength(3);
    const [firstBar, secondBar] = fillRectCalls.slice(1);

    for (const bar of [firstBar, secondBar]) {
      expect(Number.isFinite(bar.x)).toBe(true);
      expect(Number.isFinite(bar.y)).toBe(true);
      expect(Number.isFinite(bar.width)).toBe(true);
      expect(Number.isFinite(bar.height)).toBe(true);
      expect(bar.x).toBe(0);
      expect(bar.width).toBe(MIN_ITEM_WIDTH);
    }

    expect(firstBar.fillStyle).toBe(`rgba(10,20,30,${ITEM_ALPHA})`);
    expect(secondBar.fillStyle).toBe(`rgba(40,50,60,${ITEM_ALPHA})`);
  });
});
