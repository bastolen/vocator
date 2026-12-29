import type { Kysely } from 'kysely';
import { afterAll, beforeEach, expect, test } from 'vitest';

import { oneUnsubscribeLine } from './migrations/0087-one-unsubscribe-line.ts';
import { createTestDatabase } from './testing.ts';
import { exampleLine, splitLine } from './unsubscribe-text.ts';

const { db, drop } = await createTestDatabase();
afterAll(drop);
beforeEach(() => db.deleteFrom('settings').where('name', '<>', 'addresses').execute());

const save = (name: string, value: Record<string, string>) =>
  db.insertInto('settings').values({ name, value }).execute();
const saved = async () => {
  await db
    .transaction()
    .execute((transaction) => oneUnsubscribeLine(transaction as unknown as Kysely<unknown>));
  const rows = await db
    .selectFrom('settings')
    .select(['name', 'value'])
    .where('name', 'like', 'unsubscribe-line%')
    .execute();
  return rows.map(({ name, value }) => [name, value]);
};

test('the line is the text before the link, its words and what is after it', () => {
  expect(splitLine(exampleLine)).toMatchObject({ words: 'Unsubscribe', after: '' });
  expect(splitLine('{{ email:unsubscribe_link | Stop | now }}.')).toEqual({
    ...{ before: '', words: 'Stop | now', after: '.' },
  });
  expect(splitLine('{{email:view_online_link|Stop}}')).toBeUndefined();
});

test('of two old lines, the one for the default country stays, with the link as a merge tag', async () => {
  const both = async () => {
    await save('unsubscribe-line-en', { text: 'Bye? [Stop].' });
    await save('unsubscribe-line-nl', { text: 'Dag {jij}? [Stop | nu]' });
  };
  await both();
  const english = 'Bye? {{email:unsubscribe_link|Stop}}.';
  expect(await saved()).toEqual([['unsubscribe-line', { text: english }]]);

  await db.deleteFrom('settings').where('name', '=', 'unsubscribe-line').execute();
  await save('default-country', { country: 'BE' });
  await both();
  const dutch = 'Dag jij? {{email:unsubscribe_link|Stop | nu}}';
  expect(await saved()).toEqual([['unsubscribe-line', { text: dutch }]]);
  expect(splitLine(dutch)).toMatchObject({ words: 'Stop | nu' });
});

test('the only old line stays, and an empty one does not', async () => {
  expect(await saved()).toEqual([]);
  await save('unsubscribe-line-en', { text: '' });
  await save('unsubscribe-line-nl', { text: 'Dag? [Stop]' });
  const text = 'Dag? {{email:unsubscribe_link|Stop}}';
  expect(await saved()).toEqual([['unsubscribe-line', { text }]]);
});
