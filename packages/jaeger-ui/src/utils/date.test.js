// Copyright (c) 2026 The Jaeger Authors.
// Copyright (c) 2020 The Jaeger Authors
// SPDX-License-Identifier: Apache-2.0

import {
  formatDuration,
  getSuitableTimeUnit,
  convertTimeUnitToShortTerm,
  convertToTimeUnit,
  formatRelativeDate,
  ONE_MILLISECOND,
  formatDate,
  formatTime,
  formatDisplayTime,
  STANDARD_DATETIME_FORMAT,
  formatMillisecondTime,
  formatSecondTime,
  formatDurationCompact,
  formatDurationTickLabel,
  formatDurationTickLabels,
} from './date';
import getConfig from './config/get-config';

vi.mock('./config/get-config', () => mockDefault(vi.fn(() => ({}))));

const ONE_SECOND = 1000 * ONE_MILLISECOND;
const ONE_MINUTE = 60 * ONE_SECOND;
const ONE_HOUR = 60 * ONE_MINUTE;
const ONE_DAY = 24 * ONE_HOUR;

describe('formatDuration', () => {
  it('keeps microseconds the same', () => {
    expect(formatDuration(1)).toBe('1μs');
  });

  it('displays a maximum of 2 units and rounds the last one', () => {
    const input = 10 * ONE_DAY + 13 * ONE_HOUR + 30 * ONE_MINUTE;
    expect(formatDuration(input)).toBe('10d 14h');
  });

  it('skips units that are empty', () => {
    const input = 2 * ONE_DAY + 5 * ONE_MINUTE;
    expect(formatDuration(input)).toBe('2d');
  });

  it('displays milliseconds in decimals', () => {
    const input = 2 * ONE_MILLISECOND + 357;
    expect(formatDuration(input)).toBe('2.36ms');
  });

  it('displays seconds in decimals', () => {
    const input = 2 * ONE_SECOND + 357 * ONE_MILLISECOND;
    expect(formatDuration(input)).toBe('2.36s');
  });

  it('displays minutes in split units', () => {
    const input = 2 * ONE_MINUTE + 30 * ONE_SECOND + 555 * ONE_MILLISECOND;
    expect(formatDuration(input)).toBe('2m 31s');
  });

  it('displays hours in split units', () => {
    const input = 2 * ONE_HOUR + 30 * ONE_MINUTE + 30 * ONE_SECOND;
    expect(formatDuration(input)).toBe('2h 31m');
  });

  it('displays times less than a μs', () => {
    const input = 0.1;
    expect(formatDuration(input)).toBe('0.1μs');
  });

  it('displays times of 0', () => {
    const input = 0;
    expect(formatDuration(input)).toBe('0μs');
  });

  it('carries a rounded-up secondary unit into the primary unit', () => {
    expect(formatDuration(ONE_HOUR + 59 * ONE_MINUTE + 36 * ONE_SECOND)).toBe('2h');
    expect(formatDuration(ONE_MINUTE + 59 * ONE_SECOND + 600 * ONE_MILLISECOND)).toBe('2m');
  });

  it('does not carry when the secondary unit rounds down', () => {
    expect(formatDuration(ONE_HOUR + 59 * ONE_MINUTE + 29 * ONE_SECOND)).toBe('1h 59m');
    expect(formatDuration(ONE_MINUTE + 59 * ONE_SECOND + 400 * ONE_MILLISECOND)).toBe('1m 59s');
  });

  it('carries across the day boundary', () => {
    expect(formatDuration(ONE_DAY - 20 * ONE_SECOND)).toBe('1d');
  });

  // A single decimal unit must not render its own base. Each pair below is one
  // microsecond either side of a carry boundary, so the carry shows as a change
  // of unit rather than as "60s" or "1000ms", the malformation #4246 described
  // for the two-unit case.
  it.each([
    { input: 59994999, expected: '59.99s' },
    { input: 59995000, expected: '1m' },
    { input: 999994, expected: '999.99ms' },
    { input: 999995, expected: '1s' },
  ])('carries at the boundary: $input μs is $expected', ({ input, expected }) => {
    expect(formatDuration(input)).toBe(expected);
  });

  // The whole microsecond below each unit's base, and the base itself.
  it.each([
    { input: 59999999, expected: '1m' },
    { input: 60000000, expected: '1m' },
    { input: 999999, expected: '1s' },
    { input: 1000000, expected: '1s' },
  ])('carries up to the base: $input μs is $expected', ({ input, expected }) => {
    expect(formatDuration(input)).toBe(expected);
  });

  // Values that need no rounding at all, and the microsecond unit, which has no
  // whole-microsecond input that rounds up to its base.
  it.each([
    { input: 59500000, expected: '59.5s' },
    { input: 999, expected: '999μs' },
    { input: 1000, expected: '1ms' },
  ])('renders without a carry: $input μs is $expected', ({ input, expected }) => {
    expect(formatDuration(input)).toBe(expected);
  });
});

