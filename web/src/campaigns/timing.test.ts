import { expect, test } from 'vitest';

import type { WaitSettings, When } from '../../../server/src/campaign-content.ts';
import { sayWait, sayWhen } from './timing.ts';

const en = { language: 'en', locale: 'en-GB' };
const nl = { language: 'nl', locale: 'nl-NL' };
const work = { days: [1, 2, 3, 4, 5], from: '09:00', to: '17:00' };
const next = new Date().getFullYear() + 1;

test.each<[When | undefined, string | undefined, string | undefined]>([
  [undefined, undefined, undefined],
  [{ type: 'now' }, undefined, undefined],
  [{ type: 'now', only: work }, 'Mon to Fri, 09:00 to 17:00', 'ma tot vr, 09:00 tot 17:00'],
  [{ type: 'after', amount: 1, unit: 'days' }, 'After 1 day', 'Na 1 dag'],
  [
    {
      type: 'after',
      amount: 2,
      unit: 'weeks',
      time: '09:00',
      only: { days: [1, 3], from: '', to: '' },
    },
    'After 2 weeks, 09:00, Mon, Wed',
    'Na 2 weken, 09:00, ma, wo',
  ],
  [
    { type: 'at', date: `${next}-01-14`, time: '10:00' },
    `14 January ${next}, 10:00`,
    `14 januari ${next}, 10:00`,
  ],
  [{ type: 'at', date: '', time: '' }, undefined, undefined],
])('the time of a step reads as a sentence', (when, english, dutch) => {
  expect(sayWhen(en, when)).toBe(english);
  expect(sayWhen(nl, when)).toBe(dutch);
});

const fields = [{ id: 'entry:start', title: 'First lesson' }];
const field = { for: 'field', field: 'entry:start', time: '09:00' } as const;
test.each<[WaitSettings, string | undefined]>([
  [{ for: 'period', amount: 3, unit: 'hours' }, '3 hours'],
  [{ for: 'date', date: '', time: '' }, undefined],
  [{ ...field, days: 3, side: 'before' }, '3 days before First lesson, 09:00'],
  [{ ...field, days: 0, side: 'after', yearly: true }, 'On First lesson, every year, 09:00'],
  [
    { ...field, field: 'entry:x', days: 1, side: 'after' },
    '1 day after a date that is gone, 09:00',
  ],
  [{ ...field, field: '', days: 1, side: 'after' }, undefined],
])('a wait says what it waits for', (wait, english) => {
  expect(sayWait(en, wait, fields)).toBe(english);
});
