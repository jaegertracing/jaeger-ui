// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import React, { useState } from 'react';
import { Dropdown, Tooltip, message } from 'antd';
import type { MenuProps } from 'antd';
import { LuCopy, LuEllipsis, LuFocus, LuLink, LuListCollapse } from 'react-icons/lu';
import copy from 'copy-to-clipboard';
import cx from 'classnames';

import { IOtelSpan } from '../../../../types/otel';
import { useTraceTimelineStore } from '../store';
import { trackChildrenToggle } from '../store.track';

import './index.css';

type SpanRowControlsProps = {
  span: IOtelSpan;
  hasVisibleChildren: boolean;
};

export const SpanRowControls: React.FC<SpanRowControlsProps> = ({ span, hasVisibleChildren }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const isFocused = useTraceTimelineStore(s => s.focusedSubtreeSpanID === span.spanID);
  const setFocusedSubtreeSpanID = useTraceTimelineStore(s => s.setFocusedSubtreeSpanID);
  const isSubtreeCollapsed = useTraceTimelineStore(s => s.collapsedSpanIDs.has(span.spanID));
  const toggleSubtreeCollapse = useTraceTimelineStore(s => s.toggleSubtreeCollapse);

  const handleCollapseToggle = () => {
    trackChildrenToggle(span.spanID);
    toggleSubtreeCollapse(span);
  };
  const handleFocusToggle = () => setFocusedSubtreeSpanID(isFocused ? null : span.spanID);

  const copyValue = async (value: string, label: string) => {
    setMenuOpen(false);
    let copied = false;
    try {
      copied = await copy(value);
    } catch {
      // The clipboard may be unavailable in the current browser context.
    }
    if (copied) message.success(`${label} copied to clipboard`);
    else message.error(`Failed to copy ${label === 'Deep link' ? 'deep link' : 'span ID'} to clipboard`);
  };

  const menuItems: MenuProps['items'] = [
    {
      key: 'copy-deep-link',
      icon: <LuLink className="SpanRowControls--menuIcon" />,
      label: 'Copy deep link',
      onClick: async ({ domEvent }) => {
        domEvent.stopPropagation();
        const deepLink = new URL(window.location.href);
        deepLink.searchParams.set('uiFind', span.spanID);
        await copyValue(deepLink.href, 'Deep link');
      },
    },
    {
      key: 'copy-span-id',
      icon: <LuCopy className="SpanRowControls--menuIcon" />,
      label: 'Copy span ID',
      onClick: async ({ domEvent }) => {
        domEvent.stopPropagation();
        await copyValue(span.originalSpanID ?? span.spanID, 'Span ID');
      },
    },
  ];

  return (
    <div
      className={cx('SpanRowControls', {
        'is-menu-open': menuOpen,
      })}
      onClick={e => e.stopPropagation()}
      data-testid="span-row-controls"
    >
      {hasVisibleChildren && (
        <Tooltip
          title={isSubtreeCollapsed ? 'Expand subtree' : 'Collapse subtree'}
          placement="top"
          mouseLeaveDelay={0}
        >
          <button
            type="button"
            className="SpanRowControls--button"
            onClick={handleCollapseToggle}
            aria-label={isSubtreeCollapsed ? 'Expand subtree' : 'Collapse subtree'}
            aria-expanded={!isSubtreeCollapsed}
            data-testid="collapse-subtree-btn"
          >
            <LuListCollapse />
          </button>
        </Tooltip>
      )}

      <Tooltip
        title={isFocused ? 'Reset subtree focus' : 'Focus subtree'}
        placement="top"
        mouseLeaveDelay={0}
      >
        <button
          type="button"
          className={cx('SpanRowControls--button', {
            'is-active': isFocused,
          })}
          onClick={handleFocusToggle}
          aria-label={isFocused ? 'Reset subtree focus' : 'Focus subtree'}
          aria-pressed={isFocused}
          data-testid="focus-subtree-btn"
        >
          <LuFocus />
        </button>
      </Tooltip>

      <Dropdown
        menu={{ items: menuItems }}
        trigger={['click']}
        placement="bottomRight"
        arrow={{ pointAtCenter: true }}
        open={menuOpen}
        onOpenChange={setMenuOpen}
        autoFocus
      >
        <Tooltip title="More actions" placement="top" mouseLeaveDelay={0}>
          <button
            type="button"
            className="SpanRowControls--button"
            aria-label="More actions"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            data-testid="more-actions-btn"
          >
            <LuEllipsis />
          </button>
        </Tooltip>
      </Dropdown>
    </div>
  );
};

export default React.memo(SpanRowControls);
