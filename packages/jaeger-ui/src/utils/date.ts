// Copyright (c) 2026 The Jaeger Authors.
// Copyright (c) 2017 Uber Technologies, Inc.
// SPDX-License-Identifier: Apache-2.0

import dayjs, { ConfigType, type Dayjs } from 'dayjs';
import _dropWhile from 'lodash/dropWhile';
import _round from 'lodash/round';
import _duration, { DurationUnitType } from 'dayjs/plugin/duration';
import _relativeTime from 'dayjs/plugin/relativeTime';

import { toFloatPrecision } from './number';
import { Microseconds } from '../types/units';
import type { Config } from '../types/config';
import getConfig from './config/get-config';

dayjs.extend(_duration);
dayjs.extend(_relativeTime);

const TODAY = 'Today';
const YESTERDAY = 'Yesterday';

export const STANDARD_DATE_FORMAT = 'YYYY-MM-DD';
export const STANDARD_TIME_FORMAT = 'HH:mm';
export const STANDARD_DATETIME_FORMAT = 'MMMM D YYYY, HH:mm:ss.SSS';
export function getConfiguredTimeFormat(): Config['timeFormat'] {
  const { timeFormat } = getConfig();
  return timeFormat === '12h' || timeFormat === '24h' ? timeFormat : undefined;
}

/** @constant 1ms as the number of microseconds, which is the precision of Jaeger timestamps */
export const ONE_MILLISECOND = 1000 * 1;

const ONE_SECOND = 1000 * ONE_MILLISECOND;
const ONE_MINUTE = 60 * ONE_SECOND;
const ONE_HOUR = 60 * ONE_MINUTE;
const ONE_DAY = 24 * ONE_HOUR;

const DEFAULT_MS_PRECISION = Math.log10(ONE_MILLISECOND);

const UNIT_STEPS: { unit: string; microseconds: number; ofPrevious: number }[] = [
  { unit: 'd', microseconds: ONE_DAY, ofPrevious: 24 },
  { unit: 'h', microseconds: ONE_HOUR, ofPrevious: 60 },
  { unit: 'm', microseconds: ONE_MINUTE, ofPrevious: 60 },
  { unit: 's', microseconds: ONE_SECOND, ofPrevious: 1000 },
  { unit: 'ms', microseconds: ONE_MILLISECOND, ofPrevious: 1000 },
  { unit: 'μs', microseconds: 1, ofPrevious: 1000 },
];

// The resolutions that a tick label can be rounded to, in microseconds, largest first.
const TICK_LABEL_RESOLUTIONS = [ONE_HOUR, ONE_MINUTE, ONE_SECOND, 100000, 10000, 1000, 100, 10, 1];

type ShortTimeUnit = 'μs' | 'ms' | 's' | 'm' | 'h' | 'd';
type LongTimeUnit = 'microseconds' | 'milliseconds' | 'seconds' | 'minutes' | 'hours' | 'days';

const timeUnitToShortTermMapper: {
  [key in LongTimeUnit]: ShortTimeUnit;
} = {
  microseconds: 'μs',
  milliseconds: 'ms',
  seconds: 's',
  minutes: 'm',
  hours: 'h',
  days: 'd',
} as const;

/**
 * @param {number} timestamp
 * @param {number} initialTimestamp
 * @param {number} totalDuration
 * @return {number} 0-100 percentage
 */
export function getPercentageOfDuration(duration: number, totalDuration: number): number {
  return (duration / totalDuration) * 100;
}

const quantizeDuration = (duration: number, floatPrecision: number, conversionFactor: number): number =>
  toFloatPrecision(duration / conversionFactor, floatPrecision) * conversionFactor;

/**
 * @param {number} duration - Unix Time
 * @return {string} formatted, unit-labelled string with time in milliseconds
 *
 * @example
 * ```
 * formatDate(0) // => 1970-01-01
 * ```
 */
export function formatDate(duration: number): string {
  return dayjs(duration / ONE_MILLISECOND).format(STANDARD_DATE_FORMAT);
}

/**
 * @param {number} duration - Unix Time
 * @return {string} formatted, unit-labelled string with time in milliseconds
 *
 * @example
 * ```
 * formatTime(0) // => 00:00
 * ```
 */
