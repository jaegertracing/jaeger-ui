// Copyright (c) 2018 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React, { useMemo, useEffect } from 'react';
import { cacheAs, Digraph, LayoutManager } from '@jaegertracing/plexus';
import cx from 'classnames';
import { Link, useLocation } from 'react-router-dom';
import getConfig from '../../../utils/config/get-config';
import { getTargetEmptyOrBlank } from '../../../utils/config/get-target';
import prefixUrl from '../../../utils/prefix-url';

import renderNode, { getNodeEmphasisRenderer } from './renderNode';
import { getUiFindVertexKeys, getEdgesAndVertices } from './traceDiffGraphUtils';
import ErrorMessage from '../../common/ErrorMessage';
import LoadingIndicator from '../../common/LoadingIndicator';
import UiFindInput, { parseUiFind, TExtractUiFindFromStateReturn } from '../../common/UiFindInput';
import { fetchedState } from '../../../constants';
import denseMemberSpans from '../../../model/trace-dag/denseMemberSpans';
import { FetchedTrace, TNil } from '../../../types';

import './TraceDiffGraph.css';

type Props = {
  a: FetchedTrace | TNil;
  b: FetchedTrace | TNil;
} & TExtractUiFindFromStateReturn;

const { classNameIsSmall, scaleOpacity, scaleStrokeOpacity } = Digraph.propsFactories;

export const UnconnectedTraceDiffGraph: React.FC<Props> = React.memo(props => {
  const { a, b, uiFind = '' } = props;

  const layoutManager = useMemo(() => new LayoutManager({ useDotEdges: true, splines: 'polyline' }), []);
  const cacheAsFn = useMemo(() => cacheAs.makeScope(), []);

  useEffect(() => {
    // componentWillUnmount lifecycle equivalent
    return () => {
      layoutManager.stopAndRelease();
    };
  }, [layoutManager]);

  if (!a || !b) {
    return (
      <div className="TraceDiffGraph--emptyState" data-testid="trace-diff-empty-state">
        <div className="TraceDiffGraph--emptyStateContent">
          <div className="TraceDiffGraph--emptyStateHeader">
            <div className="TraceDiffGraph--traceA">A</div>
            <div className="TraceDiffGraph--separator" />
            <div className="TraceDiffGraph--traceB">B</div>
          </div>
          <h1 className="TraceDiffGraph--emptyStateTitle">At least two Traces are needed</h1>
          <p className="ub-tx-center">
            Select traces using the dropdowns above or from the search results page
          </p>
          <div className="TraceDiffGraph--emptyStateActions">
            <Link
              to={prefixUrl('/search')}
              className="TraceDiffGraph--emptyStateButton"
              data-testid="go-to-search-button"
            >
              Go to Search
            </Link>
            <button
              type="button"
              className="TraceDiffGraph--helpButton"
              data-testid="learn-how-button"
              onClick={() => {
                const helpLink = getConfig().traceDiff?.helpLink;
                if (helpLink) {
                  window.open(helpLink, getTargetEmptyOrBlank());
                }
              }}
            >
              Learn how to compare traces
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (a.error || b.error) {
    return (
      <div className="TraceDiffGraph--errorsWrapper">
        {a.error && (
          <ErrorMessage className="ub-my4" error={a.error} messageClassName="TraceDiffGraph--errorMessage" />
        )}
        {b.error && (
          <ErrorMessage className="ub-my4" error={b.error} messageClassName="TraceDiffGraph--errorMessage" />
        )}
      </div>
    );
  }

  if (a.state === fetchedState.LOADING || b.state === fetchedState.LOADING) {
    return <LoadingIndicator className="u-mt-vast" centered />;
  }

  const aData = a.data;
  const bData = b.data;

  if (!aData || !bData) {
    return <div className="TraceDiffGraph--graphWrapper" />;
  }

  const { edges, vertices } = getEdgesAndVertices(aData, bData);
  const keys = getUiFindVertexKeys(uiFind, vertices, denseMemberSpans);
  const dagClassName = cx('TraceDiffGraph--dag', { 'is-uiFind-mode': !!uiFind });
  const inputProps: Record<string, string | undefined> = {
    className: 'TraceDiffGraph--uiFind',
    suffix: uiFind.length ? String(keys.size) : undefined,
  };

  return (
    <div className="TraceDiffGraph--graphWrapper">
      <Digraph
        // `key` is necessary to see updates to the graph when a or b changes
        // TODO(joe): debug this issue in Digraph
        key={`${a.id} vs ${b.id}`}
        minimap
        zoom
        className={dagClassName}
        minimapClassName="u-miniMap"
        layoutManager={layoutManager}
        measurableNodesKey="nodes"
        layers={[
          {
            key: 'emphasis-nodes',
            layerType: 'svg',
            renderNode: getNodeEmphasisRenderer(keys),
          },
          {
            key: 'edges',
            layerType: 'svg',
            edges: true,
            defs: [{ localId: 'arrow' }],
            markerEndId: 'arrow',
            setOnContainer: cacheAsFn('edges/container', [
              scaleOpacity,
              scaleStrokeOpacity,
              { stroke: '#444' },
            ]),
          },
          {
            renderNode,
            key: 'nodes',
            measurable: true,
            layerType: 'html',
          },
        ]}
        setOnGraph={[classNameIsSmall, { style: { position: 'static' } }]}
        edges={edges}
        vertices={vertices}
      />
      <UiFindInput inputProps={inputProps} />
    </div>
  );
});

type TExternalProps = Omit<Props, 'uiFind'>;

export default function TraceDiffGraph(props: TExternalProps) {
  const { search } = useLocation();
  return <UnconnectedTraceDiffGraph {...props} uiFind={parseUiFind(search)} />;
}
