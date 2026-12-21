// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import copy from 'copy-to-clipboard';

vi.mock('copy-to-clipboard');

import SpanTitle from './SpanTitle';
import { specToTrace } from '../../../model/test/materializer-otlp';
import { IOtelSpan } from '../../../types/otel';

// A root with one child, and a span whose parent is not in the trace.
const traceSpec = {
  traceID: 'abcdef0123456789abcdef0123456789',
  serviceName: 'frontend',
  spans: [
    { spanID: '1111111111111111', name: 'POST /checkout', startTime: 0, duration: 3000 },
    {
      spanID: '2222222222222222',
      parentSpanID: '1111111111111111',
      serviceName: 'orders',
      name: 'create order',
      startTime: 10,
      duration: 2000,
    },
    {
      spanID: '3333333333333333',
      parentSpanID: '9999999999999999',
      serviceName: 'database',
      name: 'INSERT orders',
      startTime: 20,
      duration: 1000,
    },
  ],
};

const NO_SPAN_IDS: ReadonlySet<string> = new Set();

describe('<SpanTitle>', () => {
  let root: IOtelSpan;
  let child: IOtelSpan;
  let orphan: IOtelSpan;
  const focusSpan = vi.fn();

  beforeEach(() => {
    const { spanMap } = specToTrace(traceSpec);
    root = spanMap.get('1111111111111111')!;
    child = spanMap.get('2222222222222222')!;
    orphan = spanMap.get('3333333333333333')!;
    focusSpan.mockReset();
  });

  it('shows "Root:" and no ancestors button for a span without a parent', () => {
    render(<SpanTitle span={root} focusSpan={focusSpan} filteredOutSpanIDs={NO_SPAN_IDS} />);

    const heading = screen.getByRole('heading');
    expect(heading).toHaveTextContent('Root:');
    expect(heading).not.toHaveTextContent('Span:');
    expect(screen.queryByRole('button', { name: /ancestor/ })).toBeNull();
  });

  it('shows "Root:" and no ancestors button for a span whose parent is not in the trace', () => {
    render(<SpanTitle span={orphan} focusSpan={focusSpan} filteredOutSpanIDs={NO_SPAN_IDS} />);

    expect(screen.getByRole('heading')).toHaveTextContent('Root:');
    expect(screen.queryByRole('button', { name: /ancestor/ })).toBeNull();
  });

  it('shows "Span:" and the ancestors button for a span with a parent', () => {
    render(<SpanTitle span={child} focusSpan={focusSpan} filteredOutSpanIDs={NO_SPAN_IDS} />);

    const heading = screen.getByRole('heading');
    expect(heading).toHaveTextContent('Span:');
    expect(heading).not.toHaveTextContent('Root:');
    expect(screen.getByRole('button', { name: '1 ancestor' })).toBeInTheDocument();
  });

  it('shows the prefix, the service name, then the span name, with both names in the tooltip', () => {
    render(<SpanTitle span={child} focusSpan={focusSpan} filteredOutSpanIDs={NO_SPAN_IDS} />);

    expect(screen.getByTitle('orders::create order')).toHaveTextContent('Span:orderscreate order');
  });

  it('renders only the prefix as a heading of the level of the column titles of the header row', () => {
    render(<SpanTitle span={child} focusSpan={focusSpan} filteredOutSpanIDs={NO_SPAN_IDS} />);

    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('Span:');
  });

  it('goes to the ancestor that is chosen in the ancestors menu', async () => {
    render(<SpanTitle span={child} focusSpan={focusSpan} filteredOutSpanIDs={NO_SPAN_IDS} />);

    fireEvent.click(screen.getByRole('button', { name: '1 ancestor' }));
    const rows = await screen.findAllByRole('menuitem');
    fireEvent.click(rows[0]);
    expect(focusSpan).toHaveBeenCalledWith('1111111111111111');
  });

  it('disables the row of an ancestor that the span filter hides', async () => {
    render(
      <SpanTitle span={child} focusSpan={focusSpan} filteredOutSpanIDs={new Set(['1111111111111111'])} />
    );

    fireEvent.click(screen.getByRole('button', { name: '1 ancestor' }));
    const rows = await screen.findAllByRole('menuitem');
    expect(rows[0]).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(rows[0]);
    expect(focusSpan).not.toHaveBeenCalled();
  });

  describe('deep-link button', () => {
    const deepLinkButton = () => screen.getByRole('button', { name: 'Copy deep link to this span' });

    it('is the last control of the title, after the ancestors button, and has no visible text', () => {
      render(<SpanTitle span={child} focusSpan={focusSpan} filteredOutSpanIDs={NO_SPAN_IDS} />);

      const buttons = screen.getAllByRole('button');
      expect(buttons).toHaveLength(2);
      expect(buttons[0]).toHaveAccessibleName('1 ancestor');
      expect(buttons[1]).toBe(deepLinkButton());
      expect(deepLinkButton()).toHaveTextContent('');
    });

    it('is in the title of a span without a parent', () => {
      render(<SpanTitle span={root} focusSpan={focusSpan} filteredOutSpanIDs={NO_SPAN_IDS} />);

      expect(deepLinkButton()).toBeInTheDocument();
    });

    it('shows what it does in a tooltip', async () => {
      render(<SpanTitle span={child} focusSpan={focusSpan} filteredOutSpanIDs={NO_SPAN_IDS} />);

      fireEvent.mouseEnter(deepLinkButton());
      expect(await screen.findByRole('tooltip')).toHaveTextContent('Copy deep link to this span');
    });

    it('preserves the query and hash and uses the internal ID for a duplicate span', async () => {
      const duplicate = { ...root, spanID: 'span-1_2', originalSpanID: 'span-1' };
      window.history.replaceState({}, '', '/trace/trace-1?svcFilter=service-x&uiFind=other#details');
      render(<SpanTitle span={duplicate} focusSpan={focusSpan} filteredOutSpanIDs={NO_SPAN_IDS} />);

      fireEvent.click(deepLinkButton());
      await waitFor(() =>
        expect(copy).toHaveBeenCalledWith(
          `${window.location.origin}/trace/trace-1?svcFilter=service-x&uiFind=span-1_2#details`
        )
      );
    });

    it('copies the URL of the page with the span ID as the uiFind parameter', async () => {
      window.history.pushState({}, '', '/trace/abcdef0123456789abcdef0123456789?uiFind=other');
      render(<SpanTitle span={child} focusSpan={focusSpan} filteredOutSpanIDs={NO_SPAN_IDS} />);

      fireEvent.click(deepLinkButton());
      await waitFor(() =>
        expect(copy).toHaveBeenCalledWith(
          `${window.location.origin}/trace/abcdef0123456789abcdef0123456789?uiFind=2222222222222222`
        )
      );
    });
  });
});
