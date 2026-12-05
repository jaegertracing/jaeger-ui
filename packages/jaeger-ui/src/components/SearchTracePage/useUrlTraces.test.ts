// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

const { useTracesMock } = vi.hoisted(() => ({
  useTracesMock: vi.fn((_traceIDs: string[]) => new Map()),
}));

vi.mock('../../hooks/useTraceLoading', () => ({
  useTraces: (traceIDs: string[]) => useTracesMock(traceIDs),
}));

import { renderHook } from '@testing-library/react';

import { traceIDsFromUrlState, useUrlTraces } from './useUrlTraces';
import { fetchedState } from '../../constants';
import type { FetchedTrace } from '../../types';
import type { IOtelTrace } from '../../types/otel';
import type { Microseconds } from '../../types/units';

const us = (n: number) => n as Microseconds;

function makeTrace(traceID: string): IOtelTrace {
  return {
    traceID,
    spans: [],
    duration: us(500),
    startTime: us(1000),
    endTime: us(1500),
    traceName: `svc / op-${traceID}`,
    tracePageTitle: `svc: op-${traceID}`,
    traceEmoji: '',
    services: [],
    spanMap: new Map(),
    rootSpans: [],
    orphanSpanCount: 0,
    isGenAITrace: false,
    hasErrors: () => false,
  };
}

const fetchedTraces = (entries: [string, FetchedTrace][]) => new Map(entries);

describe('traceIDsFromUrlState', () => {
  it('returns an empty list when the URL names no trace', () => {
    expect(traceIDsFromUrlState(null)).toEqual([]);
    expect(traceIDsFromUrlState({})).toEqual([]);
  });

  it('accepts both the array and the single-value form of the param', () => {
    expect(traceIDsFromUrlState({ traceID: ['a', 'b'] })).toEqual(['a', 'b']);
    expect(traceIDsFromUrlState({ traceID: 'a' })).toEqual(['a']);
  });

  it('deduplicates ids and drops empty ones, keeping URL order', () => {
    expect(traceIDsFromUrlState({ traceID: ['b', 'a', 'b', ''] })).toEqual(['b', 'a']);
  });
});

describe('useUrlTraces', () => {
  beforeEach(() => {
    useTracesMock.mockReset();
    useTracesMock.mockReturnValue(new Map());
  });

  it('asks for exactly the ids it is given', () => {
    renderHook(() => useUrlTraces(['a', 'b']));
    expect(useTracesMock).toHaveBeenCalledWith(['a', 'b']);
  });

  it('summarises the traces that loaded', () => {
    useTracesMock.mockReturnValue(
      fetchedTraces([['a', { id: 'a', state: fetchedState.DONE, data: makeTrace('a') }]])
    );
    const { result } = renderHook(() => useUrlTraces(['a']));
    expect(result.current.errors).toEqual([]);
    expect(result.current.loading).toBe(false);
    expect(result.current.summaries).toHaveLength(1);
    expect(result.current.summaries[0]).toMatchObject({ traceID: 'a', traceName: 'svc / op-a' });
  });

  it('reports an id that could not be loaded instead of dropping it', () => {
    const error = new Error('Failed to fetch trace b: 404 Not Found');
    useTracesMock.mockReturnValue(
      fetchedTraces([
        ['a', { id: 'a', state: fetchedState.DONE, data: makeTrace('a') }],
        ['b', { id: 'b', state: fetchedState.ERROR, error }],
      ])
    );
    const { result } = renderHook(() => useUrlTraces(['a', 'b']));
    expect(result.current.summaries.map(s => s.traceID)).toEqual(['a']);
    expect(result.current.errors).toEqual([
      { traceID: 'b', error: { message: 'Failed to fetch trace b: 404 Not Found' } },
    ]);
    expect(result.current.loading).toBe(false);
  });

  it('is loading while an id is still in flight, and while its query has not reported', () => {
    useTracesMock.mockReturnValue(fetchedTraces([['a', { id: 'a', state: fetchedState.LOADING }]]));
    expect(renderHook(() => useUrlTraces(['a'])).result.current.loading).toBe(true);

    useTracesMock.mockReturnValue(fetchedTraces([['a', { id: 'a' }]]));
    expect(renderHook(() => useUrlTraces(['a'])).result.current.loading).toBe(true);

    useTracesMock.mockReturnValue(new Map());
    expect(renderHook(() => useUrlTraces(['a'])).result.current.loading).toBe(true);
  });

  it('reports nothing when the URL names no trace', () => {
    const { result } = renderHook(() => useUrlTraces([]));
    expect(result.current).toEqual({ summaries: [], errors: [], loading: false });
  });
});
