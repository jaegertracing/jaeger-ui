// Copyright (c) 2019 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';

import { makePathD } from './edgePath';
import { TAnyProps, TRendererUtils, TSetProps } from './types';
import { assignMergeCss, getProps } from './utils';
import { TLayoutEdge } from '../types';

type TProps<U = {}> = {
  getClassName: (name: string) => string;
  layoutEdge: TLayoutEdge<U>;
  markerEndId?: string;
  markerStartId?: string;
  renderUtils: TRendererUtils;
  setOnEdge?: TSetProps<(edge: TLayoutEdge<U>, utils: TRendererUtils) => TAnyProps | null>;
};

function makeIriRef(renderUtils: TRendererUtils, localId: string | undefined) {
  return localId ? `url(#${renderUtils.getGlobalId(localId)})` : localId;
}

function SvgEdge<U = {}>(props: TProps<U>) {
  const { getClassName, layoutEdge, markerEndId, markerStartId, renderUtils, setOnEdge } = props;
  const { pathPoints } = layoutEdge;

  const d = React.useMemo(() => makePathD(pathPoints), [pathPoints]);

  const markerEnd = makeIriRef(renderUtils, markerEndId);
  const markerStart = makeIriRef(renderUtils, markerStartId);
  const customProps = assignMergeCss(
    {
      className: getClassName('SvgEdge'),
    },
    getProps(setOnEdge, layoutEdge, renderUtils)
  );

  return (
    <g>
      <path
        d={d}
        fill="none"
        vectorEffect="non-scaling-stroke"
        markerEnd={markerEnd}
        markerStart={markerStart}
        {...customProps}
      />
    </g>
  );
}

export default React.memo(SvgEdge) as typeof SvgEdge;
