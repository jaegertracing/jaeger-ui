// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import type { IconBaseProps } from 'react-icons';
import { IconBase } from 'react-icons/lib';

// The four icons share one drawing so that they read as a family: an open circle for the service
// and an arrow for the call. The shaft of the arrow tells a synchronous call from a message, and
// the side on which the circle is open tells an incoming call from an outgoing one.
//
// The drawing is adapted from the BiLogInCircle icon of BoxIcons 2.1.4, licensed as MIT:
// https://github.com/atisawd/boxicons/blob/master/LICENSE

// A circle that is open on the left, where the arrow of an incoming call enters it. The opening
// is wide enough to leave clear space around the head of an outgoing arrow at the row icon size.
const CIRCLE = 'M8.5 4.21A9 9 0 1 1 8.5 19.79l1-1.73A7 7 0 1 0 9.5 5.94z';
// Both arrows have the same head, point right, start outside the circle and end inside it.
const SOLID_ARROW = 'm11 16 5-4-5-4v3H2v2h9z';
const DOTTED_ARROW = 'm11 16 5-4-5-4zM2 11h2v2H2zM5.5 11h2v2h-2zM9 11h2v2H9z';

// An outgoing call has the circle open on the right and the arrow moved right, so that the arrow
// starts inside the circle and ends outside it.
const OUTGOING_CIRCLE_TRANSFORM = 'matrix(-1 0 0 1 24 0)';
const OUTGOING_ARROW_TRANSFORM = 'translate(6 0)';

type SpanKindIconProps = IconBaseProps & {
  arrow: 'solid' | 'dotted';
  callDirection: 'incoming' | 'outgoing';
};

export function SpanKindIcon({ arrow, callDirection, ...iconProps }: SpanKindIconProps) {
  const isOutgoing = callDirection === 'outgoing';
  return (
    <IconBase attr={{ viewBox: '0 0 24 24' }} {...iconProps}>
      <path d={CIRCLE} transform={isOutgoing ? OUTGOING_CIRCLE_TRANSFORM : undefined} />
      <path
        d={arrow === 'dotted' ? DOTTED_ARROW : SOLID_ARROW}
        transform={isOutgoing ? OUTGOING_ARROW_TRANSFORM : undefined}
      />
    </IconBase>
  );
}

export function ServerSpanIcon(props: IconBaseProps) {
  return <SpanKindIcon arrow="solid" callDirection="incoming" {...props} />;
}

export function ClientSpanIcon(props: IconBaseProps) {
  return <SpanKindIcon arrow="solid" callDirection="outgoing" {...props} />;
}

export function ConsumerSpanIcon(props: IconBaseProps) {
  return <SpanKindIcon arrow="dotted" callDirection="incoming" {...props} />;
}

export function ProducerSpanIcon(props: IconBaseProps) {
  return <SpanKindIcon arrow="dotted" callDirection="outgoing" {...props} />;
}
