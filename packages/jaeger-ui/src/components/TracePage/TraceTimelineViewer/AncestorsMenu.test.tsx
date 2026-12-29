// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';

import AncestorsMenu from './AncestorsMenu';
import * as timelineUtils from './utils';
import { specToTrace } from '../../../model/test/materializer-otlp';
import { IOtelSpan } from '../../../types/otel';

// A chain of three spans in three services, each with its own duration.
const traceSpec = {
  traceID: 'abcdef0123456789abcdef0123456789',
  serviceName: 'frontend',
  spans: [
    { spanID: '1111111111111111', name: 'POST /checkout', startTime: 100, duration: 4000 },
    {
      spanID: '2222222222222222',
      parentSpanID: '1111111111111111',
      serviceName: 'orders',
      name: 'create order',
      startTime: 110,
      duration: 2000,
    },
    {
      spanID: '3333333333333333',
      parentSpanID: '2222222222222222',
      serviceName: 'database',
      name: 'INSERT orders',
      startTime: 120,
      duration: 1000,
    },
  ],
};

const NO_SPAN_IDS: ReadonlySet<string> = new Set();

describe('<AncestorsMenu>', () => {
  let child: IOtelSpan;
  let grandchild: IOtelSpan;
  const focusSpan = vi.fn();

  beforeEach(() => {
    [, child, grandchild] = specToTrace(traceSpec).spans;
    focusSpan.mockReset();
  });

  const openMenu = async (name: string) => {
    fireEvent.click(screen.getByRole('button', { name }));
    return screen.findAllByRole('menuitem');
  };

  it('shows the number of ancestors on the button', () => {
    const { rerender } = render(
      <AncestorsMenu span={grandchild} focusSpan={focusSpan} filteredOutSpanIDs={NO_SPAN_IDS} />
    );
    expect(screen.getByRole('button', { name: '2 ancestors' })).toHaveTextContent('2');

    rerender(<AncestorsMenu span={child} focusSpan={focusSpan} filteredOutSpanIDs={NO_SPAN_IDS} />);
    expect(screen.getByRole('button', { name: '1 ancestor' })).toHaveTextContent('1');
  });

  it('shows no menu until the button is clicked', () => {
    render(<AncestorsMenu span={grandchild} focusSpan={focusSpan} filteredOutSpanIDs={NO_SPAN_IDS} />);
    expect(screen.queryByRole('menuitem')).toBeNull();
  });

  it('formats the duration of a row only when the menu opens', async () => {
    const formatDurationCompact = vi.spyOn(timelineUtils, 'formatDurationCompact');
    render(<AncestorsMenu span={grandchild} focusSpan={focusSpan} filteredOutSpanIDs={NO_SPAN_IDS} />);
    expect(formatDurationCompact).not.toHaveBeenCalled();

    await openMenu('2 ancestors');
    expect(formatDurationCompact).toHaveBeenCalledWith(grandchild.duration);
    formatDurationCompact.mockRestore();
  });

  it('lists the ancestors from the root to the parent, then the span itself', async () => {
    render(<AncestorsMenu span={grandchild} focusSpan={focusSpan} filteredOutSpanIDs={NO_SPAN_IDS} />);
    const rows = await openMenu('2 ancestors');

    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('frontend');
    expect(rows[0]).toHaveTextContent('POST /checkout');
    expect(rows[0]).toHaveTextContent('4ms');
    expect(rows[1]).toHaveTextContent('orders');
    expect(rows[1]).toHaveTextContent('create order');
    expect(rows[1]).toHaveTextContent('2ms');
    expect(rows[2]).toHaveTextContent('database');
    expect(rows[2]).toHaveTextContent('INSERT orders');
    expect(rows[2]).toHaveTextContent('1ms');
  });

  it('marks the row of the span itself as the current span, and no other row', async () => {
    render(<AncestorsMenu span={grandchild} focusSpan={focusSpan} filteredOutSpanIDs={NO_SPAN_IDS} />);
    const rows = await openMenu('2 ancestors');

    expect(within(rows[2]).getByText('current span')).toBeInTheDocument();
    expect(rows[2]).toHaveAttribute('aria-disabled', 'true');
    for (const row of rows.slice(0, 2)) {
      expect(within(row).queryByText('current span')).toBeNull();
      expect(row).not.toHaveAttribute('aria-disabled', 'true');
    }
  });

  it('does not call focusSpan when the row of the span itself is clicked', async () => {
    render(<AncestorsMenu span={grandchild} focusSpan={focusSpan} filteredOutSpanIDs={NO_SPAN_IDS} />);
    const rows = await openMenu('2 ancestors');

    fireEvent.click(rows[2]);
    expect(focusSpan).not.toHaveBeenCalled();
  });

  it('calls focusSpan with the ID of the ancestor whose row is clicked', async () => {
    render(<AncestorsMenu span={grandchild} focusSpan={focusSpan} filteredOutSpanIDs={NO_SPAN_IDS} />);
    const rows = await openMenu('2 ancestors');

    fireEvent.click(rows[0]);
    expect(focusSpan).toHaveBeenCalledTimes(1);
    expect(focusSpan).toHaveBeenCalledWith('1111111111111111');
  });

  describe('with an ancestor that the span filter hides', () => {
    // The filter hides the parent and shows the root.
    const openMenuWithHiddenParent = () => {
      render(
        <AncestorsMenu
          span={grandchild}
          focusSpan={focusSpan}
          filteredOutSpanIDs={new Set(['2222222222222222'])}
        />
      );
      return openMenu('2 ancestors');
    };

    it('marks the row of the hidden ancestor as hidden by the filter and disables it', async () => {
      const rows = await openMenuWithHiddenParent();

      expect(rows).toHaveLength(3);
      expect(within(rows[1]).getByText('hidden by filter')).toBeInTheDocument();
      expect(rows[1]).toHaveAttribute('aria-disabled', 'true');
      expect(within(rows[0]).queryByText('hidden by filter')).toBeNull();
      expect(rows[0]).not.toHaveAttribute('aria-disabled', 'true');
      expect(within(rows[2]).queryByText('hidden by filter')).toBeNull();
    });

    it('does not call focusSpan when the row of the hidden ancestor is clicked', async () => {
      const rows = await openMenuWithHiddenParent();

      fireEvent.click(rows[1]);
      expect(focusSpan).not.toHaveBeenCalled();
    });

    it('calls focusSpan when the row of an ancestor that the filter shows is clicked', async () => {
      const rows = await openMenuWithHiddenParent();

      fireEvent.click(rows[0]);
      expect(focusSpan).toHaveBeenCalledWith('1111111111111111');
    });
  });

  it('moves the focus from the button to the first row when Tab is pressed in the open menu', async () => {
    render(<AncestorsMenu span={grandchild} focusSpan={focusSpan} filteredOutSpanIDs={NO_SPAN_IDS} />);
    const rows = await openMenu('2 ancestors');

    fireEvent.keyDown(screen.getByRole('button', { name: '2 ancestors' }), { key: 'Tab', keyCode: 9 });
    expect(rows[0]).toHaveFocus();
    expect(screen.getAllByRole('menuitem')).toHaveLength(3);
  });

  it('opens the menu scrolled to its last rows', async () => {
    // jsdom lays nothing out, so the test gives every element the height of a menu that scrolls.
    const scrollHeight = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(900);
    render(<AncestorsMenu span={grandchild} focusSpan={focusSpan} filteredOutSpanIDs={NO_SPAN_IDS} />);
    await openMenu('2 ancestors');

    expect(screen.getByRole('menu').scrollTop).toBe(900);
    scrollHeight.mockRestore();
  });
});
