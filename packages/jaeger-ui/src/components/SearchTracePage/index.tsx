// Copyright (c) 2026 The Jaeger Authors.
// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import { useState, useCallback, useMemo, useEffect } from 'react';

import { Tabs, Tooltip } from 'antd';
import { IoSearch, IoCloudUpload } from 'react-icons/io5';
import { LuPanelLeftClose } from 'react-icons/lu';
import { useLocation, useNavigate } from 'react-router-dom';

import { useConfig } from '../../hooks/useConfig';
import { ALL_SERVICES } from '../../constants/search-form';

import SearchForm from './SearchForm';
import SearchResults from './SearchResults';
import {
  getUrlState,
  searchQueryFromUrl,
  searchQueryToUrlState,
  getUrl,
  isSameQuery,
  isQueryEmpty,
} from './url';
import ErrorMessage from '../common/ErrorMessage';
import { toApiError } from '../../types/api-error';
import type { ApiError } from '../../types/api-error';
import type { TraceSummary } from '../../types/trace-summary';
import FileLoader from './FileLoader';
import { useUploadedTraces } from './useUploadedTraces';
import { traceIDsFromUrlState, useUrlTraces } from './useUrlTraces';
import VerticalResizer from '../common/VerticalResizer';
import { useSearchPanelStore, PANEL_WIDTH_MIN, PANEL_WIDTH_MAX } from './search-panel-store';

import './index.css';
import JaegerLogo from '../../img/jaeger-logo.svg';
import withRouteProps from '../../utils/withRouteProps';
import { toTraceIdHex } from '../../utils/trace-id';
import { useTraceDiffStore } from '../../stores/trace-diff-store';
import { useEmbeddedState } from '../../stores/embedded-store';
import { useShallow } from 'zustand/react/shallow';
import { useSearchTraces } from '../../hooks/useTraceDiscovery';

