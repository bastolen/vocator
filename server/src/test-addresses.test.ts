import { sql } from 'kysely';
import { afterAll, expect, test } from 'vitest';

import { isTestAddress, readTestAddress } from './test-addresses.ts';
import { isTestAddressIn } from './test-mode.ts';
import { createTestDatabase } from './testing.ts';

const { db, drop } = await createTestDatabase();
afterAll(drop);

test.each([
  [' Ada@Example.com ', 'ada@example.com'],
  ['Example.com', 'example.com'],
  ['*.example.com', '*.example.com'],
  ['ada+shop@example.com', 'ada+shop@example.com'],
  ['ada@bücher.example', 'ada@xn--bcher-kva.example'],
])('reads %s', (typed, read) => {
  expect(readTestAddress(typed)).toBe(read);
});

test.each(['ada', 'ada@', '@example.com', 'ada@*.example.com', 'a@b@example.com', '*', '10.0.0.1'])(
  'refuses %s',
  (typed) => {
    expect(readTestAddress(typed)).toBeUndefined();
  },
);

test.each([
  ['ada@example.com', ['ada@example.com'], true],
  ['ADA@Example.com', ['ada@example.com'], true],
  ['ben@example.com', ['ada@example.com'], false],
  ['ben@example.com', ['example.com'], true],
  ['ben@news.example.com', ['example.com'], false],
  ['ben@news.example.com', ['*.example.com'], true],
  ['ben@example.com', ['*.example.com'], false],
  ['ben@badexample.com', ['example.com', '*.example.com'], false],
  ['ben@example.com.test', ['example.com'], false],
  ['ben@example.com', [], false],
])('%s with the list %j: %s, also in the database', async (address, list, isAllowed) => {
  expect(isTestAddress(address, list)).toBe(isAllowed);
  const { rows } = await sql<{ is: boolean }>`
    select ${isTestAddressIn(sql`${address}::text`, list)} as is`.execute(db);
  expect(rows).toEqual([{ is: isAllowed }]);
});
