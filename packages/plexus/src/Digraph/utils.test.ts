// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { assignMergeCss, getProps, getValueScaler, isSamePropSetter } from './utils';

describe('Digraph/utils', () => {
  describe('assignMergeCss', () => {
    it('merges class names and styles while later rest props win', () => {
      const result = assignMergeCss(
        { className: 'base', style: { color: 'red', margin: 1 }, id: 'first', 'data-first': true },
        { className: 'active', style: { color: 'blue', padding: 2 }, id: 'second', 'data-second': true }
      );

      expect(result).toEqual({
        className: 'base active',
        style: { color: 'blue', margin: 1, padding: 2 },
        id: 'second',
        'data-first': true,
        'data-second': true,
      });
    });

    it('takes class name and style from the later object when the earlier object has none', () => {
      const result = assignMergeCss(
        { id: 'first' },
        { className: 'later', style: { color: 'blue' }, id: 'second' }
      );

      expect(result).toEqual({
        className: 'later',
        style: { color: 'blue' },
        id: 'second',
      });
    });

    it('keeps the earlier class name and style when the later object has neither', () => {
      const result = assignMergeCss(
        { className: 'base', style: { color: 'red' }, id: 'first' },
        { id: 'second' }
      );

      expect(result).toEqual({
        className: 'base',
        style: { color: 'red' },
        id: 'second',
      });
    });

    it('returns a single object unchanged', () => {
      const props = { className: 'base', style: { color: 'red' }, id: 'only' };

      expect(assignMergeCss(props)).toBe(props);
    });
  });

  describe('getProps', () => {
    it('returns an empty object when no prop spec is given', () => {
      expect(getProps()).toEqual({});
      expect(getProps(undefined)).toEqual({});
    });

    it('returns a single object prop spec unchanged', () => {
      const spec = { className: 'base', style: { color: 'red' }, id: 'only' };

      expect(getProps(spec)).toBe(spec);
    });

    it('evaluates a single factory with the provided arguments', () => {
      const factory = vi.fn((value: number, suffix: string) => ({
        className: `value-${value}`,
        style: { opacity: value },
        label: `${value}-${suffix}`,
      }));

      expect(getProps(factory, 3, 'px')).toEqual({
        className: 'value-3',
        style: { opacity: 3 },
        label: '3-px',
      });
      expect(factory).toHaveBeenCalledWith(3, 'px');
    });

    it('evaluates array entries in order and skips null factory results', () => {
      const factory = vi.fn((value: number, suffix: string) => ({
        className: `value-${value}`,
        style: { opacity: value },
        label: `${value}-${suffix}`,
      }));
      const emptyFactory = vi.fn(() => null);

      const result = getProps(
        [
          { className: 'base', style: { color: 'red' }, id: 'first' },
          factory,
          emptyFactory,
          { className: 'last', style: { color: 'blue' }, extra: true },
        ],
        3,
        'px'
      );

      expect(factory).toHaveBeenCalledWith(3, 'px');
      expect(emptyFactory).toHaveBeenCalledWith(3, 'px');
      expect(result).toEqual({
        className: 'base value-3 last',
        style: { color: 'blue', opacity: 3 },
        id: 'first',
        label: '3-px',
        extra: true,
      });
    });
  });

  describe('getValueScaler', () => {
    it('returns valueMax at and above factorMax', () => {
      const scale = getValueScaler();

      expect(scale(1)).toBe(1);
      expect(scale(1.5)).toBe(1);
    });

    it('returns valueMin at and below factorMin', () => {
      const scale = getValueScaler();

      expect(scale(0)).toBe(0.3);
      expect(scale(-0.5)).toBe(0.3);
    });

    it('interpolates values between the bounds with the default square-root adjuster', () => {
      const scale = getValueScaler();

      expect(scale(0.25)).toBeCloseTo(0.3 + Math.sqrt(0.25) * 0.7);
      expect(scale(0.5)).toBeCloseTo(0.3 + Math.sqrt(0.5) * 0.7);
    });

    it('applies custom bounds, values, and exponent', () => {
      const scale = getValueScaler({
        expAdjuster: 2,
        factorMax: 10,
        factorMin: 2,
        valueMax: 20,
        valueMin: 4,
      });

      expect(scale(2)).toBe(4);
      expect(scale(10)).toBe(20);
      expect(scale(6)).toBeCloseTo(8);
      expect(scale(4)).toBeCloseTo(5);
    });

    it('merges a partial config with the defaults', () => {
      const scale = getValueScaler({ factorMax: 2 });

      expect(scale(2)).toBe(1);
      expect(scale(1)).toBeCloseTo(0.3 + Math.sqrt(0.5) * 0.7);
    });
  });

  describe('isSamePropSetter', () => {
    const first = () => ({});
    const second = () => ({});
    const prop = { className: 'base' };

    it('compares non-array setters by reference', () => {
      expect(isSamePropSetter(first, first)).toBe(true);
      expect(isSamePropSetter(first, second)).toBe(false);
      expect(isSamePropSetter(prop, { ...prop })).toBe(false);
    });

    it('compares array setters element by element', () => {
      const spec = [first, prop];

      expect(isSamePropSetter(spec, [first, prop])).toBe(true);
      expect(isSamePropSetter(spec, [first, { ...prop }])).toBe(false);
    });

    it('returns false when array lengths differ or only one setter is an array', () => {
      expect(isSamePropSetter([first], [first, prop])).toBe(false);
      expect(isSamePropSetter([first], first)).toBe(false);
      expect(isSamePropSetter(first, [first])).toBe(false);
    });
  });
});
