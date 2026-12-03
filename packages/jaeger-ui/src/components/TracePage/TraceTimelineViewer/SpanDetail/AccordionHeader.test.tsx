// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';

import AccordionHeader from './AccordionHeader';

describe('<AccordionHeader>', () => {
  const baseProps = {
    className: 'TestSection--header',
    interactive: true,
    isOpen: false,
  };

  it.each(['Enter', ' '])('toggles when the key "%s" is pressed on the header', key => {
    const onToggle = vi.fn();
    render(
      <AccordionHeader {...baseProps} onToggle={onToggle}>
        Tags
      </AccordionHeader>
    );
    fireEvent.keyDown(screen.getByRole('switch'), { key });
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('does not let Space scroll the page', () => {
    render(
      <AccordionHeader {...baseProps} onToggle={vi.fn()}>
        Tags
      </AccordionHeader>
    );
    const header = screen.getByRole('switch');
    const keyDown = createEvent.keyDown(header, { key: ' ' });
    fireEvent(header, keyDown);
    expect(keyDown.defaultPrevented).toBe(true);
  });

  it('ignores a key that does not activate a control', () => {
    const onToggle = vi.fn();
    render(
      <AccordionHeader {...baseProps} onToggle={onToggle}>
        Tags
      </AccordionHeader>
    );
    const header = screen.getByRole('switch');
    const keyDown = createEvent.keyDown(header, { key: 'Tab' });
    fireEvent(header, keyDown);
    expect(onToggle).not.toHaveBeenCalled();
    expect(keyDown.defaultPrevented).toBe(false);
  });

  it('leaves a key pressed on a control inside the header to that control', () => {
    const onToggle = vi.fn();
    render(
      <AccordionHeader {...baseProps} onToggle={onToggle}>
        Events <button type="button">show all</button>
      </AccordionHeader>
    );
    const keyDown = createEvent.keyDown(screen.getByRole('button'), { key: 'Enter' });
    fireEvent(screen.getByRole('button'), keyDown);
    expect(onToggle).not.toHaveBeenCalled();
    expect(keyDown.defaultPrevented).toBe(false);
  });

  it('takes the keyboard focus when it can be toggled', () => {
    render(
      <AccordionHeader {...baseProps} onToggle={vi.fn()}>
        Tags
      </AccordionHeader>
    );
    expect(screen.getByRole('switch')).toHaveAttribute('tabindex', '0');
  });

  it('has no tab stop and ignores keys when it cannot be toggled', () => {
    render(
      <AccordionHeader {...baseProps} isEmpty onToggle={null}>
        Tags
      </AccordionHeader>
    );
    const header = screen.getByRole('switch');
    expect(header).not.toHaveAttribute('tabindex');
    const keyDown = createEvent.keyDown(header, { key: ' ' });
    fireEvent(header, keyDown);
    expect(keyDown.defaultPrevented).toBe(false);
  });

  it('toggles on a click', () => {
    const onToggle = vi.fn();
    render(
      <AccordionHeader {...baseProps} onToggle={onToggle}>
        Tags
      </AccordionHeader>
    );
    fireEvent.click(screen.getByRole('switch'));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('does not toggle on a click that ends a text selection', () => {
    const onToggle = vi.fn();
    render(
      <AccordionHeader {...baseProps} onToggle={onToggle}>
        http.method=GET
      </AccordionHeader>
    );
    const header = screen.getByRole('switch');
    const range = document.createRange();
    range.selectNodeContents(header);
    const selection = window.getSelection() as Selection;
    selection.removeAllRanges();
    selection.addRange(range);
    fireEvent.click(header);
    selection.removeAllRanges();
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('reports whether the section is open', () => {
    const { rerender } = render(
      <AccordionHeader {...baseProps} onToggle={vi.fn()}>
        Tags
      </AccordionHeader>
    );
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
    rerender(
      <AccordionHeader {...baseProps} isOpen onToggle={vi.fn()}>
        Tags
      </AccordionHeader>
    );
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
  });

  it('mutes the arrow of an empty section', () => {
    const { container } = render(
      <AccordionHeader {...baseProps} isEmpty onToggle={null}>
        Tags
      </AccordionHeader>
    );
    expect(container.querySelector('svg')).toHaveClass('AccordionHeader--emptyArrow');
  });

  it('renders the content alone when it is not interactive', () => {
    const onToggle = vi.fn();
    const { container } = render(
      <AccordionHeader {...baseProps} interactive={false} onToggle={onToggle}>
        Tags
      </AccordionHeader>
    );
    const header = container.querySelector('.TestSection--header') as HTMLElement;
    expect(header).toHaveTextContent('Tags');
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(container.querySelector('svg')).not.toBeInTheDocument();
    expect(header).not.toHaveAttribute('tabindex');
    fireEvent.click(header);
    fireEvent.keyDown(header, { key: 'Enter' });
    expect(onToggle).not.toHaveBeenCalled();
  });
});
