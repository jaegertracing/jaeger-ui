// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { zoomIdentity, ZoomTransform } from 'd3-zoom';

import { classNameIsSmall, scaleProperty } from './props-factories';
import { ELayoutPhase, TExposedGraphState } from './types';

const makeGraphState = (zoomTransform?: ZoomTransform): TExposedGraphState => ({
  edges: [],
  layoutEdges: null,
  layoutGraph: null,
  layoutPhase: ELayoutPhase.Done,
  layoutVertices: null,
  renderUtils: {
    getGlobalId: (id: string) => id,
    getZoomTransform: () => zoomIdentity,
  },
  vertices: [],
  zoomTransform: zoomTransform as ZoomTransform,
});

describe('classNameIsSmall', () => {
  it('returns { className: "is-small" } when zoom scale k is at or below 0.29', () => {
    expect(classNameIsSmall(makeGraphState(new ZoomTransform(0.29, 0, 0)))).toEqual({
      className: 'is-small',
    });
    expect(classNameIsSmall(makeGraphState(new ZoomTransform(0.1, 0, 0)))).toEqual({
      className: 'is-small',
    });
  });

  it('returns null when zoom scale k is above 0.29', () => {
    expect(classNameIsSmall(makeGraphState(new ZoomTransform(0.3, 0, 0)))).toBeNull();
    expect(classNameIsSmall(makeGraphState(zoomIdentity))).toBeNull();
  });

  it('defaults k to 1 when zoomTransform is missing', () => {
    expect(classNameIsSmall(makeGraphState(undefined))).toBeNull();
  });
});

describe('scaleProperty', () => {
  it('returns the default max style when zoomTransform is missing', () => {
    const propFn = scaleProperty('opacity', 0.2, 0.9);
    expect(propFn(makeGraphState(undefined))).toEqual({ style: { opacity: 0.9 } });
  });

  it('scales the configured CSS property based on zoomTransform.k', () => {
    const propFn = scaleProperty('opacity', 0.2, 1, 1);
    expect(propFn(makeGraphState(new ZoomTransform(0, 0, 0)))).toEqual({
      style: { opacity: 0.2 },
    });
    expect(propFn(makeGraphState(new ZoomTransform(0.5, 0, 0)))).toEqual({
      style: { opacity: expect.closeTo(0.6) },
    });
    expect(propFn(makeGraphState(new ZoomTransform(1, 0, 0)))).toEqual({
      style: { opacity: 1 },
    });
  });

  it('provides preset opacity and strokeOpacity scale factories', () => {
    const midZoom = makeGraphState(new ZoomTransform(0.25, 0, 0));
    expect(scaleProperty.opacity(midZoom)).toEqual({ style: { opacity: expect.closeTo(0.65) } });
    expect(scaleProperty.strokeOpacity(midZoom)).toEqual({
      style: { strokeOpacity: expect.closeTo(0.65) },
    });
    expect(scaleProperty.strokeOpacityStrong(midZoom).style.strokeOpacity).toBeCloseTo(
      0.3 + 0.25 ** 0.75 * 0.7
    );
    expect(scaleProperty.strokeOpacityStrongest(midZoom).style.strokeOpacity).toBeCloseTo(0.3 + 0.25 * 0.7);
  });
});
