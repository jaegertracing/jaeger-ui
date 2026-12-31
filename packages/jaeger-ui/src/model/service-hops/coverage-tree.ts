// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

// CoverageTree is a segment tree that measures how much of a range is covered by the intervals that it holds.
// It exists because a comparison of each service node with all its ancestors takes quadratic time on a deep
// trace. Each operation of the tree takes time that grows with the logarithm of the number of points.
export class CoverageTree {
  // The distinct points in ascending order.
  private readonly points: BigInt64Array;
  // The tree node 1 stands for the range from the first point to the last, and the tree nodes
  // 2n and 2n + 1 for the two halves of the range of the tree node n.
  private readonly heldIntervalCounts: Int32Array;
  private readonly coveredLengths: BigInt64Array;

  // `points` can be in any order and can hold a point more than once. The tree sorts the array
  // and keeps it.
  constructor(points: BigInt64Array) {
    points.sort();
    let distinctCount = 0;
    for (const point of points) {
      if (distinctCount === 0 || points[distinctCount - 1] !== point) {
        points[distinctCount++] = point;
      }
    }
    this.points = points.subarray(0, distinctCount);
    this.heldIntervalCounts = new Int32Array(4 * distinctCount);
    this.coveredLengths = new BigInt64Array(4 * distinctCount);
  }

  // indexOfPoint returns the index of a point that the tree was created with.
  indexOfPoint(point: bigint): number {
    let low = 0;
    let high = this.points.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.points[middle] < point) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  holdInterval(startPointIndex: number, endPointIndex: number): void {
    if (startPointIndex < endPointIndex) {
      this.changeHeldCountInRange(1, 0, this.points.length - 1, startPointIndex, endPointIndex, 1);
    }
  }

  // releaseInterval removes an interval that holdInterval added.
  releaseInterval(startPointIndex: number, endPointIndex: number): void {
    if (startPointIndex < endPointIndex) {
      this.changeHeldCountInRange(1, 0, this.points.length - 1, startPointIndex, endPointIndex, -1);
    }
  }

  // coveredLength returns how much of the range between two points lies in at least one held
  // interval.
  coveredLength(startPointIndex: number, endPointIndex: number): bigint {
    return startPointIndex < endPointIndex
      ? this.coveredLengthInRange(1, 0, this.points.length - 1, startPointIndex, endPointIndex)
      : 0n;
  }

  private lengthBetween(low: number, high: number): bigint {
    return this.points[high] - this.points[low];
  }

  private changeHeldCountInRange(
    treeNode: number,
    low: number,
    high: number,
    startPointIndex: number,
    endPointIndex: number,
    delta: 1 | -1
  ): void {
    if (startPointIndex <= low && high <= endPointIndex) {
      this.heldIntervalCounts[treeNode] += delta;
    } else {
      const middle = (low + high) >> 1;
      if (startPointIndex < middle) {
        this.changeHeldCountInRange(2 * treeNode, low, middle, startPointIndex, endPointIndex, delta);
      }
      if (endPointIndex > middle) {
        this.changeHeldCountInRange(2 * treeNode + 1, middle, high, startPointIndex, endPointIndex, delta);
      }
    }
    if (this.heldIntervalCounts[treeNode] > 0) {
      this.coveredLengths[treeNode] = this.lengthBetween(low, high);
    } else if (high - low === 1) {
      this.coveredLengths[treeNode] = 0n;
    } else {
      this.coveredLengths[treeNode] =
        this.coveredLengths[2 * treeNode] + this.coveredLengths[2 * treeNode + 1];
    }
  }

  private coveredLengthInRange(
    treeNode: number,
    low: number,
    high: number,
    startPointIndex: number,
    endPointIndex: number
  ): bigint {
    if (this.heldIntervalCounts[treeNode] > 0) {
      return this.lengthBetween(Math.max(low, startPointIndex), Math.min(high, endPointIndex));
    }
    if (startPointIndex <= low && high <= endPointIndex) {
      return this.coveredLengths[treeNode];
    }
    const middle = (low + high) >> 1;
    let coveredLength = 0n;
    if (startPointIndex < middle) {
      coveredLength += this.coveredLengthInRange(2 * treeNode, low, middle, startPointIndex, endPointIndex);
    }
    if (endPointIndex > middle) {
      coveredLength += this.coveredLengthInRange(
        2 * treeNode + 1,
        middle,
        high,
        startPointIndex,
        endPointIndex
      );
    }
    return coveredLength;
  }
}
