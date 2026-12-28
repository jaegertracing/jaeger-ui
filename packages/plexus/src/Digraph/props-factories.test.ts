// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { zoomIdentity, ZoomTransform } from 'd3-zoom';

import { classNameIsSmall, scaleProperty } from './props-factories';
import { ELayoutPhase, TExposedGraphState } from './types';

function makeGraphState(
  zoomTransform?: ZoomTransform | { k?: number; x: number; y: number }
): TExposedGraphState {
  return {
    edges: [],
    layoutEdges: null,
    layoutGraph: null,
    layoutPhase: ELayoutPhase.Done,
    layoutVertices: null,
    renderUtils: {
      getGlobalId: (name: string) => name,
      getZoomTransform: () => zoomIdentity,
    },
    vertices: [],
    zoomTransform: zoomTransform as TExposedGraphState['zoomTransform'],
  };
}

describe('props-factories', () => {
  describe('classNameIsSmall', () => {
    it('returns { className: "is-small" } at and below the 0.29 cutoff', () => {
      expect(classNameIsSmall(makeGraphState(zoomIdentity.scale(0.29)))).toEqual({ className: 'is-small' });
      expect(classNameIsSmall(makeGraphState(zoomIdentity.scale(0.1)))).toEqual({ className: 'is-small' });
    });

    it('returns null above the 0.29 cutoff', () => {
      expect(classNameIsSmall(makeGraphState(zoomIdentity.scale(0.291)))).toBeNull();
      expect(classNameIsSmall(makeGraphState(zoomIdentity))).toBeNull();
    });

    it('defaults k to 1 and returns null when zoomTransform or k is missing', () => {
      expect(classNameIsSmall(makeGraphState(undefined))).toBeNull();
      expect(classNameIsSmall(makeGraphState({ x: 0, y: 0 }))).toBeNull();
    });
  });

  describe('scaleProperty', () => {
    it('names the generated factory function after the CSS property and falls back to valueMax when zoomTransform is missing', () => {
      const scaleFillOpacity = scaleProperty('fillOpacity', 0.2, 0.8, 1);

      expect(scaleFillOpacity.name).toBe('scale_fillOpacity');
      expect(scaleFillOpacity(makeGraphState(undefined))).toEqual({ style: { fillOpacity: 0.8 } });
      expect(scaleFillOpacity(makeGraphState(zoomIdentity.scale(0.5)))).toEqual({
        style: { fillOpacity: 0.5 },
      });
    });

    it('clamps scaled values to valueMin and valueMax outside [0, 1]', () => {
      const scaleWidth = scaleProperty('opacity', 0.2, 0.9, 1);

      expect(scaleWidth(makeGraphState(zoomIdentity.scale(0)))).toEqual({ style: { opacity: 0.2 } });
      expect(scaleWidth(makeGraphState(zoomIdentity.scale(1.5)))).toEqual({ style: { opacity: 0.9 } });
    });

    it('exposes preconfigured opacity and strokeOpacity scalers with distinct exponents', () => {
      // At k = 0.0625 (2^-4), exponents 0.5, 0.75, and 1 yield exact factors 0.25, 0.125, and 0.0625.
      const state = makeGraphState(zoomIdentity.scale(0.0625));

      expect(scaleProperty.opacity.name).toBe('scale_opacity');
      expect(scaleProperty.opacity(makeGraphState(zoomIdentity.scale(0)))).toEqual({
        style: { opacity: 0.3 },
      });
      expect(scaleProperty.opacity(makeGraphState(zoomIdentity))).toEqual({ style: { opacity: 1 } });
      expect(scaleProperty.opacity(state).style.opacity).toBeCloseTo(0.475, 10);
      expect(scaleProperty.opacity(makeGraphState(undefined))).toEqual({ style: { opacity: 1 } });

      expect(scaleProperty.strokeOpacity.name).toBe('scale_strokeOpacity');
      expect(scaleProperty.strokeOpacity(state).style.strokeOpacity).toBeCloseTo(0.475, 10);

      expect(scaleProperty.strokeOpacityStrong.name).toBe('scale_strokeOpacity');
      expect(scaleProperty.strokeOpacityStrong(state).style.strokeOpacity).toBeCloseTo(0.3875, 10);

      expect(scaleProperty.strokeOpacityStrongest.name).toBe('scale_strokeOpacity');
      expect(scaleProperty.strokeOpacityStrongest(state).style.strokeOpacity).toBeCloseTo(0.34375, 10);
    });
  });
});