export function formatTime(duration: number): string {
  return dayjs(duration / ONE_MILLISECOND).format(STANDARD_TIME_FORMAT);
}

/**
 * Formats a Dayjs value or a timestamp in microseconds using the view's date and time pattern.
 * Expects `h`, `hh`, or `HH` before a colon and an optional trailing ` a` or ` A`.
 */
export function formatDisplayTime(timestamp: number | Dayjs, viewFormat: string): string {
  const timeFormat = getConfiguredTimeFormat();
  let format = viewFormat;
  if (timeFormat === '24h') {
    format = viewFormat.replace(/hh?(?=:)/, 'HH').replace(/ [aA]$/, '');
  } else if (timeFormat === '12h' && viewFormat.includes('HH:')) {
    format = viewFormat.replace('HH:', 'h:') + ' a';
  }
  const date = typeof timestamp === 'number' ? dayjs(timestamp / ONE_MILLISECOND) : timestamp;
  return date.format(format);
}

/**
 * @param duration - Unix timestamp in microseconds
 * @return relative, human-readable time string
 *
 * @example
 * ```
 * formatRelativeTime(Date.now() * 1000) // => 'a few seconds ago'
 * ```
 */
export function formatRelativeTime(duration: Microseconds): string {
  return dayjs(duration / ONE_MILLISECOND).fromNow();
}

/**
 * @param {number} duration - Unix Time
 * @return {string} formatted, unit-labelled string with time in milliseconds
 *
 * @example
 * ```
 * formatMillisecondTime(1_000) // => 1ms
 * formatMillisecondTime(10_000) // => 10ms
 * ```
 */
export function formatMillisecondTime(duration: number): string {
  const targetDuration = quantizeDuration(duration, DEFAULT_MS_PRECISION, ONE_MILLISECOND);
  return `${dayjs.duration(targetDuration / ONE_MILLISECOND).asMilliseconds()}ms`;
}

/**
 * @param {number} duration - Unix Time
 * @return {string} formatted, unit-labelled string with time in seconds
 *
 * @example
 * ```
 * formatSecondTime(1_000_000) // => 1s
 * formatSecondTime(10_000_000) // => 10s
 * ```
 */
export function formatSecondTime(duration: number): string {
  const targetDuration = quantizeDuration(duration, DEFAULT_MS_PRECISION, ONE_SECOND);
  return `${dayjs.duration(targetDuration / ONE_MILLISECOND).asSeconds()}s`;
}

/**
 * Humanizes a duration for display with up to two units.
 * Shows both primary and secondary units when applicable (e.g., "2d 3h").
 * For decimal-based units (μs, ms, s), displays as a decimal (e.g., "2.36ms").
 *
 * Use this function ONLY when maximum precision matters — specifically for relative
 * offset comparisons where small differences between consecutive values are meaningful
 * (e.g., event timestamps, relative start times shown side-by-side). For standalone
 * latency measurements (span durations, trace durations), use
 * `formatDurationCompact` instead.
 *
 * @param duration - Duration in microseconds
 * @returns Formatted string with up to 2 units (e.g., "2.36ms", "2d 3h")
 *
 * @example
 * formatDuration(2357) // => "2.36ms"
 * formatDuration(183840000000) // => "2d 3h"
 */
export function formatDuration(duration: Microseconds): string {
  const selectUnits = (value: number) =>
    _dropWhile(
      UNIT_STEPS,
      ({ microseconds }, index) => index < UNIT_STEPS.length - 1 && microseconds > value
    );

  const [primaryUnit, secondaryUnit] = selectUnits(duration);

  if (primaryUnit.ofPrevious === 1000) {
    const roundedValue = _round(duration / primaryUnit.microseconds, 2);
    // Rounding can reach the base of the next unit up, e.g. 59.9995s rounds to 60,
    // which is a minute and not "60s". nextUnit.ofPrevious is how many primary
    // units fit in that unit, so equality is exactly the carry, and the carried
    // value is always 1 because the rounded value cannot exceed the base.
    const nextUnit = UNIT_STEPS[UNIT_STEPS.indexOf(primaryUnit) - 1];
    if (nextUnit && roundedValue === nextUnit.ofPrevious) {
      return `1${nextUnit.unit}`;
    }
    return `${roundedValue}${primaryUnit.unit}`;
  }

  const roundedDuration = Math.round(duration / secondaryUnit.microseconds) * secondaryUnit.microseconds;
  const [carriedPrimaryUnit, carriedSecondaryUnit] = selectUnits(roundedDuration);

  const primaryValue = Math.floor(roundedDuration / carriedPrimaryUnit.microseconds);
  const primaryUnitString = `${primaryValue}${carriedPrimaryUnit.unit}`;
  const secondaryValue =
    Math.round(roundedDuration / carriedSecondaryUnit.microseconds) % carriedPrimaryUnit.ofPrevious;
  const secondaryUnitString = `${secondaryValue}${carriedSecondaryUnit.unit}`;
  return secondaryValue === 0 ? primaryUnitString : `${primaryUnitString} ${secondaryUnitString}`;
}

