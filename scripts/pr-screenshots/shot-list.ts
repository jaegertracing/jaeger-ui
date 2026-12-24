// Copyright (c) 2026 The Jaeger Authors.
// SPDX-License-Identifier: Apache-2.0

import { readFile } from 'node:fs/promises';

import { z } from 'zod';

import type { ThemeMode } from '../../packages/jaeger-ui/src/components/App/ThemeStorage.ts';

/** "before" is the commit at which the branch left its base, and "after" is the working tree. */
const SideSchema = z.enum(['before', 'after']);
export type TSide = z.infer<typeof SideSchema>;
export const SIDES = SideSchema.options;

const ThemeSchema = z.enum(['light', 'dark']) satisfies z.ZodType<ThemeMode>;

/** A Playwright selector: CSS, text (`text=Trace Graph`) or role (`role=button[name="Display"]`). */
const SelectorSchema = z.string().min(1);
const RepeatCountSchema = z.int().positive().optional();

/**
 * One action on the page before the capture. A step acts on the first element that matches its
 * selector, once that element is visible. `press` takes a key name of Playwright, such as `Tab`,
 * `Enter` or `ArrowDown`, and sends it to the element that has the focus. An option of a menu
 * or of a group is chosen with `click`.
 */
const StepSchema = z.union(
  [
    z.strictObject({ click: SelectorSchema, times: RepeatCountSchema }),
    z.strictObject({ hover: SelectorSchema }),
    z.strictObject({ focus: SelectorSchema }),
    z.strictObject({ press: z.string().min(1), times: RepeatCountSchema }),
    z.strictObject({ waitFor: SelectorSchema }),
  ],
  { error: 'a step has one of click, hover, focus, press or waitFor, and only click and press take times' }
);
export type TStep = z.infer<typeof StepSchema>;

const RectSchema = z.strictObject({
  x: z.int().nonnegative(),
  y: z.int().nonnegative(),
  width: z.int().positive(),
  height: z.int().positive(),
});
export type IRect = z.infer<typeof RectSchema>;

/**
 * The part of the viewport that an image keeps, in CSS px. `elements` keeps the smallest
 * rectangle that holds every element that matches the selector, grown by `margin` on each edge
 * and cut at the edges of the viewport.
 */
const CaptureAreaSchema = z.union(
  [
    z.strictObject({ elements: SelectorSchema, margin: z.number().nonnegative().optional() }),
    z.strictObject({ clip: RectSchema }),
  ],
  {
    error: 'a capture area has either elements, with an optional margin, or a clip of x, y, width and height',
  }
);
export type TCaptureArea = z.infer<typeof CaptureAreaSchema>;

/**
 * A shot describes one state of one page. It yields one image for each of its sides in each of
 * its themes, so that the images of a pair differ only in the commit that served the page.
 */
const ShotSchema = z.strictObject({
  /** The stem of the names of the image files: lower-case words joined by `-`. */
  name: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  /** The caption of the pair in screenshots.md, and the alt text of its images, on one line. */
  title: z
    .string()
    .min(1)
    .regex(/^[^\r\n]*$/, 'a title is one line, because a line break would end the row of its table'),
  /** The path and the query of the page, for example `/deep-dependencies?service=service-a`. */
  url: z.string().startsWith('/'),
  /** A shot of a state that exists on one side only names that side. */
  sides: z
    .array(SideSchema)
    .min(1)
    .default([...SIDES]),
  themes: z
    .array(ThemeSchema)
    .min(1)
    .refine(themes => new Set(themes).size === themes.length, {
      error: 'a theme is named once, because a second image of it would replace the file of the first',
    })
    .default(['light']),
  /** In CSS px. */
  viewport: z
    .strictObject({ width: z.int().positive(), height: z.int().positive() })
    .default({ width: 1440, height: 900 }),
  deviceScaleFactor: z.number().positive().default(2),
  /** An empty list gives the page as it opens. */
  steps: z.array(StepSchema).default([]),
  /** Without it the image is the whole viewport. */
  captureArea: CaptureAreaSchema.optional(),
});
export type IShot = z.infer<typeof ShotSchema>;

/** A shot list is the input of one pull request. */
const ShotListSchema = z.array(ShotSchema).min(1);

export function parseShotList(shotList: unknown): IShot[] {
  const result = ShotListSchema.safeParse(shotList);
  if (!result.success) throw new Error(z.prettifyError(result.error));
  const names = result.data.map(shot => shot.name);
  const duplicateName = names.find((name, index) => names.indexOf(name) !== index);
  if (duplicateName) {
    throw new Error(`two shots have the name "${duplicateName}", so they would write the same files`);
  }
  return result.data;
}

export async function readShotList(shotListFile: string): Promise<IShot[]> {
  try {
    return parseShotList(JSON.parse(await readFile(shotListFile, 'utf8')));
  } catch (error) {
    throw new Error(`${shotListFile} is not a shot list:\n${(error as Error).message}`, { cause: error });
  }
}

/** `<name>.<side>.<theme>.png` */
export function imageFileName(shot: IShot, side: TSide, theme: ThemeMode): string {
  return `${shot.name}.${side}.${theme}.png`;
}
