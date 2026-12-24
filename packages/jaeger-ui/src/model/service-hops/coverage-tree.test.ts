// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { CoverageTree } from './coverage-tree';

function treeOf(points: number[]): CoverageTree {
  return new CoverageTree(BigInt64Array.from(points, BigInt));
}

// The functions below name a point by its value, where the tree takes the index of the point.
function holdInterval(tree: CoverageTree, start: number, end: number): void {
  tree.changeHeldIntervals(tree.indexOfPoint(BigInt(start)), tree.indexOfPoint(BigInt(end)), 1);
}

function releaseInterval(tree: CoverageTree, start: number, end: number): void {
  tree.changeHeldIntervals(tree.indexOfPoint(BigInt(start)), tree.indexOfPoint(BigInt(end)), -1);
}

function coveredLength(tree: CoverageTree, start: number, end: number): number {
  return tree.coveredLength(tree.indexOfPoint(BigInt(start)), tree.indexOfPoint(BigInt(end)));
}

describe('CoverageTree', () => {
  it('covers nothing when it has no points', () => {
    const tree = treeOf([]);

    tree.changeHeldIntervals(0, 0, 1);

    expect(tree.coveredLength(0, 0)).toBe(0);
  });

  it('covers nothing when it has one point', () => {
    const tree = treeOf([7]);

    holdInterval(tree, 7, 7);

    expect(tree.indexOfPoint(7n)).toBe(0);
    expect(coveredLength(tree, 7, 7)).toBe(0);
  });

  it('covers nothing when all its points are equal', () => {
    const tree = treeOf([7, 7, 7, 7]);

    holdInterval(tree, 7, 7);

    expect(tree.indexOfPoint(7n)).toBe(0);
    expect(coveredLength(tree, 7, 7)).toBe(0);
  });

  it('gives a point one index, in ascending order, when the points are unsorted and repeat', () => {
    const tree = treeOf([30, 10, 20, 10, 30]);

    expect([10n, 20n, 30n].map(point => tree.indexOfPoint(point))).toEqual([0, 1, 2]);
  });

  it('covers nothing while it holds no interval', () => {
    const tree = treeOf([0, 10, 20]);

    expect(coveredLength(tree, 0, 20)).toBe(0);
  });

  it('counts once the part of a range that lies in two nested intervals', () => {
    const tree = treeOf([0, 100, 20, 60, 10, 80]);
    holdInterval(tree, 0, 100);
    holdInterval(tree, 20, 60);

    expect(coveredLength(tree, 10, 80)).toBe(70);
    expect(coveredLength(tree, 0, 100)).toBe(100);
  });

  it('adds up the parts of a range that lie in two disjoint intervals', () => {
    const tree = treeOf([0, 10, 20, 30, 5, 25, 40]);
    holdInterval(tree, 0, 10);
    holdInterval(tree, 20, 30);

    expect(coveredLength(tree, 5, 25)).toBe(10);
    expect(coveredLength(tree, 0, 40)).toBe(20);
    expect(coveredLength(tree, 10, 20)).toBe(0);
    expect(coveredLength(tree, 30, 40)).toBe(0);
  });

  it('keeps a part covered until every interval that holds it is removed', () => {
    const tree = treeOf([0, 10, 5, 15, 20]);
    holdInterval(tree, 0, 10);
    holdInterval(tree, 5, 15);
    holdInterval(tree, 5, 15);
    expect(coveredLength(tree, 0, 20)).toBe(15);

    releaseInterval(tree, 0, 10);
    expect(coveredLength(tree, 0, 20)).toBe(10);

    releaseInterval(tree, 5, 15);
    expect(coveredLength(tree, 0, 20)).toBe(10);

    releaseInterval(tree, 5, 15);
    expect(coveredLength(tree, 0, 20)).toBe(0);
  });

  it('measures lengths between points that a number cannot hold exactly', () => {
    const start = 1767225600000000000n;
    const tree = new CoverageTree(BigInt64Array.of(start + 3n, start, start + 1n));
    tree.changeHeldIntervals(tree.indexOfPoint(start), tree.indexOfPoint(start + 1n), 1);

    expect(tree.coveredLength(tree.indexOfPoint(start), tree.indexOfPoint(start + 3n))).toBe(1);
  });
});
