// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

// A coverage tree holds intervals whose ends are among a fixed set of points, and measures the
// part of a range that the held intervals cover. Each operation visits a number of tree nodes
// that grows with the logarithm of the number of points, whatever the order of the intervals.
export class CoverageTree {
  // The distinct points in ascending order.
  private readonly points: BigInt64Array;
  // The tree node 1 stands for the range from the first point to the last, and the tree nodes
  // 2n and 2n + 1 for the two halves of the range of the tree node n.
  private readonly heldIntervalCounts: Int32Array;
  private readonly coveredLengths: Float64Array;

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
    this.coveredLengths = new Float64Array(4 * distinctCount);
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

  // changeHeldIntervals adds an interval between two points when `delta` is 1, and removes one
  // that was added when `delta` is -1.
  changeHeldIntervals(startPointIndex: number, endPointIndex: number, delta: 1 | -1): void {
    if (startPointIndex < endPointIndex) {
      this.changeInRange(1, 0, this.points.length - 1, startPointIndex, endPointIndex, delta);
    }
  }

  // coveredLength returns how much of the range between two points lies in at least one held
  // interval.
  coveredLength(startPointIndex: number, endPointIndex: number): number {
    return startPointIndex < endPointIndex
      ? this.coveredLengthInRange(1, 0, this.points.length - 1, startPointIndex, endPointIndex)
      : 0;
  }

  private lengthBetween(low: number, high: number): number {
    return Number(this.points[high] - this.points[low]);
  }

  private changeInRange(
    treeNode: number,
    low: number,
    high: number,
    startPointIndex: number,
    endPointIndex: number,
    delta: number
  ): void {
    if (startPointIndex <= low && high <= endPointIndex) {
      this.heldIntervalCounts[treeNode] += delta;
    } else {
      const middle = (low + high) >> 1;
      if (startPointIndex < middle) {
        this.changeInRange(2 * treeNode, low, middle, startPointIndex, endPointIndex, delta);
      }
      if (endPointIndex > middle) {
        this.changeInRange(2 * treeNode + 1, middle, high, startPointIndex, endPointIndex, delta);
      }
    }
    if (this.heldIntervalCounts[treeNode] > 0) {
      this.coveredLengths[treeNode] = this.lengthBetween(low, high);
    } else if (high - low === 1) {
      this.coveredLengths[treeNode] = 0;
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
  ): number {
    if (this.heldIntervalCounts[treeNode] > 0) {
      return this.lengthBetween(Math.max(low, startPointIndex), Math.min(high, endPointIndex));
    }
    if (startPointIndex <= low && high <= endPointIndex) {
      return this.coveredLengths[treeNode];
    }
    const middle = (low + high) >> 1;
    let coveredLength = 0;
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
