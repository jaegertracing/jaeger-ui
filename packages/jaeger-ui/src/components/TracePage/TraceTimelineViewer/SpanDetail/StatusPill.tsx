// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { Tag } from 'antd';

import { StatusCode } from '../../../../types/otel';

import './StatusPill.css';

/** StatusPill shows a span status as an oval pill whose text and outline have the color of the status. */
export default function StatusPill({ status }: { status: StatusCode.OK | StatusCode.ERROR }) {
  return (
    <Tag className={`StatusPill is-${status === StatusCode.ERROR ? 'error' : 'ok'}`} variant="outlined">
      {status.toLowerCase()}
    </Tag>
  );
}
