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

  it('pans smoothly when dragging the thumb and cleans up on pointerup', async () => {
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
    await new Promise(resolve => window.requestAnimationFrame(resolve));
    expect(defaultProps.updateViewRangeTime).toHaveBeenCalledWith(expect.closeTo(0.4), expect.closeTo(0.8));

    fireEvent.pointerUp(window);
    expect(defaultProps.updateViewRangeTime).toHaveBeenLastCalledWith(
      expect.closeTo(0.4),
      expect.closeTo(0.8),
      'timeline-scrollbar'
    );
    vi.clearAllMocks();
    fireEvent.pointerMove(window, { clientX: 700 });
    await new Promise(resolve => window.requestAnimationFrame(resolve));
    expect(defaultProps.updateViewRangeTime).not.toHaveBeenCalled();
  });

  it('pans with ArrowLeft and ArrowRight keys and stops propagation to body', () => {
    const bodyKeyDown = vi.fn();
    document.body.addEventListener('keydown', bodyKeyDown);

    try {
      render(<TimelineScrollbar {...defaultProps} ariaControls="trace-timeline-viewer" />);
      const track = screen.getByRole('scrollbar');
      expect(track).toHaveAttribute('tabindex', '0');
      expect(track).toHaveAttribute('aria-controls', 'trace-timeline-viewer');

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
      expect(bodyKeyDown).not.toHaveBeenCalled();
    } finally {
      document.body.removeEventListener('keydown', bodyKeyDown);
    }
  });

  it('tears down active drag when zoom resets to full trace [0, 1]', async () => {
    const { container, rerender } = render(<TimelineScrollbar {...defaultProps} />);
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

    fireEvent.pointerDown(thumb, { button: 0, clientX: 300, pointerId: 1 });
    rerender(<TimelineScrollbar {...defaultProps} viewStart={0} viewEnd={1} />);
    vi.clearAllMocks();

    fireEvent.pointerMove(window, { clientX: 500, pointerId: 1 });
    fireEvent.pointerUp(window, { pointerId: 1 });
    await new Promise(resolve => window.requestAnimationFrame(resolve));
    expect(defaultProps.updateViewRangeTime).not.toHaveBeenCalled();
  });

  it('ignores pointer events from other pointerIds during drag', async () => {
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

    fireEvent.pointerDown(thumb, { button: 0, clientX: 300, pointerId: 1 });
    fireEvent.pointerMove(window, { clientX: 500, pointerId: 2 });
    fireEvent.pointerUp(window, { pointerId: 2 });
    await new Promise(resolve => window.requestAnimationFrame(resolve));
    expect(defaultProps.updateViewRangeTime).not.toHaveBeenCalled();

    fireEvent.pointerUp(window, { pointerId: 1 });
  });

  it('positions thumb in px when track width is measured and drags min-width thumb to end', () => {
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      width: 200,
      top: 0,
      right: 200,
      bottom: 10,
      height: 10,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    try {
      const { container, rerender } = render(
        <TimelineScrollbar {...defaultProps} viewStart={0.99} viewEnd={1} />
      );
      const thumb = container.querySelector('.TimelineScrollbar--thumb') as HTMLElement;
      // travelDistance = 200 - 16 = 184px; at viewStart=0.99, maxStart=0.99 -> left = 184px
      expect(thumb.style.left).toBe('184px');

      rerender(<TimelineScrollbar {...defaultProps} viewStart={0} viewEnd={0.01} />);
      fireEvent.pointerDown(thumb, { button: 0, clientX: 100, pointerId: 1 });
      fireEvent.pointerMove(window, { clientX: 284, pointerId: 1 });
      fireEvent.pointerUp(window, { pointerId: 1 });
      expect(defaultProps.updateViewRangeTime).toHaveBeenLastCalledWith(
        expect.closeTo(0.99),
        expect.closeTo(1),
        'timeline-scrollbar'
      );
    } finally {
      rectSpy.mockRestore();
    }
  });

  it('sets and restores document.body.style.userSelect across single and consecutive drags', () => {
    document.body.style.userSelect = 'text';
    try {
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

      fireEvent.pointerDown(thumb, { button: 0, clientX: 100, pointerId: 1 });
      expect(document.body.style.userSelect).toBe('none');

      fireEvent.pointerDown(thumb, { button: 0, clientX: 120, pointerId: 2 });
      expect(document.body.style.userSelect).toBe('none');

      fireEvent.pointerUp(window, { pointerId: 2 });
      expect(document.body.style.userSelect).toBe('text');
    } finally {
      document.body.style.userSelect = '';
    }
  });
});
