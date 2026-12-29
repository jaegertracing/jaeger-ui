// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

const PATH_D_CMDS = ['M', 'C'];

// The number of straight pieces that stand in for one cubic segment when the length of a path is measured.
const STRAIGHT_PIECES_PER_CUBIC = 16;

// The points of a layout edge are a start point followed by cubic Bézier segments of three points each.
export function makePathD(points: [number, number][]) {
  const dArr = [];
  const cmdLen = PATH_D_CMDS.length;
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (i < cmdLen) {
      dArr.push(PATH_D_CMDS[i]);
    }
    dArr.push(pt[0], pt[1]);
  }
  return dArr.join(' ');
}

function getCubicPoint(
  start: [number, number],
  control1: [number, number],
  control2: [number, number],
  end: [number, number],
  t: number
): [number, number] {
  const oneMinusT = 1 - t;
  const weights = [
    oneMinusT * oneMinusT * oneMinusT,
    3 * oneMinusT * oneMinusT * t,
    3 * oneMinusT * t * t,
    t * t * t,
  ];
  return [
    weights[0] * start[0] + weights[1] * control1[0] + weights[2] * control2[0] + weights[3] * end[0],
    weights[0] * start[1] + weights[1] * control1[1] + weights[2] * control2[1] + weights[3] * end[1],
  ];
}

// Returns the ends of the straight pieces that approximate the drawn path. Points after the last
// complete cubic segment are left out, because the path draws nothing for them.
function flattenPath(points: [number, number][]): [number, number][] {
  const pieceEnds: [number, number][] = [points[0]];
  for (let i = 0; i + 3 < points.length; i += 3) {
    for (let piece = 1; piece <= STRAIGHT_PIECES_PER_CUBIC; piece++) {
      pieceEnds.push(
        getCubicPoint(
          points[i],
          points[i + 1],
          points[i + 2],
          points[i + 3],
          piece / STRAIGHT_PIECES_PER_CUBIC
        )
      );
    }
  }
  return pieceEnds;
}

// The point at half the length of the drawn path. The parameter t = 0.5 of a cubic is not that point
// when the control points are uneven, so the length is measured along the path.
export function getPathMidpoint(points: [number, number][]): [number, number] {
  const pieceEnds = flattenPath(points);
  const pieceLengths = [];
  let pathLength = 0;
  for (let i = 1; i < pieceEnds.length; i++) {
    const length = Math.hypot(pieceEnds[i][0] - pieceEnds[i - 1][0], pieceEnds[i][1] - pieceEnds[i - 1][1]);
    pieceLengths.push(length);
    pathLength += length;
  }
  let lengthToMidpoint = pathLength / 2;
  for (let i = 0; i < pieceLengths.length; i++) {
    if (lengthToMidpoint < pieceLengths[i]) {
      const share = lengthToMidpoint / pieceLengths[i];
      const [fromX, fromY] = pieceEnds[i];
      const [toX, toY] = pieceEnds[i + 1];
      return [fromX + (toX - fromX) * share, fromY + (toY - fromY) * share];
    }
    lengthToMidpoint -= pieceLengths[i];
  }
  // Only a path that draws nothing gets here.
  return pieceEnds[0];
}
