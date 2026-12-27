// Copyright (c) 2026 The Jaeger Authors.
// Copyright (c) 2019 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { Popover } from 'antd';
import { IoChevronDown } from 'react-icons/io5';
import { MdTune } from 'react-icons/md';

import './index.css';

// The groups of the popover, in the order in which every view shows them.
export enum EDisplayGroup {
  Nodes = 'Nodes',
  GraphDensity = 'Graph density',
  ColorBy = 'Color by',
  Annotations = 'Annotations',
  Layout = 'Layout',
}

// What a view shows in each group. A view passes only the groups that it has options for. The content is an
// element because a value such as `false` or an empty string would leave a heading with nothing beside it.
export type TDisplayGroups = Partial<Record<EDisplayGroup, React.ReactElement>>;

type TProps = {
  groups: TDisplayGroups;
  className?: string;
};

export default function DisplayOptions({ groups, className }: TProps): React.ReactElement {
  const content = (
    <table className="DisplayOptions--groups">
      <tbody>
        {Object.values(EDisplayGroup)
          .filter(group => groups[group] != null)
          .map(group => (
            <tr key={group}>
              <td className="DisplayOptions--groupHeading">{group}</td>
              <td>{groups[group]}</td>
            </tr>
          ))}
      </tbody>
    </table>
  );
  return (
    <Popover arrow={{ pointAtCenter: true }} content={content} placement="bottomLeft" title="Display">
      <div className={className ? `DisplayOptions ${className}` : 'DisplayOptions'}>
        <MdTune className="DisplayOptions--settingsIcon" />
        Display
        <IoChevronDown className="DisplayOptions--chevron" />
      </div>
    </Popover>
  );
}
