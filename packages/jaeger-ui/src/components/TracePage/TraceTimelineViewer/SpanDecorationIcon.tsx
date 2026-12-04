// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';

import LazyTooltip from './LazyTooltip';
import type { ISpanDecorationIcon } from './spanDecorations';
import './SpanDecorationIcon.css';

export function SpanDecorationIcon({ decoration }: { decoration: ISpanDecorationIcon }): React.ReactElement {
  const { icon: Icon, label } = decoration;
  return (
    <LazyTooltip title={label} role="img" aria-label={label} className="SpanDecorationIcon">
      <Icon aria-hidden="true" />
    </LazyTooltip>
  );
}
