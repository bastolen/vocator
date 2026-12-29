import { sql } from 'kysely';
import { afterAll, expect, test } from 'vitest';

import { connect, migrate } from './database.ts';
import { migrations } from './migrations/index.ts';
import { createTestDatabase } from './testing.ts';

const { db, url, drop } = await createTestDatabase();
afterAll(drop);

/** A database as it was when there was one service and one sender, with these settings. */
async function upgrade(settings: Record<string, object>) {
  const name = `${new URL(url).pathname.slice(1)}_old`;
  await sql`create database ${sql.id(name)}`.execute(db);
  const address = new URL(url);
  address.pathname = name;
  const old = connect(address.href);
  try {
    const before = Object.entries(migrations).filter(([name]) => name < '0058');
    await migrate(old, 'migrations', Object.fromEntries(before));
    for (const [key, value] of Object.entries(settings)) {
      await sql`insert into settings (name, value) values (${key}, ${JSON.stringify(value)}::jsonb)`.execute(
        old,
      );
    }
    await migrate(old, 'migrations', migrations);
    return {
      services: await old.selectFrom('mailServices').select(['id', 'kind']).orderBy('id').execute(),
      senders: await old.selectFrom('mailSenders').select(['name', 'address', 'service']).execute(),
      settings: (await old.selectFrom('settings').select('name').orderBy('name').execute())
        .map(({ name }) => name)
        .filter((name) => name.startsWith('mail.')),
    };
  } finally {
    await old.destroy();
    await sql`drop database ${sql.id(name)}`.execute(db);
  }
}

test('what was set up before becomes the first services and the first sender', async () => {
  const after = await upgrade({
    'mail.smtp': { url: 'x' },
    'mail.plugin.pigeon': { loft: 'roof' },
    'mail.pace': { perSecond: '10' },
    'mail.service': { id: 'plugin.pigeon' },
    'mail.sender': { from: '"Noord, \\"A\\"" <v@example.com>' },
  });
  expect(after).toEqual({
    services: [
      { id: 'plugin.pigeon', kind: 'plugin.pigeon' },
      { id: 'smtp', kind: 'smtp' },
    ],
    senders: [{ name: 'Noord, "A"', address: 'v@example.com', service: 'plugin.pigeon' }],
    settings: ['mail.pace', 'mail.plugin.pigeon', 'mail.smtp'],
  });
});

test('without a choice it was SMTP, and an address can go without a name', async () => {
  const after = await upgrade({
    'mail.smtp': { url: 'x' },
    'mail.sender': { from: 'v@example.com' },
  });
  expect(after.senders).toEqual([{ name: '', address: 'v@example.com', service: 'smtp' }]);
  expect((await upgrade({})).services).toEqual([]);
});
