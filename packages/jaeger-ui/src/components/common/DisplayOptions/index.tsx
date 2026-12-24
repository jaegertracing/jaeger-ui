// Copyright (c) 2026 The Jaeger Authors.
// Copyright (c) 2019 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { Popover } from 'antd';
import { IoChevronDown } from 'react-icons/io5';
import { MdTune } from 'react-icons/md';

import './index.css';

// The groups of the popover, in the order in which every view shows them.
export enum EDisplayGroup {
  Nodes = 'Nodes',
  GraphDensity = 'Graph density',
  ColorBy = 'Color by',
  Annotations = 'Annotations',
  Layout = 'Layout',
}

// What a view shows in each group. A view passes only the groups that it has options for. The content is an
// element because a value such as `false` or an empty string would leave a heading with nothing under it.
export type TDisplayGroups = Partial<Record<EDisplayGroup, React.ReactElement>>;

type TProps = {
  groups: TDisplayGroups;
  className?: string;
  // What a view shows under the groups, such as an action on the options as a whole.
  footer?: React.ReactElement;
};

export default function DisplayOptions({ groups, className, footer }: TProps): React.ReactElement {
  const idPrefix = React.useId();
  const content = (
    <div className="DisplayOptions--groups">
      {Object.values(EDisplayGroup)
        .filter(group => groups[group] != null)
        .map((group, index) => {
          const headingId = `${idPrefix}-group-${index}`;
          return (
            <div key={group} aria-labelledby={headingId} className="DisplayOptions--group" role="group">
              <div className="DisplayOptions--groupHeading" id={headingId}>
                {group}
              </div>
              <div>{groups[group]}</div>
            </div>
          );
        })}
      {footer != null && <div className="DisplayOptions--footer">{footer}</div>}
    </div>
  );
  const [isOpen, setIsOpen] = React.useState(false);
  const buttonRef = React.useRef<HTMLButtonElement>(null);

  // True while the button handles a click. A click on the button of an open popover asks to close it, and
  // the request is ignored, because the hover has already opened the popover by the time the pointer clicks.
  const isClickInProgressRef = React.useRef(false);

  const handleOpenChange = (nextIsOpen: boolean) => {
    if (!nextIsOpen) {
      if (isClickInProgressRef.current) {
        return;
      }
      if (buttonRef.current?.parentElement?.contains(document.activeElement)) {
        const hasOptionFocus = document.activeElement !== buttonRef.current;
        // The popover stays open so that the focus is still on a visible option when the user comes back, as
        // in the closeWhenFocusLeaves function.
        if (hasOptionFocus && !document.hasFocus()) {
          return;
        }
        // A closed popover hides the option that has the focus. The focus returns to the button, because the
        // browser would otherwise leave it on no element.
        buttonRef.current.focus();
      }
    }
    setIsOpen(nextIsOpen);
  };

  // A click on the text of the popover takes the focus from an option and gives it to no element, so the
  // popover stays open while the pointer is over it. It also stays open when the document loses the focus,
  // to another window or to the controls of the browser, so that the focus is still on a visible option when
  // the user comes back.
  const closeWhenFocusLeaves = (event: React.FocusEvent<HTMLSpanElement>) => {
    const container = event.currentTarget;
    if (!container.contains(event.relatedTarget) && !container.matches(':hover') && document.hasFocus()) {
      setIsOpen(false);
    }
  };

  return (
    <span onBlur={closeWhenFocusLeaves}>
      <Popover
        arrow={{ pointAtCenter: true }}
        content={content}
        // The popover follows the button in the document, and not at the end of the body, so that Tab moves the
        // focus from the button to the first option.
        getPopupContainer={button => button.parentElement as HTMLElement}
        onOpenChange={handleOpenChange}
        open={isOpen}
        placement="bottomLeft"
        title="Display"
        // Enter and Space on a button are a click. The popover, and not the button, handles the click, so that
        // the click also cancels a close that the popover scheduled when the pointer left.
        trigger={['hover', 'click']}
      >
        <button
          aria-expanded={isOpen}
          className={className ? `DisplayOptions ${className}` : 'DisplayOptions'}
          onClick={() => {
            isClickInProgressRef.current = false;
          }}
          onClickCapture={() => {
            isClickInProgressRef.current = true;
          }}
          ref={buttonRef}
          type="button"
        >
          <MdTune className="DisplayOptions--settingsIcon" />
          Display
          <IoChevronDown className="DisplayOptions--chevron" />
        </button>
      </Popover>
    </span>
  );
}
