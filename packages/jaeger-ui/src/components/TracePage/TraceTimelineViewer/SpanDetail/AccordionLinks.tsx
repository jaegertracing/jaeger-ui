// Copyright (c) 2019 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import './AccordionLinks.css';
import { ILink } from '../../../../types/otel';
import ReferenceLink from '../../url/ReferenceLink';

type LinkListProps = {
  links: ReadonlyArray<ILink>;
  focusSpan: (uiFind: string) => void;
};

export default function LinkList(props: LinkListProps) {
  const { links, focusSpan } = props;

  return (
    <div className="ReferencesList u-simple-scrollbars">
      <ul className="ReferencesList--List">
        {links.map(link => {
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
