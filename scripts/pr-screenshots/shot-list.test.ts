// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { imageFileName, parseShotList, readShotList } from './shot-list.ts';

const MINIMAL_SHOT = { name: 'search-form', title: 'The search form', url: '/search' };

describe('parseShotList', () => {
  it('fills the fields that a shot leaves out', () => {
    expect(parseShotList([MINIMAL_SHOT])).toEqual([
      {
        name: 'search-form',
        title: 'The search form',
        url: '/search',
        sides: ['before', 'after'],
        themes: ['light'],
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 2,
        steps: [],
      },
    ]);
  });

  it('keeps the fields that a shot states', () => {
    const shot = {
      ...MINIMAL_SHOT,
      sides: ['after'],
      themes: ['dark', 'light'],
      viewport: { width: 800, height: 600 },
      deviceScaleFactor: 1,
      steps: [
        { click: 'text=Find Traces', times: 2 },
        { hover: '.SearchForm' },
        { focus: 'role=button[name="Display"]' },
        { press: 'Tab', times: 3 },
        { waitFor: '.ant-popover' },
      ],
      captureArea: { elements: '.ant-popover', margin: 40 },
    };
    expect(parseShotList([shot])).toEqual([shot]);
  });

  it('accepts a capture area that is a fixed rectangle', () => {
    const captureArea = { clip: { x: 0, y: 48, width: 1000, height: 520 } };
    expect(parseShotList([{ ...MINIMAL_SHOT, captureArea }])[0].captureArea).toEqual(captureArea);
  });

  // Each message is the problem, and the line after it is the place in the shot list.
  it.each([
    ['an object in place of the list', { shots: [] }, 'expected array, received object'],
    ['an empty list', [], 'expected array to have >=1 items'],
    ['a shot that is a string', ['search-form'], 'expected object, received string\n  → at [0]'],
    ['a misspelled field', [{ ...MINIMAL_SHOT, step: [] }], 'Unrecognized key: "step"\n  → at [0]'],
    [
      'a missing name',
      [{ title: 'The search form', url: '/search' }],
      'expected string, received undefined\n  → at [0].name',
    ],
    [
      'a name with a space',
      [{ ...MINIMAL_SHOT, name: 'search form' }],
      'must match pattern /^[a-z0-9]+(-[a-z0-9]+)*$/\n  → at [0].name',
    ],
    [
      'a missing title',
      [{ name: 'search-form', url: '/search' }],
      'expected string, received undefined\n  → at [0].title',
    ],
    [
      'a title of two lines',
      [{ ...MINIMAL_SHOT, title: 'The search\nform' }],
      'a title is one line, because a line break would end the row of its table\n  → at [0].title',
    ],
    [
      'a URL with an origin',
      [{ ...MINIMAL_SHOT, url: 'http://localhost/search' }],
      'must start with "/"\n  → at [0].url',
    ],
    [
      'an unknown side',
      [{ ...MINIMAL_SHOT, sides: ['head'] }],
      'expected one of "before"|"after"\n  → at [0].sides[0]',
    ],
    ['no side', [{ ...MINIMAL_SHOT, sides: [] }], 'expected array to have >=1 items\n  → at [0].sides'],
    [
      'an unknown theme',
      [{ ...MINIMAL_SHOT, themes: ['blue'] }],
      'expected one of "light"|"dark"\n  → at [0].themes[0]',
    ],
    [
      'a theme named twice',
      [{ ...MINIMAL_SHOT, themes: ['light', 'light'] }],
      'a theme is named once, because a second image of it would replace the file of the first\n  → at [0].themes',
    ],
    [
      'a viewport without a height',
      [{ ...MINIMAL_SHOT, viewport: { width: 800 } }],
      'expected number, received undefined\n  → at [0].viewport.height',
    ],
    [
      'a scale factor of zero',
      [{ ...MINIMAL_SHOT, deviceScaleFactor: 0 }],
      'expected number to be >0\n  → at [0].deviceScaleFactor',
    ],
    [
      'steps that are one step',
      [{ ...MINIMAL_SHOT, steps: { click: 'a' } }],
      'expected array, received object\n  → at [0].steps',
    ],
    [
      'an unknown step',
      [{ ...MINIMAL_SHOT, steps: [{ type: 'a' }] }],
      'a step has one of click, hover, focus, press or waitFor, and only click and press take times\n  → at [0].steps[0]',
    ],
    [
      'a step with two actions',
      [{ ...MINIMAL_SHOT, steps: [{ hover: 'a' }, { click: 'a', hover: 'b' }] }],
      'a step has one of click, hover, focus, press or waitFor, and only click and press take times\n  → at [0].steps[1]',
    ],
    [
      'a step without a selector',
      [{ ...MINIMAL_SHOT, steps: [{ click: '' }] }],
      'expected string to have >=1 characters\n  → at [0].steps[0].click',
    ],
    [
      'a repeated hover',
      [{ ...MINIMAL_SHOT, steps: [{ hover: 'a', times: 2 }] }],
      'Unrecognized key: "times"\n  → at [0].steps[0]',
    ],
    [
      'a click repeated 0 times',
      [{ ...MINIMAL_SHOT, steps: [{ click: 'a', times: 0 }] }],
      'expected number to be >0\n  → at [0].steps[0].times',
    ],
    [
      'an empty capture area',
      [{ ...MINIMAL_SHOT, captureArea: {} }],
      'a capture area has either elements, with an optional margin, or a clip of x, y, width and height\n  → at [0].captureArea',
    ],
    [
      'a capture area of both kinds',
      [{ ...MINIMAL_SHOT, captureArea: { elements: 'a', clip: { x: 0, y: 0, width: 1, height: 1 } } }],
      'a capture area has either elements, with an optional margin, or a clip of x, y, width and height\n  → at [0].captureArea',
    ],
    [
      'a rectangle without a height',
      [{ ...MINIMAL_SHOT, captureArea: { clip: { x: 0, y: 0, width: 10 } } }],
      'a capture area has either elements, with an optional margin, or a clip of x, y, width and height\n  → at [0].captureArea',
    ],
    [
      'a negative margin',
      [{ ...MINIMAL_SHOT, captureArea: { elements: 'a', margin: -1 } }],
      'expected number to be >=0\n  → at [0].captureArea.margin',
    ],
    [
      'two shots with one name',
      [MINIMAL_SHOT, { ...MINIMAL_SHOT, url: '/dependencies' }],
      'two shots have the name "search-form"',
    ],
  ])('rejects %s', (_, shotList, message) => {
    expect(() => parseShotList(shotList)).toThrow(message);
  });
});

describe('readShotList', () => {
  const exampleFile = path.join(import.meta.dirname, 'example.shot-list.json');

  it('reads the example', async () => {
    const shots = await readShotList(exampleFile);
    expect(shots.map(shot => shot.name)).toEqual(['display-popover', 'spacing-help', 'many-services']);
  });

  it('names the file in the error of a shot list that is not JSON', async () => {
    await expect(readShotList(import.meta.filename)).rejects.toThrow(
      `${import.meta.filename} is not a shot list:\n`
    );
  });
});

describe('imageFileName', () => {
  it('joins the name of the shot, the side and the theme', () => {
    const [shot] = parseShotList([MINIMAL_SHOT]);
    expect(imageFileName(shot, 'before', 'dark')).toBe('search-form.before.dark.png');
  });
});
