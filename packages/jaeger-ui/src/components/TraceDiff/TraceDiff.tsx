// Copyright (c) 2018 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';

import { getUrl, TDiffRouteParams } from './url';
import TraceDiffGraph from './TraceDiffGraph';
import TraceDiffHeader from './TraceDiffHeader';
import { FetchedTrace, TNil } from '../../types';
import TTraceDiffState from '../../types/TTraceDiffState';
import pluckTruthy from '../../utils/ts/pluckTruthy';
import { useTraces } from '../../hooks/useTraceLoading';

import './TraceDiff.css';
import parseQuery from '../../utils/parseQuery';
import withRouteProps from '../../utils/withRouteProps';
import { useTraceDiffStore } from '../../stores/trace-diff-store';
import SharedTimeline from './SharedTimeline';

type TUrlProps = {
  a: string | undefined;
  b: string | undefined;
  cohort: string[];
};

type TOwnProps = {
  params: TDiffRouteParams & { id?: string };
  search?: string;
};

function syncStates(
  urlValues: TTraceDiffState,
  storeValues: TTraceDiffState,
  hydrateCohort: (newState: TTraceDiffState) => void
) {
  const { a: urlA, b: urlB } = urlValues;
  const { a: storeA, b: storeB } = storeValues;
  if ((urlA ?? null) !== (storeA ?? null) || (urlB ?? null) !== (storeB ?? null)) {
    hydrateCohort(urlValues);
    return;
  }
  const urlCohort = new Set(urlValues.cohort);
  const storeCohort = new Set(storeValues.cohort || []);
  if (urlCohort.size !== storeCohort.size) {
    hydrateCohort(urlValues);
    return;
  }
  const needSync = Array.from(urlCohort).some(id => !storeCohort.has(id));
  if (needSync) {
    hydrateCohort(urlValues);
  }
}

function TraceComparison({ a, b, cohort }: TUrlProps) {
  const tracesData = useTraces(cohort);
  const navigate = useNavigate();
  const [headerHeight, setHeaderHeight] = React.useState(0);
  const headerWrapperElmRef = React.useRef<HTMLDivElement | null>(null);

  const setHeaderHeightCallback = React.useCallback(() => {
    if (headerWrapperElmRef.current && headerWrapperElmRef.current.clientHeight !== undefined) {
      const newHeaderHeight = headerWrapperElmRef.current.clientHeight;
      setHeaderHeight(previousHeight => {
        if (previousHeight !== newHeaderHeight) {
          return newHeaderHeight;
        }
        return previousHeight;
      });
    } else {
      setHeaderHeight(0);
    }
  }, []);

  const diffSetUrl = React.useCallback(
    (change: { newA?: string | TNil; newB?: string | TNil }) => {
      const { newA, newB } = change;
      const url = getUrl({ a: newA || a, b: newB || b, cohort });
      navigate(url);
    },
    [a, b, cohort, navigate]
  );

  const diffSetA = React.useCallback(
    (id: string) => {
      diffSetUrl({ newA: id });
    },
    [diffSetUrl]
  );

  const diffSetB = React.useCallback(
    (id: string) => {
      diffSetUrl({ newB: id });
    },
    [diffSetUrl]
  );

  React.useEffect(() => {
    setHeaderHeightCallback();
  }, [setHeaderHeightCallback]);

  const traceA = React.useMemo(() => (a ? tracesData.get(a) || { id: a } : null), [a, tracesData]);
  const traceB = React.useMemo(() => (b ? tracesData.get(b) || { id: b } : null), [b, tracesData]);
  const cohortData: FetchedTrace[] = React.useMemo(
    () => cohort.map(id => tracesData.get(id) || { id }),
    [cohort, tracesData]
  );

  return (
    <React.Fragment>
      <div key="header" ref={headerWrapperElmRef}>
        <TraceDiffHeader
          key="header"
          a={traceA}
          b={traceB}
          cohort={cohortData}
          diffSetA={diffSetA}
          diffSetB={diffSetB}
        />
      </div>
      <div
        key="graph"
        className="TraceDiff--graphWrapper"
        style={{ '--trace-diff-header-height': `${headerHeight}px` } as React.CSSProperties}
      >
        <TraceDiffGraph a={traceA} b={traceB} />
      </div>
    </React.Fragment>
  );
}

// export for tests
export function getTraceDiffProps(ownProps: TOwnProps): TUrlProps {
  let { a, b, id } = ownProps.params;
  /*
  In v5, the route pattern /trace/:a?\.\.\.":b? 
  tells the router to split the path segment at ... automatically, 
  giving the component two separate params.
  But in v6, that regex-style pattern is not supported, so the route never matched. 
  We replaced it with /trace/:id, which gives a single param: params.id = '73b4e476...9c18cb9d'.
  This code then manually splits that string on ... to get a and b
  */
  if (!a && id && id.includes('...')) {
    const parts = id.split('...');
    a = parts[0] || undefined;
    b = parts[1] || undefined;
  }
  const { cohort: origCohort = [] } = parseQuery(ownProps.search || '');
  const fullCohortSet: Set<string> = new Set(pluckTruthy([a, b].concat(origCohort)));
  const cohort: string[] = Array.from(fullCohortSet);
  return { a, b, cohort };
}

export function TraceDiffImpl({ a, b, cohort, search }: TUrlProps & TOwnProps) {
  const traceDiffState = useTraceDiffStore(
    useShallow(s => ({
      a: s.a,
      b: s.b,
      cohort: s.cohort,
    }))
  );
  React.useEffect(() => {
    syncStates({ a, b, cohort }, traceDiffState, useTraceDiffStore.getState().hydrateCohort);
  }, [a, b, cohort, traceDiffState]);

  if (new URLSearchParams(search).get('view') === 'timeline') {
    return <SharedTimeline cohort={cohort} />;
  }
  return <TraceComparison a={a} b={b} cohort={cohort} />;
}

function TraceDiffRoute(props: TOwnProps) {
  const { a, b, cohort: rawCohort } = getTraceDiffProps(props);
  const cohortKey = JSON.stringify(rawCohort);
  // Stabilize cohort by value across search-only URL changes (e.g. ?uiFind=),
  // so cohortData and diffSetUrl/diffSetA/diffSetB do not invalidate TraceDiffHeader's memo.
  const cohort = React.useMemo<string[]>(() => JSON.parse(cohortKey), [cohortKey]);
  return <TraceDiffImpl {...props} a={a} b={b} cohort={cohort} />;
}

export default withRouteProps(TraceDiffRoute);
