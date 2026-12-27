// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import type { IOtelSpan } from '../../types/otel';
import type { TDenseSpanMembers } from './types';
import type TDagPlexusVertex from './types/TDagPlexusVertex';

export default function denseMemberSpans(vertex: TDagPlexusVertex<TDenseSpanMembers>): IOtelSpan[] {
  return vertex.data.members.map(member => member.span);
}
