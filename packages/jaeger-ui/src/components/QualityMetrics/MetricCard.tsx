// Copyright (c) 2020 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { Tooltip } from 'antd';

import CircularProgressbar from '../common/CircularProgressbar';
import NewWindowIcon from '../common/NewWindowIcon';
import DetailsCard from '../common/DetailsCard';
import { TColumnDefs } from '../common/DetailsCard/types';
import CountCard from './CountCard';

import { TQualityMetrics } from './types';

import './MetricCard.css';

type TProps = {
  metric: TQualityMetrics['metrics'][0];
};

const dividToFixedFloorPercentage = (pass: number, fail: number) => {
  if (pass + fail === 0) return '0.0%';
  const str = `${(pass / (pass + fail)) * 100}.0`;
  return `${str.substring(0, str.indexOf('.') + 2)}%`;
};

const MetricCard: React.FC<TProps> = ({ metric }) => {
  const {
    name,
    description,
    metricDocumentationLink,
    passCount,
    passExamples,
    failureCount,
    failureExamples,
    exemptionCount,
    exemptionExamples,
    details,
  } = metric;

  return (
    <div className="MetricCard">
      <div className="MetricCard--CircularProgressbarWrapper">
        <CircularProgressbar
          backgroundHue={passCount === 0 && failureCount > 0 ? 0 : undefined}
          decorationHue={passCount === 0 ? 0 : 120}
          maxValue={passCount + failureCount || 1}
          text={dividToFixedFloorPercentage(passCount, failureCount)}
          value={passCount}
        />
      </div>
      <div className="MetricCard--Body">
        <span className="MetricCard--TitleHeader">
          {name}{' '}
          <Tooltip arrow={{ pointAtCenter: true }} title="Metric Documentation">
            <a
              aria-label={`${name} documentation in a new window`}
              href={metricDocumentationLink}
              target="_blank"
              rel="noreferrer noopener"
            >
              <NewWindowIcon />
            </a>
          </Tooltip>
        </span>
        <p className="MetricCard--Description">{description}</p>
        <div className="MetricCard--CountsWrapper">
          <CountCard count={passCount} examples={passExamples} title="Passing" />
          <CountCard count={failureCount} examples={failureExamples} title="Failing" />
          <CountCard count={exemptionCount} examples={exemptionExamples} title="Exemptions" />
        </div>
        {details &&
          details.map(
            detail =>
              Boolean(detail.rows && detail.rows.length) && (
                <DetailsCard
                  key={`${detail.description}${JSON.stringify(detail.columns)}`}
                  className="MetricCard--Details"
                  collapsible
                  columnDefs={detail.columns as TColumnDefs}
                  description={detail.description}
                  details={detail.rows}
                  header={detail.header || 'Details'}
                />
              )
          )}
      </div>
    </div>
  );
};

export default React.memo(MetricCard);
