// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';

import HtmlEdge from './HtmlEdge';
import { TAnyProps, TRenderEdgeFn, TRendererUtils, TSetProps } from './types';
import { TLayoutEdge } from '../types';
import { isSamePropSetter } from './utils';

type TProps<U = {}> = {
  getClassName: (name: string) => string;
  layoutEdges: TLayoutEdge<U>[];
  renderEdge?: TRenderEdgeFn<U>;
  renderUtils: TRendererUtils;
  setOnEdge?: TSetProps<(edge: TLayoutEdge<U>, utils: TRendererUtils) => TAnyProps | null>;
};

function HtmlEdges<U = {}>(props: TProps<U>) {
  const { getClassName, layoutEdges, renderEdge, renderUtils, setOnEdge } = props;
  return layoutEdges.map(edge => (
    <HtmlEdge
      key={`${edge.edge.from}\v${edge.edge.to}`}
      getClassName={getClassName}
      layoutEdge={edge}
      renderEdge={renderEdge}
      renderUtils={renderUtils}
      setOnEdge={setOnEdge}
    />
  ));
}

export default React.memo(HtmlEdges, (prevProps, nextProps) => {
  return (
    prevProps.getClassName === nextProps.getClassName &&
    prevProps.layoutEdges === nextProps.layoutEdges &&
    prevProps.renderEdge === nextProps.renderEdge &&
    prevProps.renderUtils === nextProps.renderUtils &&
    isSamePropSetter(prevProps.setOnEdge, nextProps.setOnEdge)
  );
}) as unknown as typeof HtmlEdges;
