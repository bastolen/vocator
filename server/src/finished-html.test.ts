import { sql } from 'kysely';
import { afterAll, expect, test } from 'vitest';

import { connect, migrate } from './database.ts';
import { newContent } from './email-content.ts';
import { dropHtml, findHtml, keepHtml, listHtml, type Finished } from './finished-html.ts';
import { migrations } from './migrations/index.ts';
import { sure } from './sure.ts';
import { createTestDatabase } from './testing.ts';

const { db, url, drop } = await createTestDatabase();
afterAll(drop);

const finished = (words: string): Finished => ({
  html: [`<p>${words}</p>`, { field: 'contact:first_name', fallback: 'you' }],
  plain: [words],
});

/** An email with some versions, by their ids. */
async function makeEmail(versions = 1, on = db) {
  const draft = newContent();
  const { id } = await on
    .insertInto('emails')
    .values({ name: 'Newsletter', draft, revision: 'x' })
    .returning('id')
    .executeTakeFirstOrThrow();
  const made = Array.from({ length: versions }, (_, index) => ({
    ...{ emailId: id, number: index + 1, content: draft },
    ...{ note: '', makerId: null, makerName: 'Ada', theme: null },
  }));
  const rows = await on.insertInto('emailVersions').values(made).returning('id').execute();
  return { id, versions: rows.map(({ id }) => id) };
}

const maker = { publicUrl: 'https://vocator.example.com' };

const counted = async () => {
  const count = async (table: 'emailHtml' | 'emailVersionHtml') =>
    (await db.selectFrom(table).select('id').execute()).length;
  return [await count('emailHtml'), await count('emailVersionHtml')];
};

test('the same HTML is stored once, and earlier HTML stays', async () => {
  const one = await makeEmail();
  const other = await makeEmail();
  const [version] = one.versions;
  expect(await keepHtml(db, sure(version), finished('Old'), maker)).toBe(true);
  expect(await keepHtml(db, sure(version), finished('Old'), maker)).toBe(false);
  expect(await keepHtml(db, sure(other.versions[0]), finished('Old'), maker)).toBe(true);
  expect(await counted()).toEqual([1, 2]);

  await keepHtml(db, sure(version), finished('New'), maker);
  expect(await findHtml(db, sure(version))).toEqual(finished('New'));
  expect(await findHtml(db, sure(other.versions[0]))).toEqual(finished('Old'));
  // The other words with the same plain text are another email.
  await keepHtml(db, sure(version), { ...finished('New'), html: ['<b>New</b>'] }, maker);
  // Back to how it was before does not store it again.
  await keepHtml(db, sure(version), finished('Old'), maker);
  expect(await findHtml(db, sure(version))).toEqual(finished('Old'));
  expect(await counted()).toEqual([3, 5]);

  for (const table of ['email_html', 'email_version_html']) {
    const change = sql`update ${sql.id(table)} set created_at = now()`;
    await expect(change.execute(db)).rejects.toThrow('never changes');
  }

  // Deleting an email takes its HTML with it, but not what another email has too.
  const ids = await listHtml(db, one.id);
  await db.deleteFrom('emails').where('id', '=', one.id).execute();
  await dropHtml(db, ids);
  expect(await counted()).toEqual([1, 1]);
  expect(await findHtml(db, sure(other.versions[0]))).toEqual(finished('Old'));
});

test('versions from before keep their HTML when the tables come', async () => {
  const name = `${new URL(url).pathname.slice(1)}_old`;
  await sql`create database ${sql.id(name)}`.execute(db);
  const address = new URL(url);
  address.pathname = name;
  const old = connect(address.href);
  try {
    const before = Object.entries(migrations).filter(([name]) => name < '0012');
    await migrate(old, 'migrations', Object.fromEntries(before));
    const { id } = await old
      .insertInto('emails')
      .values({ name: 'Newsletter', draft: newContent(), revision: 'x' })
      .returning('id')
      .executeTakeFirstOrThrow();
    const all = ['One', 'Two', 'One'].map(finished);
    const ids: string[] = [];
    for (const [index, { html, plain }] of all.entries()) {
      const { rows } = await sql<{ id: string }>`
        insert into email_versions (email_id, number, content, html, plain, maker_name)
        values (${id}, ${index + 1}, '{}', ${JSON.stringify(html)}, ${JSON.stringify(plain)}, 'Ada')
        returning id`.execute(old);
      ids.push(sure(rows[0]).id);
    }
    await migrate(old, 'migrations', migrations);
    for (const [index, id] of ids.entries()) {
      expect(await findHtml(old, id)).toEqual(all[index]);
    }
    expect(await old.selectFrom('emailHtml').select('id').execute()).toHaveLength(2);
    // The hash is the same as that of new HTML.
    expect(await keepHtml(old, sure(ids[0]), sure(all[0]), maker)).toBe(false);
  } finally {
    await old.destroy();
    await sql`drop database ${sql.id(name)}`.execute(db);
  }
});