describe('getSuitableTimeUnit', () => {
  it('time unit should be microseconds', () => {
    const input = 999;
    expect(getSuitableTimeUnit(input)).toBe('microseconds');
  });
  it('time unit should be milliseconds', () => {
    const input = 5000;
    expect(getSuitableTimeUnit(input)).toBe('milliseconds');
  });
  it('time unit should be seconds', () => {
    const input = 5000000;
    expect(getSuitableTimeUnit(input)).toBe('seconds');
  });
  it('time unit should be minutes', () => {
    const input = 120000000;
    expect(getSuitableTimeUnit(input)).toBe('minutes');
  });
  it('time unit should be hours', () => {
    const input = 7200000000;
    expect(getSuitableTimeUnit(input)).toBe('hours');
  });
  it('time unit should be days', () => {
    const input = 172800000000;
    expect(getSuitableTimeUnit(input)).toBe('days');
  });
});

describe('convertTimeUnitToShortTerm', () => {
  it('convert non-existent timeUnit', () => {
    const input = 'aaa';
    expect(convertTimeUnitToShortTerm(input)).toBe('');
  });
  it('convert microseconds', () => {
    const input = 'microseconds';
    expect(convertTimeUnitToShortTerm(input)).toBe('μs');
  });

  it('convert milliseconds', () => {
    const input = 'milliseconds';
    expect(convertTimeUnitToShortTerm(input)).toBe('ms');
  });

  it('convert seconds', () => {
    const input = 'seconds';
    expect(convertTimeUnitToShortTerm(input)).toBe('s');
  });
  it('convert minutes', () => {
    const input = 'minutes';
    expect(convertTimeUnitToShortTerm(input)).toBe('m');
  });
  it('convert hours', () => {
    const input = 'hours';
    expect(convertTimeUnitToShortTerm(input)).toBe('h');
  });
  it('convert days', () => {
    const input = 'days';
    expect(convertTimeUnitToShortTerm(input)).toBe('d');
  });
});

describe('convertToTimeUnit', () => {
  it('convert duration to microseconds', () => {
    const input = 999;
    expect(convertToTimeUnit(input, 'microseconds')).toBe(999);
    expect(convertToTimeUnit(1500, 'microseconds')).toBe(1500);
  });
  it('convert duration to milliseconds', () => {
    const input = 5000;
    expect(convertToTimeUnit(input, 'milliseconds')).toBe(5);
  });
  it('converts durations under 1 ms to the target unit', () => {
    expect(convertToTimeUnit(500, 'milliseconds')).toBe(0.5);
    expect(convertToTimeUnit(999, 'milliseconds')).toBe(0.999);
  });
  it('convert duration to seconds', () => {
    const input = 5000000;
    expect(convertToTimeUnit(input, 'seconds')).toBe(5);
  });
  it('convert duration to minutes', () => {
    const input = 120000000;
    expect(convertToTimeUnit(input, 'minutes')).toBe(2);
  });
  it('convert duration to hours', () => {
    const input = 7200000000;
    expect(convertToTimeUnit(input, 'hours')).toBe(2);
  });
  it('convert duration to days', () => {
    const input = 172800000000;
    expect(convertToTimeUnit(input, 'days')).toBe(2);
  });
});

