// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import cx from 'classnames';

import * as markers from './AccordionAttributes.markers';
import AttributesTable from './AttributesTable';
import { defaultValueRenderer, ValueRenderer } from './valueRenderer';
import { TNil } from '../../../../types';
import { Hyperlink } from '../../../../types/hyperlink';
import { IAttributes } from '../../../../types/otel';

import './AccordionAttributes.css';
import AccordionHeader from './AccordionHeader';

// export for tests
export function AttributesSummary({
  data,
  valueRenderers,
}: {
  data: IAttributes;
  valueRenderers?: ReadonlyMap<string, ValueRenderer>;
}) {
  if (data.size === 0) {
    return null;
  }
  return (
    <ul className="AccordionAttributes--summary">
      {data.entries().map((item, i) => {
        const renderValue = valueRenderers?.get(item.key) ?? defaultValueRenderer;
        return (
          // `i` is necessary in the key because item.key can repeat

          <li className="AccordionAttributes--summaryItem" key={`${item.key}-${i}`}>
            <span className="AccordionAttributes--summaryLabel">{item.key}</span>
            <span className="AccordionAttributes--summaryDelim">=</span>
            {renderValue(item.value, { mode: 'summary', attributeKey: item.key }).node}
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
  valueRenderers?: ReadonlyMap<string, ValueRenderer>;
  highContrast?: boolean;
  interactive?: boolean;
  isOpen: boolean;
  label: string;
  linksGetter: ((pairs: IAttributes, index: number) => Hyperlink[]) | TNil;
  onToggle?: null | (() => void);
}) {
  const isEmpty = data.size === 0;
  return (
    <div className={cx(className, 'u-tx-ellipsis')}>
      <AccordionHeader
        className={cx('AccordionAttributes--header', {
          'is-empty': isEmpty,
          'is-high-contrast': highContrast,
        })}
        interactive={interactive}
        isEmpty={isEmpty}
        isOpen={isOpen}
        onToggle={onToggle}
      >
        <strong data-test={markers.LABEL}>
          {label}
          {isOpen || ':'}
        </strong>
        {!isOpen && <AttributesSummary data={data} valueRenderers={valueRenderers} />}
      </AccordionHeader>
      {isOpen && <AttributesTable data={data} valueRenderers={valueRenderers} linksGetter={linksGetter} />}
    </div>
  );
}
