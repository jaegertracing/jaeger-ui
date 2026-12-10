// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import convPlain from './convPlain';

// Graphviz plain output for a two-node graph with a quoted node name.
const plain = `graph 1 1.5 1.75
node "api gateway" 0.75 1.375 1.5 0.75 "" solid box black lightgrey
node db 0.75 0.25 1 0.5 "" solid box black lightgrey
edge "api gateway" db 4 0.75 0.99575 0.75 0.83367 0.75 0.64747 0.75 0.50345 solid black
stop
`;

describe('convPlain', () => {
  it.each([
    ['an unknown record', 'graph 1 1 1\nunknown\nstop\n'],
    ['a missing stop line', 'graph 1 1 1\n'],
  ])('rejects %s', (_description, input) => {
    expect(() => convPlain(input)).toThrow('Malformed plain output');
  });

  it('reads graph and vertex geometry and skips edges by default', () => {
    expect(convPlain(plain)).toEqual({
      graph: { scale: 1, width: 1.5, height: 1.75 },
      vertices: [
        { vertex: { key: 'api gateway' }, left: 0.75, top: 1.375, width: 1.5, height: 0.75 },
        { vertex: { key: 'db' }, left: 0.75, top: 0.25, width: 1, height: 0.5 },
      ],
      edges: null,
    });
  });

  it('preserves directed edge endpoints and the order of the path points', () => {
    expect(convPlain(plain, true).edges).toEqual([
      {
        edge: { from: 'api gateway', to: 'db' },
        pathPoints: [
          [0.75, 0.99575],
          [0.75, 0.83367],
          [0.75, 0.64747],
          [0.75, 0.50345],
        ],
      },
    ]);
  });

  it('recognizes the bidir edge style emitted by Plexus', () => {
    const bidirectional = plain.replace('solid black\nstop', 'bidir black\nstop');
    expect(convPlain(bidirectional, true).edges?.[0].edge).toEqual({
      from: 'api gateway',
      to: 'db',
      isBidirectional: true,
    });
  });
});