describe('formatRelativeDate', () => {
  let currentTimestamp;
  let currentDate;
  beforeEach(() => {
    // Set a fixed date to avoid issues like https://github.com/jaegertracing/jaeger-ui/issues/2090.
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2023, 7, 19, 10, 30));

    currentTimestamp = Date.now();
    currentDate = new Date(currentTimestamp);
  });

  it('Displays Date MMM-DD-YYYY (Different Year)', () => {
    const input = new Date(currentTimestamp);
    input.setFullYear(currentDate.getFullYear() - 2);
    expect(formatRelativeDate(input)).toBe('Aug 19, 2021');
  });
  it('Displays Today (Todays date)', () => {
    expect(formatRelativeDate(currentDate)).toBe('Today');
  });
  it('Displays YESTERDAY (Yesterday date)', () => {
    const input = new Date(currentTimestamp);
    input.setDate(currentDate.getDate() - 1);
    expect(formatRelativeDate(input)).toBe('Yesterday');
  });
  it('Displays MMM-DD (Same month different date)', () => {
    const input = new Date(currentTimestamp);
    input.setDate(currentDate.getDate() - 4);
    expect(formatRelativeDate(input)).toBe('Aug 15');
  });
  it('Displays YESTERDAY across the new year boundary', () => {
    jest.setSystemTime(new Date(2024, 0, 1, 10, 30));
    expect(formatRelativeDate(new Date(2023, 11, 31, 23, 0))).toBe('Yesterday');
  });
  it('Keeps the year for older dates from the previous year', () => {
    jest.setSystemTime(new Date(2024, 0, 1, 10, 30));
    expect(formatRelativeDate(new Date(2023, 11, 30, 23, 0))).toBe('Dec 30, 2023');
  });
  it('Displays YESTERDAY when DST skips midnight', () => {
    // America/Havana springs forward at midnight on 2026-03-08, so that
    // local day is 23 hours. Diffing local midnights truncates it to 0
    // days and would label March 8 as "Today" on March 9.
    const previousTz = process.env.TZ;
    process.env.TZ = 'America/Havana';
    try {
      jest.setSystemTime(new Date(2026, 2, 9, 10, 30));
      expect(formatRelativeDate(new Date(2026, 2, 8, 12, 0))).toBe('Yesterday');
      expect(formatRelativeDate(new Date(2026, 2, 9, 9, 0))).toBe('Today');
    } finally {
      if (previousTz === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = previousTz;
      }
    }
  });
});

describe('format microseconds', () => {
  const dateStr = 'January 1 2000, 10:00:00.000';
  const dateInMilliseconds = Date.parse(dateStr);

  it('formateDate formats microseconds to date', () => {
    const dateInMicroseconds = dateInMilliseconds * ONE_MILLISECOND;
    expect(formatDate(dateInMicroseconds)).toBe('2000-01-01');
  });

  it('formatTime formats microseconds to time', () => {
    const dateInMicroseconds = dateInMilliseconds * ONE_MILLISECOND;
    expect(formatTime(dateInMicroseconds)).toBe('10:00');
  });

  it('formatDisplayTime formats microseconds to standard date format', () => {
    const dateInMicroseconds = dateInMilliseconds * ONE_MILLISECOND;
    expect(formatDisplayTime(dateInMicroseconds, STANDARD_DATETIME_FORMAT)).toBe(
      'January 1 2000, 10:00:00.000'
    );
  });

  it('formatMillisecondTime formats microseconds to milliseconds', () => {
    const durationInMicroseconds = 1000 * ONE_MILLISECOND;
    expect(formatMillisecondTime(durationInMicroseconds)).toBe('1000ms');
  });

  it('formatSecondTime formats microseconds to seconds', () => {
    const durationInMicroseconds = 1000 * ONE_MILLISECOND;
    expect(formatSecondTime(durationInMicroseconds)).toBe('1s');
  });
});

describe('configured display timestamps', () => {
  afterEach(() => {
    getConfig.mockReturnValue({});
  });

  it.each([
    [0, '12:04:05 am', '00:04:05'],
    [12, '12:04:05 pm', '12:04:05'],
    [15, '3:04:05 pm', '15:04:05'],
  ])(
    'formats hour %s in both clock formats without changing search input values',
    (hour, twelve, twentyFour) => {
      const timestamp = new Date(2026, 9, 15, hour, 4, 5, 123).getTime() * ONE_MILLISECOND;

      getConfig.mockReturnValue({ timeFormat: '12h' });
      expect(formatDisplayTime(timestamp, 'h:mm:ss a')).toBe(twelve);
      expect(formatDisplayTime(timestamp, 'HH:mm')).toBe(twelve.replace(':05', ''));
      expect(formatDisplayTime(timestamp, STANDARD_DATETIME_FORMAT)).toBe(
        `October 15 2026, ${twelve.replace(' ', '.123 ')}`
      );
      expect(formatTime(timestamp)).toBe(`${String(hour).padStart(2, '0')}:04`);

      getConfig.mockReturnValue({ timeFormat: '24h' });
      expect(formatDisplayTime(timestamp, 'h:mm:ss a')).toBe(twentyFour);
      expect(formatDisplayTime(timestamp, 'HH:mm')).toBe(`${String(hour).padStart(2, '0')}:04`);
      expect(formatDisplayTime(timestamp, STANDARD_DATETIME_FORMAT)).toBe(
        `October 15 2026, ${twentyFour}.123`
      );
    }
  );

  it.each([undefined, null, 'invalid'])('keeps each view clock for timeFormat=%s', timeFormat => {
    getConfig.mockReturnValue({ timeFormat });
    const timestamp = new Date(2026, 9, 15, 15, 4, 5).getTime() * ONE_MILLISECOND;

    expect(formatDisplayTime(timestamp, 'h:mm:ss a')).toBe('3:04:05 pm');
    expect(formatDisplayTime(timestamp, 'HH:mm')).toBe('15:04');
    expect(formatDisplayTime(timestamp, STANDARD_DATETIME_FORMAT)).toBe('October 15 2026, 15:04:05.000');
    expect(formatDisplayTime(timestamp, 'MMMM D YYYY, h:mm:ss.SSS a')).toBe(
      'October 15 2026, 3:04:05.000 pm'
    );
  });
});

