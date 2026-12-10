// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { Tag } from 'antd';

import { StatusCode } from '../../../../types/otel';

import './StatusPill.css';

/** StatusPill shows a span status value as a pill with a stripe in the color of the status. */
export default function StatusPill({
  status,
  children,
}: {
  status: StatusCode.OK | StatusCode.ERROR;
  children: React.ReactNode;
}) {
  return (
    <Tag className={`StatusPill is-${status === StatusCode.ERROR ? 'error' : 'ok'}`} variant="outlined">
      {children}
    </Tag>
  );
}
