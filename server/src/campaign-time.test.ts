import { expect, test } from 'vitest';

import type { WaitSettings, When } from './campaign-content.ts';
import { momentOf, nextAllowed } from './campaign-time.ts';

const timeZone = 'Europe/Amsterdam';
/** A Friday, at 16:30 in Amsterdam. */
const friday = new Date('2027-01-08T15:30:00Z');
const office = { days: [1, 2, 3, 4, 5], from: '09:00', to: '17:00' };

const at = (time: When | WaitSettings | undefined, from = friday, values: object = {}) =>
  momentOf(time, {
    ...{ from, timeZone },
    valueOf: (field) => values[field as keyof object],
  }).toISOString();

test('a step without a time happens right away', () => {
  expect(at(undefined)).toBe(friday.toISOString());
  expect(at({ type: 'now' })).toBe(friday.toISOString());
});

test('a period counts from the moment that someone comes at the step', () => {
  expect(at({ type: 'after', amount: 90, unit: 'minutes' })).toBe('2027-01-08T17:00:00.000Z');
  expect(at({ type: 'after', amount: 3, unit: 'days', time: '09:00' })).toBe(
    '2027-01-11T08:00:00.000Z',
  );
  // There is no February 31.
  const end = new Date('2027-01-31T12:00:00Z');
  expect(at({ for: 'period', amount: 1, unit: 'months' }, end)).toBe('2027-02-28T12:00:00.000Z');
});

test('a day later is the same time, also when the clock changes', () => {
  const before = new Date('2027-03-27T11:00:00Z');
  expect(at({ type: 'after', amount: 1, unit: 'days' }, before)).toBe('2027-03-28T10:00:00.000Z');
  expect(at({ type: 'after', amount: 24, unit: 'hours' }, before)).toBe('2027-03-28T11:00:00.000Z');
});

test('outside the days and hours, it waits for the next moment that fits', () => {
  expect(at({ type: 'now', only: office })).toBe(friday.toISOString());
  // An hour later it is too late, so it becomes Monday.
  expect(at({ type: 'after', amount: 1, unit: 'hours', only: office })).toBe(
    '2027-01-11T08:00:00.000Z',
  );
  const early = new Date('2027-01-08T05:00:00Z');
  expect(nextAllowed(early, office, timeZone).toISOString()).toBe('2027-01-08T08:00:00.000Z');
  // The same day of the next week.
  const only = { days: [5], from: '08:00', to: '09:00' };
  expect(nextAllowed(friday, only, timeZone).toISOString()).toBe('2027-01-15T07:00:00.000Z');
  // Without hours, it is the whole day.
  expect(nextAllowed(friday, { days: [6], from: '', to: '' }, timeZone).toISOString()).toBe(
    '2027-01-08T23:00:00.000Z',
  );
});

test('a date that has passed holds nobody', () => {
  expect(at({ for: 'date', date: '2027-02-01', time: '10:00' })).toBe('2027-02-01T09:00:00.000Z');
  expect(at({ for: 'date', date: '2027-01-01', time: '10:00' })).toBe(friday.toISOString());
});

test('it counts days before or after a date of the entry or the contact', () => {
  const before: WaitSettings = {
    ...{ for: 'field', field: 'entry:start' },
    ...{ days: 3, side: 'before', time: '09:00' },
  };
  expect(at(before, friday, { 'entry:start': '2027-01-20' })).toBe('2027-01-17T08:00:00.000Z');
  // With a time in it, it is the day in this time zone.
  expect(at(before, friday, { 'entry:start': '2027-01-19T23:30:00Z' })).toBe(
    '2027-01-17T08:00:00.000Z',
  );
  for (const value of [undefined, 'soon', '', 4]) {
    expect(at(before, friday, { 'entry:start': value })).toBe(friday.toISOString());
  }
});

test('a birthday is the first one that comes', () => {
  const birthday: WaitSettings = {
    ...{ for: 'field', field: 'contact:birthdate' },
    ...{ days: 0, side: 'before', time: '09:00', yearly: true },
  };
  const born = (day: string) => ({ 'contact:birthdate': day });
  expect(at(birthday, friday, born('1990-05-04'))).toBe('2027-05-04T07:00:00.000Z');
  // It was this morning.
  expect(at(birthday, friday, born('1990-01-08'))).toBe('2028-01-08T08:00:00.000Z');
  expect(at(birthday, friday, born('1992-02-29'))).toBe('2027-02-28T08:00:00.000Z');
  // A week before a birthday early in the year is in the year before.
  expect(at({ ...birthday, days: 7 }, new Date('2027-12-20T12:00:00Z'), born('1990-01-03'))).toBe(
    '2027-12-27T08:00:00.000Z',
  );
});
