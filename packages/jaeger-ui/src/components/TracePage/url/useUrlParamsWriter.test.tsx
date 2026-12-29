// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React, { type PropsWithChildren } from 'react';
import { act, renderHook } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { useUrlParamsWriter } from './useUrlParamsWriter';

describe('useUrlParamsWriter', () => {
  it('replaces the history entry and keeps the path, the other parameters, the hash and the router state', () => {
    const { result } = renderHook(
      () => {
        const location = useLocation();
        return {
          writeUrlParams: useUrlParamsWriter(location),
          navigationType: useNavigationType(),
          location,
        };
      },
      {
        wrapper: ({ children }: PropsWithChildren) => (
          <MemoryRouter
            initialEntries={[
              { pathname: '/trace/one', search: '?timeline=on', hash: '#span', state: { from: 'search' } },
            ]}
          >
            {children}
          </MemoryRouter>
        ),
      }
    );

    act(() => result.current.writeUrlParams({ graphColor: 'time' }));

    expect(result.current.navigationType).toBe('REPLACE');
    expect(result.current.location).toMatchObject({
      pathname: '/trace/one',
      search: '?timeline=on&graphColor=time',
      hash: '#span',
      state: { from: 'search' },
    });
  });

  describe('when the page has not rendered the previous URL change', () => {
    function renderTwoWriters() {
      return renderHook(
        () => {
          const location = useLocation();
          return {
            writeGraphParams: useUrlParamsWriter(location),
            writeLayoutParams: useUrlParamsWriter(location),
            navigate: useNavigate(),
            location,
          };
        },
        {
          wrapper: ({ children }: PropsWithChildren) => (
            <MemoryRouter initialEntries={['/trace/one']}>{children}</MemoryRouter>
          ),
        }
      );
    }

    it('keeps the parameters that another writer set', () => {
      const { result } = renderTwoWriters();

      act(() => {
        result.current.writeGraphParams({ graphColor: 'time' });
        result.current.writeLayoutParams({ timeline: 'off' });
      });

      expect(result.current.location.search).toBe('?graphColor=time&timeline=off');
    });

    it('does not carry parameters to the page that the user opens next', () => {
      const { result } = renderTwoWriters();

      act(() => {
        result.current.writeGraphParams({ graphColor: 'time' });
        result.current.navigate('/trace/two');
      });
      act(() => result.current.writeLayoutParams({ timeline: 'off' }));

      expect(result.current.location).toMatchObject({ pathname: '/trace/two', search: '?timeline=off' });
    });
  });
});