export function formatRelativeDate(value: ConfigType, fullMonthName = false): string {
  const m = dayjs.isDayjs(value) ? value : dayjs(value);

  const monthFormat = fullMonthName ? 'MMMM' : 'MMM';
  const today = dayjs();
  // Compare calendar dates by UTC day ordinal from the local year/month/day
  // components. Diffing local midnights instead breaks on DST days: when
  // midnight is skipped, startOf('day') returns 01:00 and a 23-hour day
  // truncates to 0 whole days, so yesterday would read as "Today".
  const dayOrdinal = (d: dayjs.Dayjs) => Date.UTC(d.year(), d.month(), d.date());
  const diffDays = Math.round((dayOrdinal(today) - dayOrdinal(m)) / 86400000);
  if (diffDays === 0) {
    return TODAY;
  }
  // Checked before the year comparison: on January 1, December 31 is still
  // "Yesterday" even though it is in the previous year.
  if (diffDays === 1) {
    return YESTERDAY;
  }
  if (today.year() !== m.year()) {
    return m.format(`${monthFormat} D, YYYY`);
  }
  return m.format(`${monthFormat} D`);
}

export const getSuitableTimeUnit = (microseconds: number): LongTimeUnit => {
  if (microseconds < 1000) {
    return 'microseconds';
  }

  const durationInMilliseconds = dayjs.duration(microseconds / 1000, 'ms');

  const longUnitsDescending: Exclude<LongTimeUnit, 'microseconds'>[] = [
    'days',
    'hours',
    'minutes',
    'seconds',
    'milliseconds',
  ];

  return longUnitsDescending.find(timeUnit => {
    const durationInTimeUnit = durationInMilliseconds.as(timeUnit);

    return durationInTimeUnit >= 1;
  })!;
};

export function convertTimeUnitToShortTerm(timeUnit: LongTimeUnit): ShortTimeUnit | '' {
  return timeUnitToShortTermMapper[timeUnit] ?? '';
}

export function convertToTimeUnit(microseconds: number, targetTimeUnit: string): number {
  if (targetTimeUnit === 'microseconds') {
    return microseconds;
  }

  return dayjs.duration(microseconds / 1000, 'ms').as(targetTimeUnit as DurationUnitType);
}

/**
 * Formats a duration in microseconds as a compact string.
 *
 * - Below 1ms the value is shown in whole microseconds: 0.4 is "0μs", 999.4 is "999μs".
 * - Below one minute it is rounded to 3 significant digits, and trailing zeros after the
 *   decimal point are dropped: 1000 is "1ms", 1835200 is "1.84s", 50000 is "50ms".
 * - From one minute up it is shown as up to two whole units, the same values that
 *   formatDuration() shows but without the space, so that the result is one token that
 *   cannot wrap: "1m9s", "16h42m", "1d5h". A reader would have to convert a decimal
 *   fraction of a minute to seconds: "1.15m" is 1 minute 9 seconds.
 * - A value never shows as 1000ms or 60s. When rounding would produce that, the next unit
 *   is used: 999.5ms is "1s", 59.95s is "1m".
 *
 * Use this for all standalone latency displays: span durations, trace durations, table
 * cells. For the labels of an axis use `formatDurationTickLabels`. Prefer this over
 * `formatDuration` unless you specifically need
 * the higher precision for relative offset comparisons below one minute.
 *
 * @param microseconds - Duration in microseconds
 * @returns Formatted string, e.g. "136ms", "1.84s", "1m9s"
 *
 * @example
 * formatDurationCompact(123) // => "123μs"
 * formatDurationCompact(13835) // => "13.8ms"
 * formatDurationCompact(135842) // => "136ms"
 * formatDurationCompact(1835200) // => "1.84s"
 * formatDurationCompact(69000000) // => "1m9s"
 */
