import { expect, test } from 'vitest';

import { dayIn, startOfDay } from './time-zone.ts';

test('a day starts at another moment in another time zone', () => {
  const late = new Date('2026-12-24T23:30:00Z');
  expect(dayIn('UTC', late)).toBe('2026-12-24');
  expect(dayIn('Europe/Amsterdam', late)).toBe('2026-12-25');
  const start = (zone: string, day: string) => startOfDay(zone, day).toISOString();
  expect(start('Europe/Amsterdam', '2026-12-25')).toBe('2026-12-24T23:00:00.000Z');
  expect(start('Europe/Amsterdam', '2026-07-01')).toBe('2026-06-30T22:00:00.000Z');
  // The clock goes forward at midnight there, so this day starts at one.
  expect(start('America/Santiago', '2026-09-06')).toBe('2026-09-06T04:00:00.000Z');
});
