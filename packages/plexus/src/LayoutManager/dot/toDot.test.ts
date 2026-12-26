// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import toDot from './toDot';
import { TEdge, TLayoutVertex, TSizeVertex } from '../../types';

const sized = (key: string): TSizeVertex => ({ vertex: { key }, width: 1, height: 0.5 });

// The document is indented and has blank separator lines, so compare the meaningful lines only.
const dotLines = (...args: Parameters<typeof toDot>) =>
  toDot(...args)
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);

describe('toDot', () => {
  it('writes the whole document with nodes, then bidirectional edges, then directed edges', () => {
    const vertices = [sized('a'), sized('b'), sized('c')];
    const edges: TEdge[] = [
      { from: 'b', to: 'c' },
      { from: 'c', to: 'a', isBidirectional: true },
      { from: 'a', to: 'b' },
      { from: 'b', to: 'a' },
    ];
    expect(dotLines(edges, vertices)).toEqual([
      'digraph G {',
      'graph[nodesep=1.500, rankdir=LR, ranksep=5.000, sep=0.500, splines=true];',
      'node [shape=box, fixedsize=true, label="", color="_", fillcolor="_"];',
      'edge [arrowhead=none, arrowtail=none];',
      '"a" [height=0.50000,width=1.00000];',
      '"b" [height=0.50000,width=1.00000];',
      '"c" [height=0.50000,width=1.00000];',
      '"c"->"a" [style="bidir",dir=both];',
      '"b"->{ "c" "a" };',
      '"a"->{ "b" };',
      '}',
    ]);
  });

  it('writes a valid empty graph when there is nothing to draw', () => {
    expect(dotLines([], [])).toEqual([
      'digraph G {',
      'graph[nodesep=1.500, rankdir=LR, ranksep=5.000, sep=0.500, splines=true];',
      'node [shape=box, fixedsize=true, label="", color="_", fillcolor="_"];',
      'edge [arrowhead=none, arrowtail=none];',
      '}',
    ]);
  });

  describe('graph attributes', () => {
    it('uses the defaults when the options are null', () => {
      expect(dotLines([], [], null)).toContain(
        'graph[nodesep=1.500, rankdir=LR, ranksep=5.000, sep=0.500, splines=true];'
      );
    });

    it('lets the options override the defaults', () => {
      const lines = dotLines([], [], {
        nodesep: 2,
        rankdir: 'TB',
        ranksep: 3.25,
        sep: 1,
        shape: 'circle',
        splines: 'ortho',
      });
      expect(lines).toContain('graph[nodesep=2.000, rankdir=TB, ranksep=3.250, sep=1.000, splines=ortho];');
      expect(lines).toContain('node [shape=circle, fixedsize=true, label="", color="_", fillcolor="_"];');
    });

    it('uses the sfdp layout and its options instead of the rank options when the engine is sfdp', () => {
      const lines = dotLines([], [], { engine: 'sfdp' });
      expect(lines).toContain(
        'graph[layout=sfdp, overlap=false, maxiter=10, dim=2, sep=0.500, splines=true];'
      );
    });

    it('uses the sfdp options that are given', () => {
      const lines = dotLines([], [], { engine: 'sfdp', sfdpOptions: { overlap: true, maxiter: 5, dim: 3 } });
      expect(lines).toContain('graph[layout=sfdp, overlap=true, maxiter=5, dim=3, sep=0.500, splines=true];');
    });

    it('ignores the sfdp options for the other engines', () => {
      const lines = dotLines([], [], { engine: 'neato', sfdpOptions: { overlap: true } });
      expect(lines).toContain('graph[nodesep=1.500, rankdir=LR, ranksep=5.000, sep=0.500, splines=true];');
    });
  });

  describe('nodes', () => {
    it('writes the size only when the vertex has no position', () => {
      expect(dotLines([], [sized('a')])).toContain('"a" [height=0.50000,width=1.00000];');
    });

    it('pins the node when the vertex has a position', () => {
      const positioned: TLayoutVertex = { ...sized('a'), left: 1.5, top: 0.25 };
      expect(dotLines([], [positioned])).toContain(
        '"a" [height=0.50000,width=1.00000,pos="1.50000,0.25000!"];'
      );
    });

    it('keeps the position of a vertex at the origin', () => {
      const atOrigin: TLayoutVertex = { ...sized('a'), left: 0, top: 0 };
      expect(dotLines([], [atOrigin])).toContain(
        '"a" [height=0.50000,width=1.00000,pos="0.00000,0.00000!"];'
      );
    });

    it('rounds positions to five decimals instead of truncating them', () => {
      const positioned: TLayoutVertex = { ...sized('a'), left: 1.234567, top: 2.345676 };
      expect(dotLines([], [positioned])).toContain(
        '"a" [height=0.50000,width=1.00000,pos="1.23457,2.34568!"];'
      );
    });

    it('rounds sizes to five decimals', () => {
      const vertex: TSizeVertex = { vertex: { key: 'a' }, width: 1 / 3, height: 2 / 3 };
      expect(dotLines([], [vertex])).toContain('"a" [height=0.66667,width=0.33333];');
    });
  });

  describe('edges', () => {
    it('groups the directed edges of one vertex into a single statement in the input order', () => {
      const edges: TEdge[] = [
        { from: 'b', to: 'd' },
        { from: 'a', to: 'c' },
        { from: 'b', to: 'c' },
        { from: 'a', to: 'b' },
      ];
      const lines = dotLines(edges, []);
      expect(lines.filter(line => line.includes('->'))).toEqual(['"b"->{ "d" "c" };', '"a"->{ "c" "b" };']);
    });

    it('keeps integer-like keys in the order they first appear instead of sorting them', () => {
      // convInputs replaces every key with a numeric string, and a plain object would list those in ascending order.
      const edges: TEdge[] = [
        { from: '10', to: '3' },
        { from: '2', to: '1' },
      ];
      const lines = dotLines(edges, []);
      expect(lines.filter(line => line.includes('->'))).toEqual(['"10"->{ "3" };', '"2"->{ "1" };']);
    });

    it('writes each bidirectional edge on its own and leaves it out of the groups', () => {
      const edges: TEdge[] = [
        { from: 'a', to: 'b', isBidirectional: true },
        { from: 'a', to: 'c', isBidirectional: true },
        { from: 'a', to: 'd' },
      ];
      const lines = dotLines(edges, []);
      expect(lines.filter(line => line.includes('->'))).toEqual([
        '"a"->"b" [style="bidir",dir=both];',
        '"a"->"c" [style="bidir",dir=both];',
        '"a"->{ "d" };',
      ]);
    });
  });
});