export function formatDurationCompact(microseconds: Microseconds): string {
  const roundTo3Digits = (value: number) => Number(value.toPrecision(3));

  // Each branch rounds before it renders, so the range check belongs on the
  // rounded value and not on the raw one: 999.5ms rounds to 1000ms, which is
  // the base of the next unit and a fourth significant digit.
  const us = Math.round(microseconds);
  if (us < 1000) {
    return `${us}μs`;
  }

  const ms = roundTo3Digits(microseconds / ONE_MILLISECOND);
  if (ms < 1000) {
    return `${ms}ms`;
  }

  const s = roundTo3Digits(microseconds / ONE_SECOND);
  if (s < 60) {
    return `${s}s`;
  }

  // 59.95s rounds to 60s here, but formatDuration() would show it as "59.95s".
  return formatDuration(Math.max(microseconds, ONE_MINUTE) as Microseconds).replace(' ', '');
}

/**
 * Formats the label of one tick of a duration axis whose ticks are tickDistance apart.
 *
 * formatDurationCompact() rounds a value relative to its own size, so two ticks that are
 * close together can get the same label: on a 5-minute trace zoomed to a 2-second window
 * it gives "3m20s", "3m21s", "3m21s". This function rounds every label of the axis to the
 * same resolution, the largest of 1h, 1m, 1s, 0.1s and so on down to 1μs that is at most a
 * hundredth of the distance between two ticks: "3m20s", "3m20.5s", "3m21s". Neighboring
 * labels therefore differ, and a label is at most half a percent of that distance away
 * from its tick. Both hold only down to whole microseconds, the precision of the
 * timestamps: ticks that are less than 100μs apart, or that have no positive distance,
 * are rounded to 1μs.
 *
 * A unit whose value is zero is left out, as in "1h30s".
 *
 * @param duration - Duration at the tick, in microseconds
 * @param tickDistance - Distance between two neighboring ticks, or a lower bound of it, in
 *   microseconds
 */
export function formatDurationTickLabel(duration: Microseconds, tickDistance: number): string {
  const resolution = TICK_LABEL_RESOLUTIONS.find(candidate => candidate <= tickDistance / 100) ?? 1;
  const roundedDuration = Math.round(duration / resolution) * resolution;
  if (roundedDuration < ONE_MILLISECOND) {
    return `${roundedDuration}μs`;
  }
  if (roundedDuration < ONE_SECOND) {
    return `${roundedDuration / ONE_MILLISECOND}ms`;
  }
  return [
    { value: Math.floor(roundedDuration / ONE_DAY), unit: 'd' },
    { value: Math.floor((roundedDuration % ONE_DAY) / ONE_HOUR), unit: 'h' },
    { value: Math.floor((roundedDuration % ONE_HOUR) / ONE_MINUTE), unit: 'm' },
    { value: (roundedDuration % ONE_MINUTE) / ONE_SECOND, unit: 's' },
  ]
    .filter(({ value }) => value > 0)
    .map(({ value, unit }) => `${value}${unit}`)
    .join('');
}

/**
 * Formats the labels of a duration axis that has numTicks evenly spaced ticks from start
 * to end, each with formatDurationTickLabel().
 *
 * @param start - Duration at the first tick, in microseconds
 * @param end - Duration at the last tick, in microseconds
 * @param numTicks - Number of ticks, including the first and the last
 */
export function formatDurationTickLabels(start: Microseconds, end: Microseconds, numTicks: number): string[] {
  const tickDistance = numTicks > 1 ? (end - start) / (numTicks - 1) : 0;
  return Array.from({ length: numTicks }, (_, i) =>
    formatDurationTickLabel((start + i * tickDistance) as Microseconds, tickDistance)
  );
}
