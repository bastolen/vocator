import { afterAll, beforeEach, expect, test } from 'vitest';

import { toCondition, readSubjects } from './rule-query.ts';
import type { Part, Rule } from './rules.ts';
import { createTestDatabase } from './testing.ts';
import { tidyPage } from './visit-events.ts';

const { db, drop } = await createTestDatabase();
afterAll(drop);
beforeEach(async () => {
  await db.deleteFrom('contacts').execute();
});

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
interface Visit {
  website?: string;
  days?: number;
  pages?: string[];
  utm?: Record<string, string>;
  device?: 'computer' | 'phone' | 'tablet';
}
async function person(name: string, ...visits: Visit[]) {
  const { id: contactId } = await db
    .insertInto('contacts')
    .values({ email: `${name}@example.com` })
    .returning('id')
    .executeTakeFirstOrThrow();
  for (const { website = 'example.com', days = 0, pages = ['/'], utm = {}, device } of visits) {
    const at = daysAgo(days);
    const kept =
      device &&
      (await db
        .insertInto('contactDevices')
        .values({ contactId, kind: device, userAgent: '', languages: '' } as never)
        .returning('id')
        .executeTakeFirstOrThrow());
    const { id: visitId } = await db
      .insertInto('websiteVisits')
      .values({
        ...{ contactId, website, startedAt: at, lastViewAt: at, deviceId: kept?.id ?? null },
      } as never)
      .returning('id')
      .executeTakeFirstOrThrow();
    await db
      .insertInto('websiteVisitPages')
      .values(pages.map((address) => ({ visitId, address, title: '', at, utm })) as never)
      .execute();
  }
}

/** Who fits, for everyone at once and one by one, because those are two queries. */
async function find(rule: Rule) {
  const subjects = await readSubjects(db, new Map());
  const names = async (everyone: boolean) => {
    const rules = { match: 'all' as const, rules: [rule] };
    const condition = toCondition(rules, subjects, new Map(), 'UTC', new Date(), { everyone });
    const rows = await db
      .selectFrom('contacts')
      .select('email')
      .where(condition)
      .orderBy('email')
      .execute();
    return rows.map(({ email }) => email?.split('@')[0]);
  };
  const found = await names(true);
  expect(await names(false)).toEqual(found);
  return found;
}
const page = (is: Part['is'], value: string | string[], more: Partial<Rule> = {}): Rule => ({
  ...{ on: 'visit:page', is: 'at-least', value: 1, where: { page: { is, value } }, ...more },
});

test('finds who visited a page, on every website or on one', async () => {
  await person('anna', { pages: ['/pricing', '/pricing/teams'] });
  await person('ben', { website: 'shop.example.com', pages: ['/pricing', '/Caf%C3%A9'] });
  await person('cas', { pages: ['/'] });
  await person('dirk');
  expect(await find(page('any', ['/pricing']))).toEqual(['anna', 'ben']);
  expect(await find(page('any', ['https://www.example.com/Pricing/?ref=1#top']))).toEqual(['anna']);
  expect(await find(page('any', ['/']))).toEqual(['cas']);
  expect(await find(page('any', ['example.com/']))).toEqual(['cas']);
  expect(await find(page('starts', '/pricing/'))).toEqual(['anna']);
  expect(await find(page('starts', 'shop.example.com'))).toEqual(['ben']);
  // Only at the start of the address, and not somewhere in it.
  expect(await find(page('starts', '/teams'))).toEqual([]);
  expect(await find(page('contains', 'TEAMS'))).toEqual(['anna']);
  expect(await find(page('contains', '/café'))).toEqual(['ben']);
  // Signs that mean something in a search of PostgreSQL are only text here.
  expect(await find(page('contains', '%'))).toEqual(['ben']);
  expect(await find(page('contains', '_'))).toEqual([]);
});

test('counts every time, in a period', async () => {
  await person('anna', { pages: ['/a', '/b', '/a'] }, { days: 40, pages: ['/a'] });
  await person('ben', { days: 40, pages: ['/a'] });
  await person('cas');
  const times = (is: Rule['is'], value?: number, when?: Rule['when']) =>
    find(page('any', ['/a'], { is, value, when }));
  expect(await times('at-least', 3)).toEqual(['anna']);
  expect(await times('exactly', 2, { is: 'last', value: 30 })).toEqual(['anna']);
  expect(await times('at-most', 1)).toEqual(['ben', 'cas']);
  expect(await times('never', undefined, { is: 'last', value: 30 })).toEqual(['ben', 'cas']);
});

