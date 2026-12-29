// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React, { useRef } from 'react';
import cx from 'classnames';

import { RECORDED_TREE, VisibleTree } from './generateRowStates';
import { IOtelSpan } from '../../../types/otel';
import colorGenerator from '../../../utils/color-generator';
import { TSpanColorGroupFn } from '../../../utils/span-color-group';

import './SpanTreeOffset.css';

export type TAncestorGuide = {
  spanID: string;
  color: string;
  // True when the ancestor has no more children below this row, so its vertical line ends here.
  isTerminated: boolean;
};

/**
 * Returns one indent guide per visible ancestor of the span in the drawn tree, ordered from the root
 * to the immediate parent. Each guide is colored by the key that `colorGroupOf` returns for its ancestor.
 */
export function getAncestorGuides(
  span: IOtelSpan,
  colorGroupOf: TSpanColorGroupFn,
  tree: VisibleTree = RECORDED_TREE
): TAncestorGuide[] {
  const guides: TAncestorGuide[] = [];
  let child = span;
  let current = tree.parentOf(span);
  while (current) {
    guides.unshift({
      spanID: current.spanID,
      color: colorGenerator.getColorByKey(colorGroupOf(current)),
      isTerminated: tree.isLastChild(child),
    });
    child = current;
    current = tree.parentOf(current);
  }
  return guides;
}

type TProps = {
  isCollapsed?: boolean;
  onClick?: () => void;
  showChildrenIcon?: boolean;
  isDetailRow?: boolean;
  childCount: number;
  ancestors: TAncestorGuide[];
  color: string;
  // The id of an element whose text describes the toggle of the child spans to assistive technology.
  childrenToggleDescribedBy?: string;
};

const SpanTreeOffset: React.FC<TProps> = ({
  isCollapsed = false,
  onClick = undefined,
  showChildrenIcon = true,
  isDetailRow = false,
  childCount,
  ancestors,
  color,
  childrenToggleDescribedBy,
}) => {
  const hasChildren = childCount > 0;
  // The arrow key whose current press toggled the children.
  const handledArrow = useRef<string | null>(null);
  const _childrenToggleKeyDown = (e: React.KeyboardEvent) => {
    if ((e.key === 'Enter' || e.key === ' ') && onClick) {
      e.preventDefault();
      onClick();
      return;
    }
    // A fresh press of the same arrow ends the press that toggled the children.
    if (!e.repeat && e.key === handledArrow.current) handledArrow.current = null;
    // Leave modified arrows to the global shortcuts (e.g. Shift+Arrow pans) and the browser.
    if (e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
    // Holding an arrow that toggled the row sends repeats that have nothing left to toggle, so
    // they are consumed here instead of reaching the global shortcuts and panning the timeline.
    if (e.key === handledArrow.current) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (e.key === 'ArrowRight' && isCollapsed && onClick) {
      e.preventDefault();
      e.stopPropagation();
      handledArrow.current = e.key;
      onClick();
    } else if (e.key === 'ArrowLeft' && !isCollapsed && onClick) {
      e.preventDefault();
      e.stopPropagation();
      handledArrow.current = e.key;
      onClick();
    }
  };

  const wrapperProps = hasChildren
    ? {
        onClick,
        ...(onClick && {
          onKeyDown: _childrenToggleKeyDown,
          tabIndex: 0,
          role: 'button',
          'aria-expanded': !isCollapsed,
          'aria-label': `${isCollapsed ? 'Expand' : 'Collapse'} child spans`,
          'aria-describedby': childrenToggleDescribedBy,
        }),
      }
    : null;

  // The immediate parent's guide colors the horizontal line, and its branch ending means this span
  // is the parent's last child.
  const parentGuide = ancestors[ancestors.length - 1];
  const parentColor = parentGuide ? parentGuide.color : color;
  const isLastChild = parentGuide ? parentGuide.isTerminated : false;

  return (
    <span className={`SpanTreeOffset ${hasChildren ? 'is-parent' : ''}`} {...wrapperProps}>
      {ancestors.map((ancestor, index) => {
        const isLastAncestor = index === ancestors.length - 1;

        return (
          <span
            key={ancestor.spanID}
            className={cx('SpanTreeOffset--indentGuide', {
              // In a span bar row: show top-half line to connect to the horizontal bar
              // In a detail row: treat the same case as terminated (no line) since the
              // branch already terminated at the span row above
              'is-last': !isDetailRow && isLastAncestor && isLastChild,
              'is-terminated':
                (!isLastAncestor && ancestor.isTerminated) || (isDetailRow && isLastAncestor && isLastChild),
            })}
            style={{
              color: ancestor.color,
            }}
            data-testid={`indent-guide-${ancestor.spanID}`}
          >
            {isLastAncestor && !isDetailRow && (
              <span
                className="SpanTreeOffset--horizontalLine"
                style={{ '--span-line-color': parentColor } as React.CSSProperties}
              />
            )}
          </span>
        );
      })}
      {isDetailRow && hasChildren && (
        <span className="SpanTreeOffset--indentGuide" style={{ color }} data-testid="detail-row-self-guide" />
      )}
      {showChildrenIcon && (
        <span
          className={cx('SpanTreeOffset--iconWrapper', {
            'is-collapsed': isCollapsed,
          })}
          data-testid="icon-wrapper"
        >
          {hasChildren ? (
            <span
              className={cx('SpanTreeOffset--box', {
                'is-collapsed': isCollapsed,
              })}
              style={
                {
                  '--span-box-color': color,
                } as React.CSSProperties
              }
            >
              {childCount}
            </span>
          ) : (
            <span
              className="SpanTreeOffset--dot"
              style={{ '--span-box-color': color } as React.CSSProperties}
            />
          )}
        </span>
      )}
    </span>
  );
};

export default SpanTreeOffset;
