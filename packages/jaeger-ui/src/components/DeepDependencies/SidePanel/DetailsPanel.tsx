// Copyright (c) 2020 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { Tooltip } from 'antd';
import { useLocation } from 'react-router-dom';

import BreakableText from '../../common/BreakableText';
import DetailsCard from '../../common/DetailsCard';
import LoadingIndicator from '../../common/LoadingIndicator';
import NewWindowIcon from '../../common/NewWindowIcon';
import VerticalResizer from '../../common/VerticalResizer';
import { jaegerClient } from '../../../api/v3/client';
import { TDecoration } from '../../../model/path-agnostic-decorations';
import stringSupplant from '../../../utils/stringSupplant';
import {
  getAtPath,
  supplantPath,
  supplantUrl,
  TFilledPath,
} from '../../../model/path-agnostic-decorations/template';
import usePathAgnosticDecoration from '../../../hooks/usePathAgnosticDecoration';

import { TPathAgnosticDecorationSchema } from '../../../model/path-agnostic-decorations/types';
import { TColumnDefs, TDetails } from '../../common/DetailsCard/types';

import './DetailsPanel.css';

type TProps = TDecoration & {
  decorationSchema: TPathAgnosticDecorationSchema;
  service: string;
  operation?: string | string[] | null;
};

type TState = {
  columnDefs?: TColumnDefs;
  details?: TDetails;
  detailsErred?: boolean;
  detailsLoading?: boolean;
  width?: number;
};

function UnconnectedDetailsPanelImpl(props: TProps) {
  const [state, setState] = React.useState<TState>({});
  const isFirstRender = React.useRef(true);

  const { decorationSchema, operation: _op, service } = props;
  const { detailUrl, detailPath, detailColumnDefPath, opDetailUrl, opDetailPath, opDetailColumnDefPath } =
    decorationSchema;

  const fetchDetails = React.useCallback(
    (signal: AbortSignal) => {
      const operation = _op && !Array.isArray(_op) ? _op : undefined;

      let fetchUrl: string | undefined;
      let getDetailPath: TFilledPath | undefined;
      let getDefPath: TFilledPath | undefined;

      if (opDetailUrl && opDetailPath && operation) {
        fetchUrl = supplantUrl(opDetailUrl, { service, operation });
        getDetailPath = supplantPath(opDetailPath, { service, operation });
        getDefPath = opDetailColumnDefPath
          ? supplantPath(opDetailColumnDefPath, { service, operation })
          : undefined;
      } else if (detailUrl && detailPath) {
        fetchUrl = supplantUrl(detailUrl, { service });
        getDetailPath = supplantPath(detailPath, { service });
        getDefPath = detailColumnDefPath ? supplantPath(detailColumnDefPath, { service }) : undefined;
      }

      if (!fetchUrl || !getDetailPath) return;

      setState(prev => ({ ...prev, detailsLoading: true }));

      jaegerClient
        .fetchDecoration(fetchUrl, signal)
        .then((res: unknown) => {
          if (signal.aborted) return;

          let detailsErred = false;
          let details = getAtPath(res, getDetailPath as TFilledPath) as TDetails | undefined;

          if (details === undefined) {
            details = `\`${(getDetailPath as TFilledPath).text}\` not found in response`;
            detailsErred = true;
          }

          const columnDefs: TColumnDefs = getDefPath ? (getAtPath(res, getDefPath, []) as TColumnDefs) : [];

          setState(prev => ({
            ...prev,
            columnDefs,
            details,
            detailsErred,
            detailsLoading: false,
          }));
        })
        .catch((err: Error) => {
          if (signal.aborted) return;

          setState(prev => ({
            ...prev,
            details: `Unable to fetch decoration: ${err.message || err}`,
            detailsErred: true,
            detailsLoading: false,
          }));
        });
    },
    [
      _op,
      service,
      detailUrl,
      detailPath,
      detailColumnDefPath,
      opDetailUrl,
      opDetailPath,
      opDetailColumnDefPath,
    ]
  );

  React.useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
    } else {
      setState(prev => ({
        ...prev,
        details: undefined,
        detailsErred: false,
        detailsLoading: false,
      }));
    }

    const controller = new AbortController();
    fetchDetails(controller.signal);
    return () => {
      controller.abort();
    };
  }, [_op, service, fetchDetails]);

  const onResize = React.useCallback((width: number) => {
    setState(prev => ({ ...prev, width }));
  }, []);

  const { decorationProgressbar, decorationValue } = props;
  const { detailLink } = decorationSchema;
  const { width = 0.3 } = state;

  const operation = _op && !Array.isArray(_op) ? _op : undefined;

  return (
    <div className="Ddg--DetailsPanel" style={{ width: `${width * 100}vw` }}>
      <div className="Ddg--DetailsPanel--SvcOpHeader">
        <BreakableText text={service} />
        {operation && <BreakableText text={`::${operation}`} />}
      </div>

      <div className="Ddg--DetailsPanel--DecorationHeader">
        <span>{stringSupplant(decorationSchema.name, { service, operation })}</span>
        {detailLink && (
          <Tooltip arrow={{ pointAtCenter: true }} title="More Info">
            <a
              aria-label="More info in a new window"
              className="Ddg--DetailsPanel--DetailLink"
              href={supplantUrl(detailLink, { service, operation })}
              target="_blank"
              rel="noreferrer noopener"
            >
              <NewWindowIcon />
            </a>
          </Tooltip>
        )}
      </div>

      {decorationProgressbar ? (
        <div className="Ddg--DetailsPanel--PercentCircleWrapper">{decorationProgressbar}</div>
      ) : (
        <span className="Ddg--DetailsPanel--errorMsg">{decorationValue}</span>
      )}

      {state.detailsLoading && (
        <div className="Ddg--DetailsPanel--LoadingWrapper">
          <LoadingIndicator className="Ddg--DetailsPanel--LoadingIndicator" />
        </div>
      )}

      {state.details && (
        <DetailsCard
          className={`Ddg--DetailsPanel--DetailsCard ${state.detailsErred ? 'is-error' : ''}`}
          columnDefs={state.columnDefs}
          details={state.details}
          header="Details"
        />
      )}

      <VerticalResizer max={0.8} min={0.1} onChange={onResize} position={width} rightSide />
    </div>
  );
}

export const UnconnectedDetailsPanel = React.memo(UnconnectedDetailsPanelImpl);

function DetailsPanelWithLocation(props: Omit<TProps, keyof TDecoration>) {
  const { service, operation } = props;
  const { search } = useLocation();
  const decoration = usePathAgnosticDecoration({ service, operation, search });
  return <UnconnectedDetailsPanel {...props} {...decoration} />;
}

export default DetailsPanelWithLocation;