test('finds who came from a UTM value, once for each visit', async () => {
  const spring = { utm_source: 'Newsletter', utm_campaign: 'spring' };
  await person('anna', { utm: spring, pages: ['/a', '/b'] });
  await person('ben', { utm: { utm_source: 'newsletter' } }, { utm: { utm_campaign: 'spring' } });
  await person('cas', {});
  const came = (where?: Rule['where'], value = 1) =>
    find({ on: 'visit:utm', is: 'at-least', value, where });
  const source = { utm_source: { is: 'any' as const, value: ['newsletter'] } };
  expect(await came()).toEqual(['anna', 'ben']);
  expect(await came(source)).toEqual(['anna', 'ben']);
  // Both in one address.
  expect(await came({ ...source, utm_campaign: { is: 'starts', value: 'spr' } })).toEqual(['anna']);
  expect(await came(undefined, 2)).toEqual(['ben']);
});

test('finds people by device and by their last visit', async () => {
  await person('anna', { device: 'phone', days: 3 }, { device: 'computer', days: 20 });
  await person('ben', { device: 'computer', days: 20 });
  await person('cas');
  const device = (...value: string[]) =>
    find({
      ...{ on: 'visit:device', is: 'at-least', value: 1 },
      where: { device: { is: 'any', value } },
    });
  expect(await device('phone', 'tablet')).toEqual(['anna']);
  expect(await device('computer')).toEqual(['anna', 'ben']);
  expect(await find({ on: 'visit:last', is: 'last', value: 7 })).toEqual(['anna']);
  expect(await find({ on: 'visit:last', is: 'longer-ago', value: 7 })).toEqual(['ben']);
  expect(await find({ on: 'visit:last', is: 'empty' })).toEqual(['cas']);
});

test.each([
  ['https://www.example.com/a?b=1', 'example.com/a'],
  [' /a#b ', '/a'],
  ['/café au lait', '/caf%C3%A9%20au%20lait'],
  ['/caf%C3%A9', '/caf%C3%A9'],
])('reads the address %s as %s', (typed, expected) => {
  expect(tidyPage(typed)).toBe(expected);
});

test('finds who did something on a website', async () => {
  await person('anna', {});
  await person('ben', {});
  await person('cas');
  const add = async (name: string, ...all: object[]) => {
    const { id } = await db
      .selectFrom('websiteVisits')
      .innerJoin('contacts', 'contacts.id', 'contactId')
      .select('websiteVisits.id')
      .where('email', '=', `${name}@example.com`)
      .executeTakeFirstOrThrow();
    const rows = all.map((one) => ({ visitId: id, address: '/courses', ...one }));
    await db
      .insertInto('websiteVisitEvents')
      .values(rows as never)
      .execute();
  };
  await add(
    'anna',
    { kind: 'bottom' },
    { kind: 'download', name: 'example.com/files/Brochure.pdf' },
    { kind: 'event', name: 'Added to cart', details: { product: 'Mug' } },
  );
  await add(
    'ben',
    { kind: 'link', name: 'example.org/shop/' },
    { kind: 'search', name: 'blue mugs' },
    { kind: 'event', name: 'added to cart', details: { product: 'Plate' } },
  );
  const did = (on: string, where?: Rule['where'], more = {}) =>
    find({ on: `visit:${on}`, is: 'at-least', value: 1, ...(where && { where }), ...more });
  expect(await did('bottom', { page: { is: 'any', value: ['/courses'] } })).toEqual(['anna']);
  expect(await did('bottom', { page: { is: 'any', value: ['/'] } })).toEqual([]);
  expect(await did('download', { file: { is: 'contains', value: 'brochure' } })).toEqual(['anna']);
  const shop = { is: 'any' as const, value: ['https://www.example.org/shop?a=1'] };
  expect(await did('link', { to: shop })).toEqual(['ben']);
  expect(await did('search', { words: { is: 'contains', value: 'mugs' } })).toEqual(['ben']);
  const name = { is: 'any' as const, value: ['added to cart'] };
  expect(await did('event', { name })).toEqual(['anna', 'ben']);
  expect(await did('event', { name, value: { is: 'any', value: ['mug'] } })).toEqual(['anna']);
  expect(await did('event', { name }, { is: 'never', value: undefined })).toEqual(['cas']);
});
