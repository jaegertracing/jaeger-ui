// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';

import { getPathMidpoint } from './edgePath';
import { TAnyProps, TRendererUtils, TSetProps } from './types';
import { assignMergeCss, getProps } from './utils';
import { TLayoutEdge } from '../types';

type TProps<U = {}> = {
  getClassName: (name: string) => string;
  layoutEdge: TLayoutEdge<U>;
  renderUtils: TRendererUtils;
  setOnEdge?: TSetProps<(edge: TLayoutEdge<U>, utils: TRendererUtils) => TAnyProps | null>;
};

// The layer that holds the element has no width, so without `max-content` the text would wrap at
// every word.
const CENTERED_STYLE: React.CSSProperties = {
  position: 'absolute',
  transform: 'translate(-50%, -50%)',
  width: 'max-content',
};

// System colors follow the `color-scheme` of the page. On a page that themes itself without
// declaring `color-scheme` the box stays light, so such a view gives the label a class through
// `setOnEdge`.
const DEFAULT_LABEL_STYLE: React.CSSProperties = {
  background: 'Canvas',
  border: '1px solid GrayText',
  color: 'CanvasText',
  padding: '0 0.25em',
};

function HtmlEdge<U = {}>(props: TProps<U>) {
  const { getClassName, layoutEdge, renderUtils, setOnEdge } = props;
  const { edge, pathPoints } = layoutEdge;

  const [left, top] = React.useMemo(() => getPathMidpoint(pathPoints), [pathPoints]);

  if (!edge.label) {
    return null;
  }
  const propsFromView = getProps(setOnEdge, layoutEdge, renderUtils);
  // A class from the view cannot override an inline style, so the default look is left out when the
  // view gives the element a class.
  const customProps = assignMergeCss(
    {
      className: getClassName('HtmlEdge'),
      style: propsFromView.className
        ? { ...CENTERED_STYLE, left, top }
        : { ...CENTERED_STYLE, ...DEFAULT_LABEL_STYLE, left, top },
    },
    propsFromView
  );
  return <div {...customProps}>{edge.label}</div>;
}

export default React.memo(HtmlEdge) as typeof HtmlEdge;
