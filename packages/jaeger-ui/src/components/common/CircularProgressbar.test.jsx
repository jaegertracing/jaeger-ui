// Copyright (c) 2020 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { screen, render } from '@testing-library/react';

import CircularProgressbar from './CircularProgressbar';
import '@testing-library/jest-dom';

function getSvgElements(container) {
  return {
    path: container.querySelector('.CircularProgressbar-path'),
    trail: container.querySelector('.CircularProgressbar-trail'),
    text: container.querySelector('.CircularProgressbar-text'),
  };
}

describe('CircularProgressbar', () => {
  const minProps = {
    maxValue: 108,
    value: 42,
  };

  const fullProps = {
    ...minProps,
    backgroundHue: 0,
    decorationHue: 120,
    strokeWidth: 8,
    text: 'test text',
  };

  it('handles minimal props', () => {
    render(<CircularProgressbar {...minProps} />);

    expect(screen.getByTestId('circular-progress-bar')).toBeInTheDocument();
  });

  it('renders as expected with all props', () => {
    const { container } = render(<CircularProgressbar {...fullProps} />);

    expect(screen.getByTestId('circular-progress-bar')).toBeInTheDocument();
    expect(screen.getByText(fullProps.text)).toBeInTheDocument();

    const { path, trail, text } = getSvgElements(container);
    // jsdom serializes valid hsl(...) values to rgb(...) and drops invalid hsl(NaN%) declarations.
    expect(path.style.stroke).toBe('rgb(53, 238, 53)');
    expect(text.style.fill).toBe('rgb(53, 238, 53)');
    expect(trail.style.stroke).toBe('rgb(244, 31, 31)');
  });

  it.each([
    ['zero maxValue and zero value', 0, 0],
    ['zero maxValue and positive value', 5, 0],
    ['negative maxValue', 5, -10],
    ['non-finite maxValue', 5, Infinity],
    ['NaN maxValue', 5, NaN],
    ['NaN value', NaN, 100],
    ['Infinity value', Infinity, 100],
  ])('produces valid colors and path offset for %s', (_label, value, maxValue) => {
    const { container } = render(
      <CircularProgressbar backgroundHue={120} decorationHue={0} maxValue={maxValue} text="0" value={value} />
    );

    const { path, trail, text } = getSvgElements(container);
    expect(path.style.stroke).toBe('rgb(214, 194, 194)');
    expect(text.style.fill).toBe('rgb(214, 194, 194)');
    expect(trail.style.stroke).toBe('rgb(0, 255, 0)');
    expect(path.style.strokeDashoffset).not.toContain('NaN');
  });

  it('clamps value above maxValue so saturation and trail color stay valid', () => {
    const { container } = render(
      <CircularProgressbar backgroundHue={120} decorationHue={0} maxValue={100} text="150" value={150} />
    );

    const { path, trail, text } = getSvgElements(container);
    expect(path.style.stroke).toBe('rgb(255, 0, 0)');
    expect(text.style.fill).toBe('rgb(255, 0, 0)');
    expect(trail.style.stroke).toBe('rgb(194, 214, 194)');
    expect(path.style.strokeDashoffset).not.toContain('NaN');
  });

  it('clamps negative value to 0 so stroke and text colors stay valid', () => {
    const { container } = render(
      <CircularProgressbar backgroundHue={120} decorationHue={0} maxValue={100} text="-5" value={-5} />
    );

    const { path, trail, text } = getSvgElements(container);
    expect(path.style.stroke).toBe('rgb(214, 194, 194)');
    expect(text.style.fill).toBe('rgb(214, 194, 194)');
    expect(trail.style.stroke).toBe('rgb(0, 255, 0)');
    expect(path.style.strokeDashoffset).not.toContain('NaN');
  });

  it('preserves exact trail color arithmetic for in-range values like 80/81', () => {
    const { container } = render(
      <CircularProgressbar backgroundHue={120} decorationHue={0} maxValue={81} text="80" value={80} />
    );

    const { trail } = getSvgElements(container);
    // hsl(120, 47%, 71%) — whereas (1 - value / maxValue) rounds across Math.ceil to 70%.
    expect(trail.style.stroke).toBe('rgb(146, 216, 146)');
  });
});