// export for tests
export function SearchTracePageImpl() {
  const embedded = useEmbeddedState();

  const config = useConfig();
  const { backendCapabilities } = config;

  const location = useLocation();
  const urlQueryParams = useMemo(() => {
    const query = getUrlState(location.search);
    return Object.keys(query).length > 0 ? query : null;
  }, [location.search]);

  const searchQuery = useMemo(() => searchQueryFromUrl(location.search), [location.search]);

  // Trace IDs in the URL are a query of their own: they name the results instead of describing
  // a search for them. searchQueryFromUrl() returns null for such a URL, so the page is only the
  // homepage when neither form is present.
  const urlTraceIDs = useMemo(() => traceIDsFromUrlState(urlQueryParams), [urlQueryParams]);

  const { uploadedSummaries, uploadedRawTraces, handleTracesLoaded } = useUploadedTraces();

  // An ID that names an uploaded trace is not fetched. The upload already supplies the summary, and
  // a fetch through another spelling of the ID would write the backend's copy over the uploaded one
  // in the ['trace', id] cache the two share, while the trace page still treats it as an upload.
  // Hex is case-insensitive and toTraceIdHex() keeps the case it was given, so both sides are
  // lowered before they are compared.
  const uploadedTraceIDSet = useMemo(
    () => new Set(uploadedSummaries.map(summary => summary.traceID.toLowerCase())),
    [uploadedSummaries]
  );
  const urlTraceIDsToLoad = useMemo(
    () => urlTraceIDs.filter(traceID => !uploadedTraceIDSet.has(toTraceIdHex(traceID).toLowerCase())),
    [urlTraceIDs, uploadedTraceIDSet]
  );

  const {
    summaries: urlTraceSummaries,
    errors: traceLookupErrors,
    loading: loadingUrlTraces,
  } = useUrlTraces(urlTraceIDsToLoad);

  const isHomepage = searchQuery === null && urlTraceIDs.length === 0;

  const navigate = useNavigate();

  // An "all services" link opened against a deployment whose storage requires a service
  // name cannot be served: the sentinel is dropped when the request is built, so the
  // search would go out unscoped and come back empty with nothing to explain why. Skip it
  // and say so instead. The URL is left as it is — rewriting it would destroy the link the
  // user was given, and it works again against a deployment that supports the query.
  // Only a filter search is restricted. An ID query does not go through the search endpoint, so
  // the capability cannot stop it, and the error must not take the results area from it.
  const allServicesUnsupported = Boolean(
    urlTraceIDs.length === 0 &&
    searchQuery?.service === ALL_SERVICES &&
    !backendCapabilities?.searchWithoutServiceName
  );

  // A URL that names trace IDs is skipped rather than passed as null: null makes the hook
  // subscribe to the most recent cached search, whose results would then be merged into the
  // IDs' results and whose query would be restored over the URL by the effect below.
  const {
    data: searchData,
    isFetching: loadingTraces,
    error: searchError,
  } = useSearchTraces(searchQuery, { skip: allServicesUnsupported || urlTraceIDs.length > 0 });

  // When the user returns to /search via TopNav (URL loses query params), restore the URL
  // from the cached query so the address bar remains shareable and bookmarkable.
  // replace:true avoids adding a spurious history entry.
  // isQueryEmpty guards against navigating to a URL that would still parse as null,
  // which would re-trigger this effect on the next render.
  useEffect(() => {
    if (isHomepage && searchData?.query && !isQueryEmpty(searchData.query)) {
      navigate(getUrl(searchQueryToUrlState(searchData.query)), { replace: true });
    }
  }, [isHomepage, searchData?.query, navigate]);

  // Upgrade legacy URLs that carry only `lookback` without `start`/`end`
  // (e.g. links from HotROD). searchQueryFromUrl derives the timestamps in
  // memory so the API call succeeds, then we rewrite the URL to the canonical
  // form so the link becomes repeatable and shareable.
  // An ID URL is left alone: searchQueryToUrlState() carries no trace IDs, so rewriting it would
  // drop them and turn the link into a plain service search.
  const rawUrlState = useMemo(() => getUrlState(location.search), [location.search]);
  useEffect(() => {
    if (
      urlTraceIDs.length === 0 &&
      searchQuery?.start &&
      searchQuery?.end &&
      !rawUrlState.start &&
      !rawUrlState.end
    ) {
      navigate(getUrl(searchQueryToUrlState(searchQuery)), { replace: true });
    }
  }, [urlTraceIDs, searchQuery, rawUrlState, navigate]);

  // spanLinks is keyed by the trace ID as the URL spelled it, which may be a short hex or a
  // base64 form, while a summary carries the canonical ID the backend returned. SearchResults
  // looks the links up by the summary's ID, so the keys are converted the same way the fetch
  // converts them.
  const spanLinks = useMemo(() => {
    const links = urlQueryParams?.spanLinks;
    if (!links) return undefined;
    // Two spellings of one trace collapse to one key, so their selections are joined the way
    // getUrlState() already joins repeated span params for a single trace.
    const merged = new Map<string, string>();
    Object.entries(links).forEach(([traceID, spanIDs]) => {
      const key = toTraceIdHex(traceID);
      const prior = merged.get(key);
      merged.set(key, prior ? `${prior} ${spanIDs}` : spanIDs);
    });
    return Object.fromEntries(merged);
  }, [urlQueryParams]);

  // Merge API, uploaded and URL-requested summaries, deduplicating by traceID. Precedence runs
  // API results, then uploads, then the traces the URL named by ID.
  // Duplicates arise when the same file is uploaded twice or an uploaded trace also appears
  // in API results; without dedup the list gets duplicate React keys and may render incorrectly.
  // `seen` is updated as each uploaded entry is accepted so duplicates within uploads are
  // also removed (not just duplicates between uploads and API results).
  //
  // uploadedTraceIDs is derived from uniqueUploaded (not all uploadedSummaries) so that
  // traces present in both API results and uploads are not incorrectly badged as "Uploaded"
  // — the API result takes precedence and the badge should not appear on it.
  const { traceSummaries, uploadedTraceIDs } = useMemo(() => {
    const apiTraceSummaries = searchData?.results ?? [];
    const seen = new Set(apiTraceSummaries.map(s => s.traceID));
    const dedupe = (summaries: TraceSummary[]) =>
      summaries.filter(s => {
        if (seen.has(s.traceID)) return false;
        seen.add(s.traceID);
        return true;
      });
    // Uploads are deduplicated before the URL lookups: FileLoader and useTraces share the
    // ['trace', id] cache, so an ID naming an uploaded trace is answered from that cache, and the
    // upload has to win the tie or the same data would lose its Uploaded badge.
    const uniqueUploaded = dedupe(uploadedSummaries);
    const uniqueUrlTraces = dedupe(urlTraceSummaries);
    return {
      traceSummaries: [...apiTraceSummaries, ...uniqueUploaded, ...uniqueUrlTraces],
      uploadedTraceIDs: new Set(uniqueUploaded.map(s => s.traceID)),
    };
  }, [searchData, urlTraceSummaries, uploadedSummaries]);

  const [activeTab, setActiveTab] = useState<'searchForm' | 'fileLoader'>('searchForm');

  const { panelWidth, collapsed, setPanelWidth, setCollapsed } = useSearchPanelStore(
    useShallow(s => ({
      panelWidth: s.panelWidth,
      collapsed: s.collapsed,
      setPanelWidth: s.setPanelWidth,
      setCollapsed: s.setCollapsed,
    }))
  );

  const maxTraceDuration = useMemo(
    () => Math.max(0, ...traceSummaries.map(t => t.duration)),
    [traceSummaries]
  );

  // On Search: when we click "add to compare" / remove, we write that list
  // straight into the store. So the list is not only updated when the
  // tracediff is open - search updates it itself.
  //
  // On compare page: the browser URL is what we trust for that view.
  // When that screen loads, we compare URL vs store and, if they differ,
  // we copy the URL into the store so everything matches.
  //
  // So in normal use: search fills the list from clicks; compare corrects
  // the list from the URL when we open it. TopNav reads the store to build
  // the Compare link - same list search is using. Having both URL
  // and store can sound like two sources of truth. The idea is: URL wins
  // when we are on compare; while we are on Search, the list in the store
  // is whatever we set with the ui actions, not something that only updates
  // when we open the compare page.
  const { addTraceToCohort, removeTraceFromCohort } = useTraceDiffStore(
    useShallow(s => ({
      addTraceToCohort: s.addTraceToCohort,
      removeTraceFromCohort: s.removeTraceFromCohort,
    }))
  );
  const cohortIDs = useTraceDiffStore(s => s.cohort);
  const cohortSummaries = useTraceDiffStore(s => s.cohortSummaries);

  const diffCohort = useMemo(() => {
    const summaryMap = new Map(traceSummaries.map(s => [s.traceID, s]));
    return cohortIDs.flatMap(id => {
      const s = summaryMap.get(id) ?? cohortSummaries.get(id);
      return s ? [s] : [];
    });
  }, [cohortIDs, cohortSummaries, traceSummaries]);

  const { disableFileUploadControl } = config;

  // Computed synchronously so the loading indicator shows on the first render after Back
  // navigation, before the new keyed-cache fetch completes and searchData is updated.
  const isStale = Boolean(searchQuery && searchData?.query && !isSameQuery(searchQuery, searchData.query));

  const errors: ApiError[] = [];
  if (allServicesUnsupported) {
    errors.push({
      message:
        'This link searches across all services, which the storage backend of this Jaeger ' +
        'deployment does not support. Select a service to search.',
    });
  } else if (searchError) {
    // Keep the HTTP details so ErrorMessage shows the Status, URL, Query, and body rows.
    errors.push(toApiError(searchError));
  }

  // Only the first URL lookup blocks the results area. Once one trace or one failure is in hand it
  // is rendered, so a slow ID cannot hide the lookups that finished, the uploads or a search.
  const awaitingFirstUrlTrace =
    loadingUrlTraces && traceSummaries.length === 0 && traceLookupErrors.length === 0;

  const hasTraceResults = traceSummaries.length > 0;
  const showErrors = errors.length > 0 && !loadingTraces;
  const showLogo = isHomepage && !hasTraceResults && !loadingTraces && !errors.length && !embedded;

  const tabItems = [];
  // Search tab is always shown; trace-result loading is shown in SearchResults
  tabItems.push({
    label: 'Search',
    key: 'searchForm',
    children: <SearchForm key={JSON.stringify(urlQueryParams)} />,
  });
  if (!disableFileUploadControl) {
    tabItems.push({
      label: 'Upload',
      key: 'fileLoader',
      children: <FileLoader onTracesLoaded={handleTracesLoaded} />,
    });
  }

  const openPanel = useCallback(
    (tab: 'searchForm' | 'fileLoader') => {
      setActiveTab(tab);
      setCollapsed(false);
    },
    [setCollapsed]
  );

  return (
    <div className="SearchTracePage--row">
      {!embedded && collapsed && (
        <div className="SearchTracePage--collapsedPanel">
          <Tooltip title="Search" placement="right">
            <button
              type="button"
              className="SearchTracePage--iconBtn"
              onClick={() => openPanel('searchForm')}
              aria-label="Open search panel"
            >
              <IoSearch />
            </button>
          </Tooltip>
          {!disableFileUploadControl && (
            <Tooltip title="Upload" placement="right">
              <button
                type="button"
                className="SearchTracePage--iconBtn"
                onClick={() => openPanel('fileLoader')}
                aria-label="Open upload panel"
              >
                <IoCloudUpload />
              </button>
            </Tooltip>
          )}
        </div>
      )}
      {!embedded && !collapsed && (
        <div
          className="SearchTracePage--column SearchTracePage--panelColumn"
          style={{ width: `${panelWidth * 100}%` }}
        >
          <div className="SearchTracePage--find">
            <Tabs
              activeKey={activeTab}
              onChange={key => setActiveTab(key as 'searchForm' | 'fileLoader')}
              size="large"
              items={tabItems}
              tabBarExtraContent={{
                right: (
                  <Tooltip title="Collapse panel" placement="right">
                    <button
                      type="button"
                      className="SearchTracePage--collapseBtn"
                      onClick={() => setCollapsed(true)}
                      aria-label="Collapse search panel"
                    >
                      <LuPanelLeftClose />
                    </button>
                  </Tooltip>
                ),
              }}
            />
          </div>
        </div>
      )}
      {!embedded && !collapsed && (
        <VerticalResizer
          min={PANEL_WIDTH_MIN}
          max={PANEL_WIDTH_MAX}
          onChange={setPanelWidth}
          position={panelWidth}
        />
      )}
      <div className="SearchTracePage--column SearchTracePage--resultsColumn">
        {showErrors && (
          <div className="js-test-error-message">
            <h2>There was an error loading traces: </h2>
            {errors.map(err => (
              <ErrorMessage key={typeof err === 'string' ? err : err.message} error={err} />
            ))}
          </div>
        )}
        {!showErrors && (
          // SearchResults is wrapped with withRouteProps, so its prop types aren't visible to TS.
          <SearchResults
            {...({
              addTraceToCohort,
              removeTraceFromCohort,
              diffCohort,
              disableComparisons: !!embedded,
              hideGraph: Boolean(embedded?.searchHideGraph),
              loading: loadingTraces || isStale || awaitingFirstUrlTrace,
              maxTraceDuration,
              showStandaloneLink: Boolean(embedded),
              skipMessage: isHomepage,
              spanLinks,
              searchLatency: searchData?.searchLatency,
              traceSummaries,
              traceLookupErrors,
              uploadedTraceIDs,
              rawTraces: uploadedRawTraces,
            } as any)}
          />
        )}
        {showLogo && (
          <img className="SearchTracePage--logo js-test-logo" alt="" src={JaegerLogo} width="400" />
        )}
      </div>
    </div>
  );
}

export default withRouteProps(SearchTracePageImpl);
