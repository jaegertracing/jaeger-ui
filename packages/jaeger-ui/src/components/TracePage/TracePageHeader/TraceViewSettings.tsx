// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { Button, Dropdown } from 'antd';
import type { MenuProps } from 'antd';
import { IoSettingsOutline, IoCheckmark } from 'react-icons/io5';

import KeyboardShortcutsHelp from './KeyboardShortcutsHelp';
import { useDisplayedLayoutStore } from '../TraceTimelineViewer/store';

import './TraceViewSettings.css';

type Props = {
  className?: string;
  detailPanelMode: 'inline' | 'sidepanel';
  enableSidePanel: boolean;
  onDetailPanelModeToggle: () => void;
  onTimelineToggle: () => void;
  timelineBarsVisible: boolean;
};

const CHECK_STYLE = { marginRight: 8, fontSize: 14 };
const CHECK_PLACEHOLDER = <span style={{ display: 'inline-block', width: 22 }} />;

// A menu item that turns a setting on and off. The checkmark shows its state, and the role and
// aria-checked tell it to screen readers.
function toggleItem(checked: boolean) {
  return {
    icon: checked ? <IoCheckmark style={CHECK_STYLE} aria-hidden /> : CHECK_PLACEHOLDER,
    role: 'menuitemcheckbox',
    'aria-checked': checked,
  };
}

export default function TraceViewSettings(props: Props) {
  const {
    className,
    detailPanelMode,
    enableSidePanel,
    onDetailPanelModeToggle,
    onTimelineToggle,
    timelineBarsVisible,
  } = props;

  const collapseGapsEnabled = useDisplayedLayoutStore(s => s.collapseGapsEnabled);
  const toggleCollapseGaps = useDisplayedLayoutStore(s => s.toggleCollapseGaps);

  const [kbdModalVisible, setKbdModalVisible] = React.useState(false);

  const items: MenuProps['items'] = [
    {
      key: 'timeline',
      ...toggleItem(timelineBarsVisible),
      label: 'Show Timeline',
      onClick: onTimelineToggle,
    },
    {
      key: 'collapse-gaps',
      ...toggleItem(collapseGapsEnabled),
      label: 'Collapse Empty Gaps',
      onClick: toggleCollapseGaps,
    },
  ];

  if (enableSidePanel) {
    const isSidePanel = detailPanelMode === 'sidepanel';
    items.push({
      key: 'detail-panel-mode',
      ...toggleItem(isSidePanel),
      label: 'Show Span in Sidebar',
      onClick: onDetailPanelModeToggle,
    });
  }

  items.push(
    { type: 'divider' },
    {
      key: 'keyboard-shortcuts',
      icon: CHECK_PLACEHOLDER,
      label: 'Keyboard Shortcuts',
      onClick: () => setKbdModalVisible(true),
    }
  );

  return (
    <>
      <Dropdown menu={{ items }} trigger={['click']}>
        <Button
          className={`TraceViewSettings ${className || ''}`}
          htmlType="button"
          aria-label="Trace view settings"
          title="Trace view settings"
        >
          <IoSettingsOutline className="TraceViewSettings--icon" />
        </Button>
      </Dropdown>
      <KeyboardShortcutsHelp open={kbdModalVisible} onClose={() => setKbdModalVisible(false)} />
    </>
  );
}
