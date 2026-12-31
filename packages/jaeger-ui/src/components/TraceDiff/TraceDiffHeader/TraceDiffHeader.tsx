// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { Popover } from 'antd';

import BrowseRecentTraces from './BrowseRecentTraces';
import CohortTable from './CohortTable';
import TraceHeader from './TraceHeader';
import TraceIdInput from './TraceIdInput';

import { FetchedTrace, TNil } from '../../../types';

import './TraceDiffHeader.css';

type Props = {
  a: FetchedTrace | TNil;
  b: FetchedTrace | TNil;
  cohort: FetchedTrace[];
  diffSetA: (traceId: string) => void;
  diffSetB: (traceId: string) => void;
};

const TraceDiffHeader: React.FC<Props> = ({ a, b, cohort, diffSetA, diffSetB }) => {
  const [tableVisible, setTableVisible] = React.useState<('a' | 'b') | null>(null);

  const toggleTable = (which: 'a' | 'b', visible: boolean) => {
    setTableVisible(visible ? which : null);
  };

  const diffSetTrace = (which: 'a' | 'b', id: string) => {
    if (which === 'a') {
      diffSetA(id);
    } else {
      diffSetB(id);
    }
    setTableVisible(null);
  };

  const toggleTableA = (visible: boolean) => toggleTable('a', visible);
  const toggleTableB = (visible: boolean) => toggleTable('b', visible);
  const boundDiffSetA = (id: string) => diffSetTrace('a', id);
  const boundDiffSetB = (id: string) => diffSetTrace('b', id);

  const {
    data: aData = undefined,
    id: aId = undefined,
    state: aState = undefined,
    error: aError = undefined,
  } = a || {};
  const {
    data: bData = undefined,
    id: bId = undefined,
    state: bState = undefined,
    error: bError = undefined,
  } = b || {};

  const selection: Record<string, { label: 'A' | 'B' }> = {};
  if (aId) selection[aId] = { label: 'A' };
  if (bId) selection[bId] = { label: 'B' };

  const cohortTableA = (
    <React.Fragment>
      <CohortTable cohort={cohort} current={aId} selectTrace={boundDiffSetA} selection={selection} />
      <BrowseRecentTraces isOpen={tableVisible === 'a'} selectTrace={boundDiffSetA} />
    </React.Fragment>
  );
  const cohortTableB = (
    <React.Fragment>
      <CohortTable cohort={cohort} current={bId} selectTrace={boundDiffSetB} selection={selection} />
      <BrowseRecentTraces isOpen={tableVisible === 'b'} selectTrace={boundDiffSetB} />
    </React.Fragment>
  );

  return (
    <header className="TraceDiffHeader">
      <div className="TraceDiffHeader--labelItem">
        <h1 className="TraceDiffHeader--label">A</h1>
      </div>
      <Popover
        classNames={{ root: 'TraceDiffHeader--popover' }}
        trigger="click"
        placement="bottomLeft"
        title={<TraceIdInput selectTrace={boundDiffSetA} />}
        content={cohortTableA}
        open={tableVisible === 'a'}
        onOpenChange={toggleTableA}
        // Keep popup content receiving isOpen={false} while closed (otherwise Ant Design caches it).
        fresh
      >
        <div className="TraceDiffHeader--traceSection">
          <TraceHeader
            duration={aData?.duration}
            error={aError}
            startTime={aData?.startTime}
            state={aState}
            totalSpans={aData?.spans?.length}
            traceID={aId}
            traceName={aData?.traceName}
          />
        </div>
      </Popover>
      <div className="TraceDiffHeader--divider">
        <div className="TraceDiffHeader--vsContainer" data-testid="vs-separator">
          <span className="TraceDiffHeader--vsLabel">VS</span>
        </div>
      </div>
      <div className="TraceDiffHeader--labelItem">
        <h1 className="TraceDiffHeader--label">B</h1>
      </div>
      <Popover
        classNames={{ root: 'TraceDiffHeader--popover' }}
        trigger="click"
        placement="bottomLeft"
        title={<TraceIdInput selectTrace={boundDiffSetB} />}
        content={cohortTableB}
        open={tableVisible === 'b'}
        onOpenChange={toggleTableB}
        fresh
      >
        <div className="TraceDiffHeader--traceSection">
          <TraceHeader
            duration={bData?.duration}
            error={bError}
            startTime={bData?.startTime}
            state={bState}
            totalSpans={bData?.spans?.length}
            traceID={bId}
            traceName={bData?.traceName}
          />
        </div>
      </Popover>
    </header>
  );
};

export default React.memo(TraceDiffHeader);
