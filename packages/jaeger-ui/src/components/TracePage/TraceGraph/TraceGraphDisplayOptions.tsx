// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { Button, Checkbox, Radio } from 'antd';

import { EColorBy, EDetailLevel, EGraphDirection, EGraphSpacing, type TTraceGraphOptions } from './options';
import type { TSetTraceGraphOption } from './useTraceGraphOptions';
import DisplayOptions, { EDisplayGroup } from '../../common/DisplayOptions';
import DisplayOption from '../../common/DisplayOptions/DisplayOption';

import './TraceGraphDisplayOptions.css';

const DETAIL_LEVEL_LABELS: Record<EDetailLevel, string> = {
  [EDetailLevel.Service]: 'Services',
  [EDetailLevel.Endpoint]: 'Endpoints',
  [EDetailLevel.Span]: 'Spans',
};

const COLOR_BY_LABELS: Record<EColorBy, string> = {
  [EColorBy.Service]: 'Service',
  [EColorBy.Time]: 'Time',
  [EColorBy.SelfTime]: 'Self time',
};

const GRAPH_DIRECTION_NAME = 'Direction';

const GRAPH_DIRECTION_LABELS: Record<EGraphDirection, string> = {
  [EGraphDirection.Auto]: 'Auto',
  [EGraphDirection.LeftToRight]: 'Left to right',
  [EGraphDirection.TopDown]: 'Top down',
};

const GRAPH_SPACING_NAME = 'Spacing';

const GRAPH_SPACING_LABELS: Record<EGraphSpacing, string> = {
  [EGraphSpacing.Compact]: 'Compact',
  [EGraphSpacing.Comfortable]: 'Comfortable',
};

function toRadioOptions<T extends string>(labels: Record<T, string>) {
  return (Object.keys(labels) as T[]).map(value => ({ value, label: labels[value] }));
}

type TProps = {
  options: TTraceGraphOptions;
  setOption: TSetTraceGraphOption;
  urlOverridesUserDefaults: boolean;
  saveUrlOptions: () => void;
};

export default function TraceGraphDisplayOptions({
  options,
  setOption,
  urlOverridesUserDefaults,
  saveUrlOptions,
}: TProps): React.ReactElement {
  const nodeOptions = (
    <>
      <Radio.Group
        aria-label="Level of detail"
        name="trace-graph-detail-level"
        options={toRadioOptions(DETAIL_LEVEL_LABELS)}
        value={options.detailLevel}
        onChange={event => setOption('detailLevel', event.target.value)}
      />
      <DisplayOption description="Draws calls to different instances of a service as separate nodes.">
        <Checkbox
          checked={options.splitByInstance}
          // The split applies to service nodes, and a node of the Span level stands for spans.
          disabled={options.detailLevel === EDetailLevel.Span}
          onChange={event => setOption('splitByInstance', event.target.checked)}
        >
          Split by instance
        </Checkbox>
      </DisplayOption>
      <DisplayOption description='Draws calls to the same service or endpoint as one node, even when several nodes make them. With "Split by instance", calls to different instances stay in separate nodes.'>
        <Checkbox
          checked={options.combineRepeatedNodes}
          disabled={options.detailLevel === EDetailLevel.Span}
          onChange={event => setOption('combineRepeatedNodes', event.target.checked)}
        >
          Combine repeated nodes
        </Checkbox>
      </DisplayOption>
    </>
  );
  const colorByOptions = (
    <Radio.Group
      aria-label={EDisplayGroup.ColorBy}
      name="trace-graph-color-by"
      options={toRadioOptions(COLOR_BY_LABELS)}
      value={options.colorBy}
      onChange={event => setOption('colorBy', event.target.value)}
    />
  );
  const annotationOptions = (
    <DisplayOption description="Numbers the nodes in the order in which they were first called.">
      <Checkbox
        checked={options.showCallOrder}
        onChange={event => setOption('showCallOrder', event.target.checked)}
      >
        Call order
      </Checkbox>
    </DisplayOption>
  );
  // The direction comes first because it changes the shape of the whole graph, and the spacing refines it.
  const layoutOptions = (
    <>
      <DisplayOption
        name={GRAPH_DIRECTION_NAME}
        description="Auto lays the graph out left to right, and top down while repeated nodes are combined."
      >
        <Radio.Group
          aria-label={GRAPH_DIRECTION_NAME}
          name="trace-graph-direction"
          options={toRadioOptions(GRAPH_DIRECTION_LABELS)}
          value={options.direction}
          disabled={options.detailLevel === EDetailLevel.Span}
          onChange={event => setOption('direction', event.target.value)}
        />
      </DisplayOption>
      <DisplayOption
        name={GRAPH_SPACING_NAME}
        description="Sets how much space the layout leaves between the nodes."
      >
        <Radio.Group
          aria-label={GRAPH_SPACING_NAME}
          name="trace-graph-spacing"
          options={toRadioOptions(GRAPH_SPACING_LABELS)}
          value={options.spacing}
          onChange={event => setOption('spacing', event.target.value)}
        />
      </DisplayOption>
    </>
  );
  // The action is always in the popover, because a popover that gets shorter under the pointer closes. While
  // it has nothing to save it is disabled through `aria-disabled`, which keeps the focus on it after a save.
  const saveAction = (
    <DisplayOption description="Saves the options in the URL of this page as your defaults for other traces in this browser.">
      <Button
        aria-disabled={!urlOverridesUserDefaults}
        className="TraceGraphDisplayOptions--saveButton"
        size="small"
        type="link"
        onClick={urlOverridesUserDefaults ? saveUrlOptions : undefined}
      >
        Set as my default
      </Button>
    </DisplayOption>
  );
  return (
    <DisplayOptions
      className="TraceGraphDisplayOptions"
      footer={saveAction}
      groups={{
        [EDisplayGroup.Nodes]: nodeOptions,
        [EDisplayGroup.ColorBy]: colorByOptions,
        [EDisplayGroup.Annotations]: annotationOptions,
        [EDisplayGroup.Layout]: layoutOptions,
      }}
    />
  );
}
