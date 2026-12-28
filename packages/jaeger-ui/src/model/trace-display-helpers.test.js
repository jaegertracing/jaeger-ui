// Copyright (c) 2020 The Jaeger Authors
// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { getIncompleteTraceTooltip } from './trace-display-helpers';

describe('getIncompleteTraceTooltip', () => {
  it('uses singular noun and verb for count of 1', () => {
    const result = getIncompleteTraceTooltip(1, true);
    expect(result).toContain('1 span has missing parent span.');
  });

  it('uses plural noun and verb for count > 1', () => {
    const result = getIncompleteTraceTooltip(3, true);
    expect(result).toContain('3 spans have missing parent spans.');
  });

  it('includes the reload suggestion', () => {
    const result = getIncompleteTraceTooltip(1, true);
    expect(result).toContain('opening or reloading the trace');
  });

  it('gives only the finding for a trace that cannot be reloaded', () => {
    expect(getIncompleteTraceTooltip(3, false)).toBe(
      'This trace may be incomplete: 3 spans have missing parent spans.'
    );
  });
});
