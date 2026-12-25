// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { Button } from 'antd';
import { Link, useNavigate } from 'react-router-dom';

import ResultItemTitle from './ResultItemTitle';
import { getUrl } from '../../TraceDiff/url';
import { getTracePageLink } from '../../TracePage/url';

import { TraceSummary } from '../../../types/trace-summary';

import './DiffSelection.css';

type Props = {
  toggleComparison: (traceID: string, isInDiffCohort: boolean) => void;
  traces: TraceSummary[];
  hideSelectedItems?: boolean;
  onClearAll?: () => void;
};

const CTA_MESSAGE = (
  <h2 className="ub-m0 DiffSelection--heading">Compare traces by selecting result items</h2>
);

export default function DiffSelection({
  toggleComparison,
  traces,
  hideSelectedItems = false,
  onClearAll,
}: Props) {
  const navigate = useNavigate();
  const cohort = traces.map(t => t.traceID);
  const compareHref = cohort.length > 1 ? getUrl({ cohort }) : null;
  const timelineHref = cohort.length > 1 ? getUrl({ cohort }, 'timeline') : null;

  const compareBtn = (
    <Button disabled={cohort.length < 2} htmlType="button" type="primary">
      Compare Traces
    </Button>
  );

  return (
    <div className={`DiffSelection ${traces.length ? 'is-non-empty' : ''}`}>
      {traces.length > 0 && !hideSelectedItems && (
        <div className="DiffSelection--selectedItems">
          {traces.map(summary => (
            <ResultItemTitle
              key={summary.traceID}
              duration={summary.duration}
              error={undefined}
              isInDiffCohort
              linkTo={getTracePageLink(summary.traceID)}
              state={undefined}
              targetBlank
              toggleComparison={toggleComparison}
              traceID={summary.traceID}
              traceName={summary.traceName}
            />
          ))}
        </div>
      )}
      <div className="DiffSelection--message">
        {traces.length > 0 ? (
          <h2 className="ub-m0 DiffSelection--heading">{cohort.length} Selected for comparison</h2>
        ) : (
          CTA_MESSAGE
        )}
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          {traces.length > 0 && (
            <Button htmlType="button" onClick={onClearAll}>
              Deselect All
            </Button>
          )}
          {compareHref ? <Link to={compareHref}>{compareBtn}</Link> : compareBtn}
          <Button disabled={!timelineHref} onClick={() => timelineHref && navigate(timelineHref)}>
            View Timeline
          </Button>
        </div>
      </div>
    </div>
  );
}
