// Copyright (c) 2019 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import cx from 'classnames';
import TextList from './TextList';
import { TNil } from '../../../../types';

import './AccordionText.css';
import AccordionHeader from './AccordionHeader';

type AccordionTextProps = {
  className?: string | TNil;
  data: ReadonlyArray<string>;
  headerClassName?: string | TNil;
  highContrast?: boolean;
  interactive?: boolean;
  isOpen: boolean;
  label: React.ReactNode;
  onToggle?: null | (() => void);
};

export default function AccordionText({
  className = null,
  data,
  headerClassName,
  highContrast = false,
  interactive = true,
  isOpen,
  label,
  onToggle = null,
}: AccordionTextProps) {
  const isEmpty = !Array.isArray(data) || !data.length;
  return (
    <div className={className || ''}>
      <AccordionHeader
        className={cx('AccordionText--header', headerClassName, {
          'is-empty': isEmpty,
          'is-high-contrast': highContrast,
          'is-open': isOpen,
        })}
        interactive={interactive}
        isEmpty={isEmpty}
        isOpen={isOpen}
        onToggle={isEmpty ? null : onToggle}
      >
        {' '}
        <strong>{label}</strong> ({data.length})
      </AccordionHeader>
      {isOpen && <TextList data={data} />}
    </div>
  );
}
