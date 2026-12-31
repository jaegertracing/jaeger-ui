// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';

import { CallOrderBadge } from './CallOrderBadge';
import { getHelpTable } from './OpNode';
import { EDetailLevel } from './options';
import { hopStatisticsLabel } from './edgeLabels';
import { MergedServiceNodeLegend } from './MergedServiceNode';

// The help of the trace graph shows the legend and explains the self time of the level that is shown.
export const getHelpContent = (
  detailLevel: EDetailLevel,
  showCallOrder: boolean,
  hasEdgeLabels: boolean,
  useOtelTerms: boolean
) => {
  const isSpanLevel = detailLevel === EDetailLevel.Span;
  return (
    <div className="TraceGraph--help-content" data-testid="help-content">
      {isSpanLevel ? (
        getHelpTable(useOtelTerms)
      ) : (
        <MergedServiceNodeLegend hasEndpoint={detailLevel === EDetailLevel.Endpoint} />
      )}
      {showCallOrder && (
        <div className="TraceGraph--callOrderLegend">
          <CallOrderBadge callOrderNumber={1} />
          The number of the node in the order in which the nodes were first called
        </div>
      )}
      {hasEdgeLabels && (
        <div className="TraceGraph--edgeLabelLegend">
          <span className="TraceGraph--edgeLabel is-error">{hopStatisticsLabel(3, 1)}</span>
          Calls on the edge, and how many of them failed
        </div>
      )}
      <div>
        <svg width="100%" height={isSpanLevel ? 40 : 60}>
          <line x1="0" y1="10" x2="90" y2="10" className="TraceGraph--legendLine" />
          <text alignmentBaseline="middle" x="100" y="10" className="TraceGraph--legendText">
            {isSpanLevel ? 'ChildOf' : 'Call'}
          </text>
          <line x1="0" y1="30" x2="90" y2="30" className="TraceGraph--legendLine is-nonBlocking" />
          <text alignmentBaseline="middle" x="100" y="30" className="TraceGraph--legendText">
            {isSpanLevel ? 'Non-Blocking' : 'Messages only'}
          </text>
          {!isSpanLevel && (
            <>
              <line x1="0" y1="50" x2="90" y2="50" className="TraceGraph--legendLine is-error" />
              <text alignmentBaseline="middle" x="100" y="50" className="TraceGraph--legendText">
                Failed
              </text>
            </>
          )}
        </svg>
      </div>
      {isSpanLevel ? (
        <div>
          <b>Self time</b> is the total time spent in a span when it was not waiting on children. For example,
          a 10ms span with two 4ms non-overlapping children would have <b>self-time = 10ms - 2 * 4ms = 2ms</b>
          .
        </div>
      ) : (
        <div>
          A service node is the set of spans that one service instance produces while it handles one inbound
          call. A node of the graph stands for one or more service nodes, and its <b>self time</b> is the sum
          of their self times. The self time of a service node is its duration minus the time during which it
          waits for the service nodes that it calls. For example, a node of the graph that stands for two
          service nodes of 10ms, each of which waits 4ms for one call, has{' '}
          <b>self time = 2 * (10ms - 4ms) = 12ms</b>.
        </div>
      )}
    </div>
  );
};
