// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TimelineScrollbar from './TimelineScrollbar';

describe('<TimelineScrollbar>', () => {
  const defaultProps = {
    nameColumnWidth: 0.25,
    timelineColumnWidth: 0.75,
    updateViewRangeTime: vi.fn(),
    viewStart: 0.2,
    viewEnd: 0.6,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does not render when viewing the full trace (0 to 1)', () => {
    const { container } = render(<TimelineScrollbar {...defaultProps} viewStart={0} viewEnd={1} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders scrollbar with proportional thumb and ARIA attributes when zoomed in', () => {
    const { container } = render(<TimelineScrollbar {...defaultProps} />);
    const scrollbar = screen.getByRole('scrollbar', { name: /timeline horizontal scrollbar/i });
    expect(scrollbar).toBeInTheDocument();
    expect(scrollbar).toHaveAttribute('aria-orientation', 'horizontal');
    expect(scrollbar).toHaveAttribute('aria-valuemin', '0');
    expect(scrollbar).toHaveAttribute('aria-valuemax', '100');
    expect(scrollbar).toHaveAttribute('aria-valuenow', '33');

    const thumb = container.querySelector('.TimelineScrollbar--thumb') as HTMLElement;
    expect(thumb.style.left).toBe('min(20%, 100% - 16px)');
    expect(thumb.style.width).toBe('40%');
  });

  it('pans to clicked position on track and clamps within [0, 1 - span]', () => {
    render(<TimelineScrollbar {...defaultProps} />);
    const track = screen.getByRole('scrollbar');
    vi.spyOn(track, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      width: 1000,
      top: 0,
      right: 1000,
      bottom: 10,
      height: 10,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    fireEvent.pointerDown(track, { button: 0, clientX: 800 });
    expect(defaultProps.updateViewRangeTime).toHaveBeenCalledWith(
      expect.closeTo(0.6),
      1.0,
      'timeline-scrollbar'
    );

    fireEvent.pointerDown(track, { button: 0, clientX: 50 });
    expect(defaultProps.updateViewRangeTime).toHaveBeenCalledWith(
      0,
      expect.closeTo(0.4),
      'timeline-scrollbar'
    );
  });

  it('pans smoothly when dragging the thumb and cleans up on pointerup', () => {
    const { container } = render(<TimelineScrollbar {...defaultProps} />);
    const track = screen.getByRole('scrollbar');
    const thumb = container.querySelector('.TimelineScrollbar--thumb') as HTMLElement;

    vi.spyOn(track, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      width: 1000,
      top: 0,
      right: 1000,
      bottom: 10,
      height: 10,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    fireEvent.pointerDown(thumb, { button: 0, clientX: 300 });
    fireEvent.pointerMove(window, { clientX: 500 });
    expect(defaultProps.updateViewRangeTime).toHaveBeenCalledWith(0.4, 0.8, 'timeline-scrollbar');

    fireEvent.pointerUp(window);
    vi.clearAllMocks();
    fireEvent.pointerMove(window, { clientX: 700 });
    expect(defaultProps.updateViewRangeTime).not.toHaveBeenCalled();
  });

  it('pans with ArrowLeft and ArrowRight keys', () => {
    render(<TimelineScrollbar {...defaultProps} />);
    const track = screen.getByRole('scrollbar');
    expect(track).toHaveAttribute('tabindex', '0');

    fireEvent.keyDown(track, { key: 'ArrowRight' });
    expect(defaultProps.updateViewRangeTime).toHaveBeenCalledWith(
      expect.closeTo(0.24),
      expect.closeTo(0.64),
      'timeline-scrollbar'
    );

    fireEvent.keyDown(track, { key: 'ArrowLeft' });
    expect(defaultProps.updateViewRangeTime).toHaveBeenCalledWith(
      expect.closeTo(0.16),
      expect.closeTo(0.56),
      'timeline-scrollbar'
    );
  });
});
