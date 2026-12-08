// Copyright (c) 2019 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import cx from 'classnames';
import './AccordionLinks.css';
import { ILink } from '../../../../types/otel';
import ReferenceLink from '../../url/ReferenceLink';
import AccordionHeader from './AccordionHeader';

type AccordionLinksProps = {
  data: ReadonlyArray<ILink>;
  highContrast?: boolean;
  interactive?: boolean;
  isOpen: boolean;
  onToggle?: null | (() => void);
  focusSpan: (uiFind: string) => void;
  useOtelTerms: boolean;
};

type ReferenceItemProps = {
  data: ReadonlyArray<ILink>;
  focusSpan: (uiFind: string) => void;
};

// export for test
export function References(props: ReferenceItemProps) {
  const { data, focusSpan } = props;

  return (
    <div className="ReferencesList u-simple-scrollbars">
      <ul className="ReferencesList--List">
        {data.map(link => {
          return (
            <li className="ReferencesList--Item" key={`${link.spanID}`}>
              <ReferenceLink link={link} focusSpan={focusSpan}>
                <span className="ReferencesList--itemContent">
                  {link.span ? (
                    <span>
                      <span className="span-svc-name">{link.span.resource.serviceName}</span>
                      <small className="endpoint-name">{link.span.name}</small>
                    </span>
                  ) : (
                    <span className="span-svc-name">&lt; span in another trace &gt;</span>
                  )}
                  <small className="SpanReference--debugInfo">
                    <span className="SpanReference--debugLabel" data-label="SpanID:">
                      {link.spanID}
                    </span>
                  </small>
                </span>
              </ReferenceLink>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function AccordionLinks({
  data,
  highContrast = false,
  interactive = true,
  isOpen,
  onToggle = null,
  focusSpan,
  useOtelTerms,
}: AccordionLinksProps) {
  const isEmpty = !Array.isArray(data) || !data.length;
  return (
    <div className="AccordionLinks">
      <AccordionHeader
        className={cx('AccordionLinks--header', {
          'is-empty': isEmpty,
          'is-high-contrast': highContrast,
          'is-open': isOpen,
        })}
        interactive={interactive}
        isEmpty={isEmpty}
        isOpen={isOpen}
        onToggle={isEmpty ? null : onToggle}
      >
        <strong>
          <span className="AccordionLinks--label">{useOtelTerms ? 'Links' : 'References'}</span>
        </strong>{' '}
        ({data?.length ?? 0})
      </AccordionHeader>
      {isOpen && <References data={data} focusSpan={focusSpan} />}
    </div>
  );
}

export default React.memo(AccordionLinks);
