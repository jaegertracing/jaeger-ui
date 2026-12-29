// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { Tooltip } from 'antd';
import { IoHelpCircleOutline } from 'react-icons/io5';

import './index.css';

type TProps = {
  // The name of an option whose control shows none, such as a group of radio buttons.
  name?: string;
  description: string;
  // The control of the option or action. It shows the name of the option unless `name` is given.
  children: React.ReactNode;
};

// DisplayOption draws one option or action of the popover as a row with a help icon that Tab reaches. Without
// `name`, the control shows the name of the option and the icon follows the control. With `name`, the row is
// the name, the icon, and the control. The description stays out of the popover until the user asks for it, so
// that the popover lists short names.
export default function DisplayOption({ name, description, children }: TProps): React.ReactElement {
  const id = React.useId();
  const nameId = `${id}-name`;
  const helpId = `${id}-help`;
  return (
    <div className="DisplayOptions--option">
      {name == null ? (
        <span id={nameId}>{children}</span>
      ) : (
        <span className="DisplayOptions--optionName" id={nameId}>
          {name}
        </span>
      )}
      <Tooltip
        // The tooltip is in the row, and not at the end of the body, so that a pointer on the tooltip counts as
        // over the popover. The popover would otherwise close when a press on the tooltip, which starts a
        // selection of its text, takes the focus from an option.
        getPopupContainer={icon => icon.parentElement as HTMLElement}
        // In a row without a name the tooltip opens beside the icon, where it covers only the ends of longer
        // neighbouring rows. In a row with a name the control follows the icon, so the tooltip opens above the
        // icon, where it leaves the values of the row in view.
        placement={name == null ? 'right' : 'top'}
        title={description}
        trigger={['hover', 'focus']}
      >
        <button
          // The accessible name is "Help:" followed by the name of the option, which tells the icons of the
          // popover apart.
          aria-label="Help:"
          aria-labelledby={`${helpId} ${nameId}`}
          className="DisplayOptions--optionHelp"
          id={helpId}
          type="button"
        >
          <IoHelpCircleOutline />
        </button>
      </Tooltip>
      {name != null && <span className="DisplayOptions--optionControl">{children}</span>}
    </div>
  );
}
