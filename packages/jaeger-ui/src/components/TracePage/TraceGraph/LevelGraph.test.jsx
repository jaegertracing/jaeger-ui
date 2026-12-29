// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { getNodeFindEmphasisRenderer } from './LevelGraph';
import EmphasizedNode from '../../common/EmphasizedNode';

describe('getNodeFindEmphasisRenderer()', () => {
  const key = 'highlight-key';
  const lv = { height: 100, width: 200, vertex: { key } };

  it('returns EmphasizedNode when key matches', () => {
    const renderer = getNodeFindEmphasisRenderer(new Set([key]));
    const result = renderer(lv);
    expect(result).toBeDefined();
    expect(result.type).toBe(EmphasizedNode);
    expect(result.props.height).toBe(100);
    expect(result.props.width).toBe(200);
  });

  it('returns null when key does not match', () => {
    const renderer = getNodeFindEmphasisRenderer(new Set(['other-key']));
    const result = renderer(lv);
    expect(result).toBeNull();
  });

  it('returns null when key set is null or undefined', () => {
    expect(getNodeFindEmphasisRenderer(null)(lv)).toBeNull();
    expect(getNodeFindEmphasisRenderer(undefined)(lv)).toBeNull();
  });
});
