// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

import LazyTooltip from './LazyTooltip';

function renderLazyTooltip(title: React.ReactNode = 'a title') {
  const { container } = render(
    <LazyTooltip title={title} className="a-class" aria-label="a label">
      <b>content</b>
    </LazyTooltip>
  );
  return {
    container,
    wrapper: container.querySelector('.a-class')!,
  };
}

describe('<LazyTooltip>', () => {
  it('renders its children in a span that takes the span attributes, with no tooltip loaded', () => {
    const { container, wrapper } = renderLazyTooltip();
    expect(wrapper).toHaveAttribute('aria-label', 'a label');
    expect(wrapper).toHaveTextContent('content');
    expect(container.querySelector('.LazyTooltip--anchor')).not.toBeInTheDocument();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('loads the tooltip on the first hover, already open, and replaces no element', () => {
    const { container, wrapper } = renderLazyTooltip();
    const content = wrapper.querySelector('b');
    fireEvent.mouseEnter(wrapper);
    expect(screen.getByRole('tooltip')).toHaveTextContent('a title');
    expect(container.querySelector('.a-class')).toBe(wrapper);
    expect(wrapper.querySelector('b')).toBe(content);
    expect(wrapper).toHaveAttribute('aria-label', 'a label');
  });

  it('closes the tooltip when the pointer leaves the span', async () => {
    const { wrapper } = renderLazyTooltip();
    fireEvent.mouseEnter(wrapper);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    fireEvent.mouseLeave(wrapper);
    // jsdom runs no CSS transition, so a closed tooltip stays in the document in its leave motion.
    await waitFor(() => expect(document.querySelector('.ant-tooltip')!.className).toMatch(/-leave/));
  });

  it('opens the tooltip again on a later hover', async () => {
    const { wrapper } = renderLazyTooltip();
    fireEvent.mouseEnter(wrapper);
    fireEvent.mouseLeave(wrapper);
    await waitFor(() => expect(document.querySelector('.ant-tooltip')!.className).toMatch(/-leave/));
    fireEvent.mouseEnter(wrapper);
    await waitFor(() => expect(document.querySelector('.ant-tooltip')!.className).not.toMatch(/-leave/));
  });

  it('shows no tooltip for an empty title', () => {
    const { wrapper } = renderLazyTooltip('');
    fireEvent.mouseEnter(wrapper);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });
});
