// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import * as React from 'react';
import { render } from '@testing-library/react';

import {
  ClientSpanIcon,
  ConsumerSpanIcon,
  ProducerSpanIcon,
  ServerSpanIcon,
  SpanKindIcon,
} from './SpanKindIcons';

const CIRCLE = 'M8.5 4.21A9 9 0 1 1 8.5 19.79l1-1.73A7 7 0 1 0 9.5 5.94z';
const SOLID_ARROW = 'm11 16 5-4-5-4v3H2v2h9z';
const DOTTED_ARROW = 'm11 16 5-4-5-4zM2 11h2v2H2zM5.5 11h2v2h-2zM9 11h2v2H9z';

function renderPaths(icon: React.ReactElement) {
  const { container } = render(icon);
  const [circle, arrow] = Array.from(container.querySelectorAll('path'));
  return {
    circle: circle.getAttribute('d'),
    arrow: arrow.getAttribute('d'),
    circleTransform: circle.getAttribute('transform'),
    arrowTransform: arrow.getAttribute('transform'),
  };
}

describe('SpanKindIcon', () => {
  it.each([
    ['solid', SOLID_ARROW],
    ['dotted', DOTTED_ARROW],
  ] as const)('draws the %s arrow', (arrow, path) => {
    expect(renderPaths(<SpanKindIcon arrow={arrow} callDirection="incoming" />).arrow).toBe(path);
    expect(renderPaths(<SpanKindIcon arrow={arrow} callDirection="outgoing" />).arrow).toBe(path);
  });

  it('draws an incoming call with the circle and the arrow in place', () => {
    const incoming = renderPaths(<SpanKindIcon arrow="solid" callDirection="incoming" />);
    expect(incoming.circleTransform).toBeNull();
    expect(incoming.arrowTransform).toBeNull();
  });

  it('draws an outgoing call with the circle mirrored and the arrow moved out of it', () => {
    const outgoing = renderPaths(<SpanKindIcon arrow="solid" callDirection="outgoing" />);
    expect(outgoing.circleTransform).toBe('matrix(-1 0 0 1 24 0)');
    expect(outgoing.arrowTransform).toBe('translate(6 0)');
  });

  it.each([
    ['solid', 'incoming'],
    ['solid', 'outgoing'],
    ['dotted', 'incoming'],
    ['dotted', 'outgoing'],
  ] as const)('draws the circle for the %s arrow of an %s call', (arrow, callDirection) => {
    expect(renderPaths(<SpanKindIcon arrow={arrow} callDirection={callDirection} />).circle).toBe(CIRCLE);
  });

  it('accepts the props of a react-icons icon', () => {
    const { container } = render(<ClientSpanIcon size={20} className="custom" aria-hidden="true" />);
    const svg = container.querySelector('svg')!;
    expect(svg).toHaveAttribute('viewBox', '0 0 24 24');
    expect(svg).toHaveAttribute('fill', 'currentColor');
    expect(svg).toHaveAttribute('width', '20');
    expect(svg).toHaveAttribute('class', 'custom');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
  });
});

describe('the icon of each span kind', () => {
  it.each([
    { name: 'ServerSpanIcon', Icon: ServerSpanIcon, arrow: 'solid', callDirection: 'incoming' },
    { name: 'ClientSpanIcon', Icon: ClientSpanIcon, arrow: 'solid', callDirection: 'outgoing' },
    { name: 'ConsumerSpanIcon', Icon: ConsumerSpanIcon, arrow: 'dotted', callDirection: 'incoming' },
    { name: 'ProducerSpanIcon', Icon: ProducerSpanIcon, arrow: 'dotted', callDirection: 'outgoing' },
  ] as const)('$name has the $arrow arrow of an $callDirection call', ({ Icon, arrow, callDirection }) => {
    expect(renderPaths(<Icon />)).toEqual(
      renderPaths(<SpanKindIcon arrow={arrow} callDirection={callDirection} />)
    );
  });
});
