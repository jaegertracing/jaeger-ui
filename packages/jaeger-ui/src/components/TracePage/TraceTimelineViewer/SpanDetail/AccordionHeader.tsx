// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import cx from 'classnames';
import { IoChevronDown, IoChevronForward } from 'react-icons/io5';

import accordionToggle from './accordionToggle';

import './AccordionHeader.css';

type AccordionHeaderProps = {
  // The content that follows the arrow: the label, the count, the summary.
  children: React.ReactNode;
  // The header class of the calling section, with its state modifiers.
  className: string;
  // A header that is not interactive renders the children alone: no arrow, no role, no handlers.
  interactive: boolean;
  // An empty section shows a muted arrow.
  isEmpty?: boolean;
  isOpen: boolean;
  // The header takes the keyboard focus and toggles on a click, Enter or Space only when a
  // handler is given. A section that cannot be toggled, such as an empty links section, passes
  // null.
  onToggle: (() => void) | null | undefined;
};

/**
 * The header of a section of the span detail, which opens and closes the section. It is not a
 * button element, because a reader selects the text of a header to copy it (see
 * accordionToggle).
 */
export default function AccordionHeader({
  children,
  className,
  interactive,
  isEmpty = false,
  isOpen,
  onToggle,
}: AccordionHeaderProps) {
  if (!interactive) return <div className={className}>{children}</div>;

  const arrowClassName = cx('u-align-icon', { 'AccordionHeader--emptyArrow': isEmpty });
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    // A key pressed on a control inside the header, such as a button, belongs to that control.
    if (event.target !== event.currentTarget) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    // Space would otherwise scroll the page.
    event.preventDefault();
    onToggle?.();
  };

  return (
    <div
      aria-checked={isOpen}
      className={cx('AccordionHeader', className)}
      onClick={accordionToggle(onToggle) ?? undefined}
      onKeyDown={onToggle ? onKeyDown : undefined}
      role="switch"
      tabIndex={onToggle ? 0 : undefined}
    >
      {isOpen ? (
        <IoChevronDown className={arrowClassName} />
      ) : (
        <IoChevronForward className={arrowClassName} />
      )}
      {children}
    </div>
  );
}