describe('formatDurationCompact', () => {
  describe('microseconds', () => {
    it('formats values < 1μs', () => {
      expect(formatDurationCompact(0)).toBe('0μs');
      expect(formatDurationCompact(0.4)).toBe('0μs');
      expect(formatDurationCompact(0.5)).toBe('1μs'); // rounds up
    });

    it('formats small microsecond values', () => {
      expect(formatDurationCompact(1)).toBe('1μs');
      expect(formatDurationCompact(123)).toBe('123μs');
      expect(formatDurationCompact(999)).toBe('999μs');
    });
  });

  describe('milliseconds', () => {
    it('formats values 1-10ms with at most 3 significant digits', () => {
      expect(formatDurationCompact(1000)).toBe('1ms');
      expect(formatDurationCompact(1500)).toBe('1.5ms');
      expect(formatDurationCompact(1836)).toBe('1.84ms');
      expect(formatDurationCompact(9994)).toBe('9.99ms');
      expect(formatDurationCompact(9999)).toBe('10ms'); // rounds to 10
    });

    it('formats values 10-100ms with at most 3 significant digits', () => {
      expect(formatDurationCompact(10000)).toBe('10ms');
      expect(formatDurationCompact(13835)).toBe('13.8ms');
      expect(formatDurationCompact(50000)).toBe('50ms');
      expect(formatDurationCompact(99949)).toBe('99.9ms');
      expect(formatDurationCompact(99950)).toBe('100ms');
      expect(formatDurationCompact(99999)).toBe('100ms'); // rounds to 100
    });

    it('formats values 100-1000ms with rounding', () => {
      expect(formatDurationCompact(135842)).toBe('136ms');
      expect(formatDurationCompact(500000)).toBe('500ms');
      expect(formatDurationCompact(999000)).toBe('999ms');
    });
  });

  describe('seconds', () => {
    it('formats values 1-10s with at most 3 significant digits', () => {
      expect(formatDurationCompact(1000000)).toBe('1s');
      expect(formatDurationCompact(1835200)).toBe('1.84s');
      expect(formatDurationCompact(9999000)).toBe('10s');
    });

    it('formats values 10-60s with at most 3 significant digits', () => {
      expect(formatDurationCompact(15000000)).toBe('15s');
      expect(formatDurationCompact(45678000)).toBe('45.7s');
      expect(formatDurationCompact(59900000)).toBe('59.9s');
    });
  });

  describe('minutes', () => {
    it('formats values >= 60s as minutes and seconds', () => {
      expect(formatDurationCompact(60000000)).toBe('1m');
      expect(formatDurationCompact(69000000)).toBe('1m9s');
      expect(formatDurationCompact(150000000)).toBe('2m30s');
      expect(formatDurationCompact(600000000)).toBe('10m');
    });
  });

  describe('hours and days', () => {
    it.each([
      { input: 3600000000, expected: '1h' },
      { input: 7200000000, expected: '2h' },
      { input: 60000000000, expected: '16h40m' }, // 1000 minutes
      { input: 60120000000, expected: '16h42m' },
      { input: 104400000000, expected: '1d5h' },
      { input: 86400000000000, expected: '1000d' },
    ])('formats $input μs as $expected', ({ input, expected }) => {
      expect(formatDurationCompact(input)).toBe(expected);
    });

    // Each pair is two inputs 1μs apart, on either side of the point where the second unit
    // rounds up into the first.
    it.each([
      { input: 3599499999, expected: '59m59s' },
      { input: 3599500000, expected: '1h' },
      { input: 86369999999, expected: '23h59m' },
      { input: 86370000000, expected: '1d' },
    ])('carries at the boundary: $input μs is $expected', ({ input, expected }) => {
      expect(formatDurationCompact(input)).toBe(expected);
    });
  });

  describe('edge cases', () => {
    it('handles unit boundaries correctly', () => {
      expect(formatDurationCompact(999)).toBe('999μs');
      expect(formatDurationCompact(999.4)).toBe('999μs');
      expect(formatDurationCompact(999.5)).toBe('1ms');
      expect(formatDurationCompact(1000)).toBe('1ms');
      expect(formatDurationCompact(999999)).toBe('1s');
      expect(formatDurationCompact(1000000)).toBe('1s');
    });

    // Rounding to three significant digits can reach the base of the next unit.
    // Each pair is one microsecond either side of the boundary.
    it.each([
      { input: 999499, expected: '999ms' },
      { input: 999500, expected: '1s' },
      { input: 59949999, expected: '59.9s' },
      { input: 59950000, expected: '1m' },
    ])('carries at the boundary: $input μs is $expected', ({ input, expected }) => {
      expect(formatDurationCompact(input)).toBe(expected);
    });
  });
});

