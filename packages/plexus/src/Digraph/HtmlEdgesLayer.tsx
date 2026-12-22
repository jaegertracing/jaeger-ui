// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';

import HtmlEdges from './HtmlEdges';
import HtmlLayer from './HtmlLayer';
import { TExposedGraphState, TStandaloneEdgesLayer } from './types';

type TProps<T = {}, U = {}> = Omit<
  Extract<TStandaloneEdgesLayer<T, U>, { layerType: 'html' }>,
  'edges' | 'layerType' | 'key'
> & {
  getClassName: (name: string) => string;
  graphState: TExposedGraphState<T, U>;
  standalone?: boolean;
};

const HtmlEdgesLayer = <T = {}, U = {}>(props: TProps<T, U>) => {
  const { getClassName, graphState, renderEdge, setOnEdge } = props;
  const { layoutEdges, renderUtils } = graphState;

  if (!layoutEdges) {
    return null;
  }

  return (
    <HtmlLayer {...props} classNamePart="HtmlEdgesLayer">
      <HtmlEdges
        getClassName={getClassName}
        layoutEdges={layoutEdges}
        renderEdge={renderEdge}
        renderUtils={renderUtils}
        setOnEdge={setOnEdge}
      />
    </HtmlLayer>
  );
};

export default React.memo(HtmlEdgesLayer) as typeof HtmlEdgesLayer;
