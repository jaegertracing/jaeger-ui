// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { useState } from 'react';
import { Tooltip } from 'antd';
import cx from 'classnames';

import './LazyTooltip.css';

type LazyTooltipProps = Omit<React.HTMLAttributes<HTMLSpanElement>, 'title'> & {
  title: React.ReactNode;
  children: React.ReactNode;
};

/**
 * LazyTooltip renders its children in a wrapper element and loads their tooltip on the first
 * hover of the wrapper, because a tooltip that is mounted with every icon of every span row
 * costs a component per row while the timeline renders and scrolls.
 *
 * The tooltip is attached to an empty element beside the children. Loading it replaces no
 * element under the pointer, so the browser always reports the pointer leaving the wrapper.
 */
export default function LazyTooltip({ title, children, className, ...wrapperProps }: LazyTooltipProps) {
  const [shouldLoadTooltip, setShouldLoadTooltip] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  return (
    <span
      {...wrapperProps}
      className={cx('LazyTooltip', className)}
      onMouseEnter={() => {
        setShouldLoadTooltip(true);
        setIsHovered(true);
      }}
      onMouseLeave={() => setIsHovered(false)}
    >
      {children}
      {shouldLoadTooltip && (
        <Tooltip title={title} open={isHovered && Boolean(title)}>
          <span className="LazyTooltip--anchor" />
        </Tooltip>
      )}
    </span>
  );
}