describe('formatDurationTickLabels', () => {
  it.each([
    {
      name: 'a 5-minute trace zoomed to a 2-second window',
      start: 200 * ONE_SECOND,
      end: 202 * ONE_SECOND,
      expected: ['3m20s', '3m20.5s', '3m21s', '3m21.5s', '3m22s'],
    },
    {
      name: 'a 30-second trace zoomed to a 20-millisecond window',
      start: 12345000,
      end: 12365000,
      expected: ['12.345s', '12.35s', '12.355s', '12.36s', '12.365s'],
    },
    {
      name: 'a 90-minute trace zoomed to a 2-minute window',
      start: 70 * ONE_MINUTE,
      end: 72 * ONE_MINUTE,
      expected: ['1h10m', '1h10m30s', '1h11m', '1h11m30s', '1h12m'],
    },
    {
      name: 'a 2-day trace zoomed to a 30-minute window',
      start: 2 * ONE_DAY + 10 * ONE_MINUTE,
      end: 2 * ONE_DAY + 40 * ONE_MINUTE,
      expected: ['2d10m', '2d17m30s', '2d25m', '2d32m30s', '2d40m'],
    },
    {
      name: 'a window of 20 microseconds',
      start: 5000,
      end: 5020,
      expected: ['5ms', '5.005ms', '5.01ms', '5.015ms', '5.02ms'],
    },
    {
      name: 'a whole trace of 4.2 milliseconds',
      start: 0,
      end: 4200,
      expected: ['0μs', '1.05ms', '2.1ms', '3.15ms', '4.2ms'],
    },
    {
      name: 'a whole trace of 10 minutes',
      start: 0,
      end: 10 * ONE_MINUTE,
      expected: ['0μs', '2m30s', '5m', '7m30s', '10m'],
    },
    {
      name: 'a whole trace of 2 hours',
      start: 0,
      end: 2 * ONE_HOUR,
      expected: ['0μs', '30m', '1h', '1h30m', '2h'],
    },
    {
      name: 'a window that starts between two round values',
      start: 200437000,
      end: 202437000,
      expected: ['3m20.437s', '3m20.937s', '3m21.437s', '3m21.937s', '3m22.437s'],
    },
  ])('gives distinct labels for $name', ({ start, end, expected }) => {
    expect(formatDurationTickLabels(start, end, 5)).toEqual(expected);
  });

  it('rounds a label to the largest resolution that is at most a hundredth of the tick distance', () => {
    // The ticks are 458.8ms apart, so the labels are rounded to 1ms.
    expect(formatDurationTickLabels(0, 1835200, 5)).toEqual(['0μs', '459ms', '918ms', '1.376s', '1.835s']);
  });

  it('formats a single tick', () => {
    expect(formatDurationTickLabels(1500, 9000, 1)).toEqual(['1.5ms']);
  });
});

describe('formatDurationTickLabel', () => {
  it('rounds to the resolution that the tick distance gives', () => {
    expect(formatDurationTickLabel(1234567, 2000)).toBe('1.23457s');
    expect(formatDurationTickLabel(1234567, 2000000)).toBe('1.23s');
  });

  it.each([0, -1, NaN, -Infinity])('rounds to 1μs when the tick distance is %s', tickDistance => {
    expect(formatDurationTickLabel(1234567, tickDistance)).toBe('1.234567s');
  });
});
