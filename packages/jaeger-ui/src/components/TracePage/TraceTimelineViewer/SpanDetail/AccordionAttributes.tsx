// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import cx from 'classnames';
import { IoChevronDown, IoChevronForward } from 'react-icons/io5';

import * as markers from './AccordionAttributes.markers';
import AttributesTable, { ValueRenderersByKey } from './AttributesTable';
import { TNil } from '../../../../types';
import { Hyperlink } from '../../../../types/hyperlink';
import { AttributeValue, IAttributes } from '../../../../types/otel';

import './AccordionAttributes.css';
import accordionToggle from './accordionToggle';

// The summary is displayed on the initial, collapsed render. It must stay
// bounded independently of CSS ellipsis, which only hides a value after React
// has already converted it to text.
const SUMMARY_VALUE_MAX_CHARS = 200;

function formatSummaryValue(value: AttributeValue) {
  if (typeof value === 'string') {
    return value.length > SUMMARY_VALUE_MAX_CHARS ? `${value.length.toLocaleString()} chars` : value;
  }
  if (value instanceof Uint8Array) return `${value.byteLength.toLocaleString()} bytes`;
  if (Array.isArray(value)) {
    // The loop stops as soon as the joined text would exceed the bound, so a
    // large array is never stringified.
    let textLength = 0;
    for (const item of value) {
      textLength += String(item).length + 1;
      if (textLength > SUMMARY_VALUE_MAX_CHARS) return `${value.length.toLocaleString()} items`;
    }
    return String(value);
  }
  return String(value);
}

// export for tests
export function AttributesSummary({
  data,
  valueRenderers,
}: {
  data: IAttributes;
  valueRenderers?: ValueRenderersByKey;
}) {
  if (data.size === 0) {
    return null;
  }
  return (
    <ul className="AccordionAttributes--summary">
      {data.entries().map((item, i) => {
        const renderValue = valueRenderers?.get(item.key);
        return (
          // `i` is necessary in the key because item.key can repeat

          <li className="AccordionAttributes--summaryItem" key={`${item.key}-${i}`}>
            <span className="AccordionAttributes--summaryLabel">{item.key}</span>
            <span className="AccordionAttributes--summaryDelim">=</span>
            {renderValue ? renderValue(item.value, 'summary') : formatSummaryValue(item.value)}
          </li>
        );
      })}
    </ul>
  );
}

export default function AccordionAttributes({
  className = null,
  data,
  valueRenderers,
  highContrast = false,
  interactive = true,
  isOpen,
  label,
  linksGetter,
  onToggle = null,
}: {
  className?: string | TNil;
  data: IAttributes;
  valueRenderers?: ValueRenderersByKey;
  highContrast?: boolean;
  interactive?: boolean;
  isOpen: boolean;
  label: string;
  linksGetter: ((pairs: IAttributes, index: number) => Hyperlink[]) | TNil;
  onToggle?: null | (() => void);
}) {
  const isEmpty = data.size === 0;
  const iconCls = cx('u-align-icon', { 'AccordionAttributes--emptyIcon': isEmpty });
  let arrow: React.ReactNode | null = null;
  let headerProps: object | null = null;
  if (interactive) {
    arrow = isOpen ? <IoChevronDown className={iconCls} /> : <IoChevronForward className={iconCls} />;
    headerProps = {
      'aria-checked': isOpen,
      onClick: accordionToggle(onToggle),
      role: 'switch',
    };
  }

  return (
    <div className={cx(className, 'u-tx-ellipsis')}>
      <div
        className={cx('AccordionAttributes--header', {
          'is-empty': isEmpty,
          'is-high-contrast': highContrast,
        })}
        {...headerProps}
      >
        {arrow}
        <strong data-test={markers.LABEL}>
          {label}
          {isOpen || ':'}
        </strong>
        {!isOpen && <AttributesSummary data={data} valueRenderers={valueRenderers} />}
      </div>
      {isOpen && <AttributesTable data={data} valueRenderers={valueRenderers} linksGetter={linksGetter} />}
    </div>
  );
}
