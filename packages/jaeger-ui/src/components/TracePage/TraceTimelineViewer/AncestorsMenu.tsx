// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { Button, Dropdown, Menu, MenuRef } from 'antd';
import { IoCaretDown } from 'react-icons/io5';
import { RiNodeTree } from 'react-icons/ri';

import { formatDurationCompact } from './utils';
import { IOtelSpan } from '../../../types/otel';
import { spanAncestors } from '../../../utils/span-ancestor-ids';

import './AncestorsMenu.css';

type AncestorsMenuProps = {
  span: IOtelSpan;
  focusSpan: (spanID: string) => void;
  // The spans that the span filter hides.
  filteredOutSpanIDs: ReadonlySet<string>;
};

// The parent and the span itself are the last rows, so a menu that scrolls opens at its end.
function scrollMenuToEnd(currentRow: HTMLElement | null) {
  const menu = currentRow?.closest('.ant-dropdown-menu');
  if (menu) menu.scrollTop = menu.scrollHeight;
}

// A row that cannot be chosen is disabled, and its mark says why: the span itself is already
// shown, and the timeline has no row to go to for an ancestor that the span filter hides.
function menuRow(span: IOtelSpan, isCurrent: boolean, isFilteredOut: boolean) {
  let mark: string | null = null;
  if (isCurrent) mark = 'current span';
  else if (isFilteredOut) mark = 'hidden by filter';
  return {
    key: span.spanID,
    disabled: mark !== null,
    label: (
      <span
        className="AncestorsMenu--row"
        aria-current={isCurrent || undefined}
        ref={isCurrent ? scrollMenuToEnd : undefined}
      >
        <span className="AncestorsMenu--names">
          <span className="span-svc-name">{span.resource.serviceName}</span>
          <small className="endpoint-name">{span.name}</small>
        </span>
        {mark && <small className="AncestorsMenu--mark">{mark}</small>}
        <span className="AncestorsMenu--duration">{formatDurationCompact(span.duration)}</span>
      </span>
    ),
  };
}

// The Dropdown moves the keyboard focus into the menu through `ref`, so the Menu must receive it.
function AncestorsMenuRows({
  span,
  focusSpan,
  filteredOutSpanIDs,
  ref,
}: AncestorsMenuProps & { ref?: React.Ref<MenuRef> }) {
  const rootToParent = spanAncestors(span).reverse();
  return (
    <Menu
      ref={ref}
      items={[
        ...rootToParent.map(ancestor => menuRow(ancestor, false, filteredOutSpanIDs.has(ancestor.spanID))),
        menuRow(span, true, false),
      ]}
      onClick={({ key }) => focusSpan(key)}
    />
  );
}

/**
 * AncestorsMenu is a button with the number of ancestors of a span, which opens a menu of them.
 * The rows are in the order of the timeline, from the root to the parent and then the span itself,
 * and they are built when the menu opens, because an inline detail mounts one menu per open span.
 */
export default function AncestorsMenu({ span, focusSpan, filteredOutSpanIDs }: AncestorsMenuProps) {
  const label = `${span.depth} ${span.depth === 1 ? 'ancestor' : 'ancestors'}`;
  return (
    <Dropdown
      classNames={{ root: 'AncestorsMenu--menu' }}
      destroyOnHidden
      popupRender={() => (
        <AncestorsMenuRows span={span} focusSpan={focusSpan} filteredOutSpanIDs={filteredOutSpanIDs} />
      )}
      trigger={['click']}
    >
      <Button className="AncestorsMenu" size="small" aria-label={label} title={label}>
        <RiNodeTree />
        {span.depth}
        <IoCaretDown className="AncestorsMenu--caret" />
      </Button>
    </Dropdown>
  );
}
