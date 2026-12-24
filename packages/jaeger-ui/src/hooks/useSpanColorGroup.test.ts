// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { renderHook } from '@testing-library/react';

import { useSpanColorGroup } from './useSpanColorGroup';
import { getSpanColorGroupFn } from '../utils/span-color-group';

const mockUseConfig = vi.hoisted(() => vi.fn());

vi.mock('./useConfig', () => ({
  useConfig: mockUseConfig,
}));

describe('useSpanColorGroup', () => {
  it('returns the service-name function when traceTimeline.defaultSpanColorGroup is not set', () => {
    mockUseConfig.mockReturnValue({});
    const { result } = renderHook(() => useSpanColorGroup());
    expect(result.current).toBe(getSpanColorGroupFn('service-name'));
  });

  it('returns the function of the configured preset', () => {
    mockUseConfig.mockReturnValue({ traceTimeline: { defaultSpanColorGroup: 'otel-service-instance' } });
    const { result } = renderHook(() => useSpanColorGroup());
    expect(result.current).toBe(getSpanColorGroupFn('otel-service-instance'));
  });
});
