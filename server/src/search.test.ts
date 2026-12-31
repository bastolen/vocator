import { sql } from 'kysely';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import type { Permissions, SearchGroup, User } from '@vocator/plugin-kit/server';

import { corePermissions, createAllow, createUser } from './permissions.ts';
import { coreGroups } from './search-groups.ts';
import { createSearch, describe, type FoundGroup } from './search.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;

beforeAll(async () => {
  vocator = await startVocator({ db, env: { DEFAULT_COUNTRY: 'NL' } });
  admin = await vocator.logInAsAdmin();
});
afterEach(() => vi.restoreAllMocks());
beforeEach(async () => {
  // Much faster than emptying the tables with everything that points to them.
  for (const table of [
    ...['contacts', 'segments', 'campaigns', 'emails', 'forms', 'pages', 'categories', 'scores'],
  ]) {
    await sql`delete from ${sql.table(table)}`.execute(db);
  }
});
afterAll(async () => {
  vocator.stop();
  await drop();
});

async function find(typed: string, send = admin): Promise<FoundGroup[]> {
  const response = await send('/auth/api/search', { json: { typed } });
  expect(response.status).toBe(200);
  return (await response.json()).groups;
}
/** The titles of what was found, by the group. */
const titles = async (typed: string, send?: Send) =>
  Object.fromEntries(
    (await find(typed, send)).map(({ id, results }) => [id, results.map(({ title }) => title)]),
  );
const add = async (send: Send, path: string, json: object): Promise<string> => {
  const response = await send(`/auth/api/${path}`, { json });
  expect(response.ok, path).toBe(true);
  return (await response.json()).id;
};
const addContact = (details: object) => add(admin, 'contacts', details);
const idOf = async (send: Send) => (await (await send('/auth/api/session')).json()).user.id;

const addCampaign = (name: string) =>
  db
    .insertInto('campaigns')
    .values({ name, revision: 'one', draft: JSON.stringify({ steps: [] }) as never })
    .execute();

/** One of everything, all with the same word in the name. */
async function addOneOfAll() {
  await addContact({ email: 'zebra@example.com', firstName: 'Zebra', lastName: 'Jones' });
  await add(admin, 'segments', { name: 'Zebra people', rules: { match: 'all', rules: [] } });
  await add(admin, 'categories', { name: 'Zebra category' });
  await add(admin, 'scores', { name: 'zebra', title: 'Zebra score' });
  await addCampaign('Zebra campaign');
  await db
    .insertInto('emails')
    .values({
      ...{ name: 'Zebra email', revision: 'one' },
      draft: JSON.stringify({
        subject: [{ type: 'text', text: 'Stripes for you' }],
        blocks: [],
      }) as never,
    })
    .execute();
  await db
    .insertInto('forms')
    .values({ name: 'Zebra form', revision: 'one', draft: JSON.stringify({}) as never })
    .execute();
  await db
    .insertInto('pages')
    .values({
      ...{ name: 'Zebra page', address: 'stripes', revision: 'one' },
      draft: JSON.stringify({}) as never,
    })
    .execute();
}

test('it finds everything with a name, and says where it is', async () => {
  await addOneOfAll();
  const found = await find('zebra');
  expect(found.map(({ id }) => id)).toEqual([
    ...['contacts', 'segments', 'campaigns', 'emails', 'forms', 'pages', 'categories', 'scores'],
  ]);
  for (const { id, results } of found) {
    expect(results, id).toHaveLength(1);
    expect(sure(results[0]).to).toMatch(new RegExp(`/${id}/[\\w-]{36}$`));
  }
  const details = Object.fromEntries(found.map(({ id, results }) => [id, results[0]]));
  expect(details.contacts?.detail).toBe('zebra@example.com');
  expect(details.campaigns).toMatchObject({ detail: 'Draft', details: { nl: 'Concept' } });
  expect(details.pages).toMatchObject({ detail: 'Draft, /stripes' });
  // By what is not the name.
  expect(await titles('stripes')).toEqual({ emails: ['Zebra email'], pages: ['Zebra page'] });
  const [email] = await find('stripes you');
  expect(email?.results[0]?.detail).toBe('Subject: Stripes for you');
});

test('what is in the bin is not found', async () => {
  await addOneOfAll();
  const { id } = await db.selectFrom('emails').select('id').executeTakeFirstOrThrow();
  expect((await admin(`/auth/api/emails/${id}`, { method: 'DELETE' })).status).toBe(200);
  expect(Object.keys(await titles('zebra'))).not.toContain('emails');
  expect(await titles('stripes')).toEqual({ pages: ['Zebra page'] });
});

test('nobody gets what their role does not allow, or a hint that there is more', async () => {
  await addOneOfAll();
  await db.insertInto('roles').values({ name: 'Zebra role', permissions: {} }).execute();
  await db.insertInto('contactImports').values({ name: 'zebra.csv', userName: 'Ada' }).execute();
  const kinds: Record<string, string[]> = {
    'contacts.view': ['contacts'],
    'contacts.edit': ['imports'],
    'segments.view': ['segments'],
    'categories.view': ['categories'],
    'scores.view': ['scores'],
    'campaigns.view': ['campaigns'],
    'emails.view': ['emails'],
    'forms.view': ['forms'],
    'pages.view': ['pages'],
  };
  const everything = Object.keys(await titles('zebra')).toSorted();
  expect(everything).toEqual([...Object.values(kinds).flat(), 'roles'].toSorted());
  // Each permission that there is, on its own.
  const search = createSearch({ db, allow: createAllow(corePermissions), groups: core });
  for (const { key } of corePermissions.flatMap(({ permissions }) => permissions)) {
    const user = someone({ [key]: 'all' });
    const found = await ask(search, user, 'zebra');
    expect(found.map(({ id }) => id).toSorted(), key).toEqual(kinds[key] ?? []);
  }
  const nobody = await vocator.logInWithRole({});
  expect(await find('zebra', nobody)).toEqual([]);
  expect((await vocator.browser()('/auth/api/search', { json: { typed: 'zebra' } })).status).toBe(
    401,
  );
});

const core = coreGroups([], async () => 'NL');
const someone = (permissions: Permissions, more: Partial<User> = {}) =>
  createUser({
    ...{ id: crypto.randomUUID(), name: 'Ada', email: 'ada@example.com', role: 'Test' },
    ...{ roleId: crypto.randomUUID(), admin: false, permissions },
    ...more,
  });

/** Asks the route itself, for a user that does not have to sign in. */
async function ask({ router }: ReturnType<typeof createSearch>, user: User, typed: string) {
  const { promise, resolve, reject } = Promise.withResolvers<{ groups: FoundGroup[] }>();
  const request = { method: 'POST', url: '/', user, body: { typed } };
  const response = { closed: false, json: resolve };
  router(request as never, response as never, reject);
  return (await promise).groups;
}

test('a limited role only finds its own contacts', async () => {
  const own = await vocator.logInWithRole({ 'contacts.view': 'own' });
  const all = await vocator.logInWithRole({ 'contacts.view': 'all' });
  await addContact({ email: 'one@example.com', firstName: 'Ada', ownerId: await idOf(own) });
  const other = await addContact({ email: 'two@example.com', firstName: 'Ada', lastName: 'Two' });
  expect(await titles('ada', own)).toEqual({ contacts: ['Ada'] });
  expect(await titles('two@example.com', own)).toEqual({});
  expect(await titles(other, own)).toEqual({});
  expect(await titles('ada', all)).toEqual({ contacts: ['Ada', 'Ada Two'] });
});

test('contacts are found by every word, in any order, and by what is exactly theirs', async () => {
  const id = await addContact({
    ...{ email: 'sanne@example.com', firstName: 'Sanne', lastName: 'Bakker' },
    ...{ externalId: 'K-1042', phone: '+31 6 12 34 56 78' },
  });
  await addContact({ email: 'jose@example.com', firstName: 'José', phone: '06 98 76 54 32' });
  const sanne = { contacts: ['Sanne Bakker'] };
  for (const typed of [
    ...['sanne bakker', 'bakker sanne', 'BAKK', 'sa ba', 'sanne@example.com', 'k-1042', id],
    ...['06 12 34 56 78', '0612345678', '+31612', '0031 6 12 34', '12 34 56'],
  ]) {
    expect(await titles(typed), typed).toEqual(sanne);
  }
  for (const typed of ['jose', 'JOSÉ', '+31 6 98', '06 98']) {
    expect(await titles(typed), typed).toEqual({ contacts: ['José'] });
  }
  // Two letters have to be the start of a word.
  expect(await titles('ak')).toEqual({});
  expect(await titles('nobody here')).toEqual({});
  expect(await titles('s')).toEqual({});
  const [phone] = await find('06 12 34');
  expect(phone?.results[0]?.detail).toBe('+31 6 12 34 56 78');
  // The list of contacts finds the same people.
  const list = await admin('/auth/api/contacts/search', { json: { query: '06 12 34' } });
  expect((await list.json()).total).toBe(1);
});

test('custom fields count when they are searchable, and sensitive ones never', async () => {
  const field = { type: 'text', required: false };
  for (const [name, sensitive] of Object.entries({ hobby: false, illness: true })) {
    const searchable = !sensitive;
    const groups = await (await admin('/auth/api/contact-fields')).json();
    const json = {
      ...field,
      name,
      title: name,
      sensitive,
      searchable,
      groupId: groups.groups[0].id,
    };
    expect((await admin('/auth/api/contact-fields', { json })).status, name).toBeLessThan(300);
  }
  const fields = { hobby: 'Pottery', illness: 'Measles' };
  await addContact({ email: 'ada@example.com', firstName: 'Ada', fields });
  const [found] = await find('potte');
  expect(found?.results[0]).toMatchObject({ title: 'Ada', detail: 'hobby: Pottery' });
  expect(await titles('measles')).toEqual({});
  expect(await titles('hobby')).toEqual({ fields: ['hobby'] });
});

test('it shows the best five, and then the way to the whole list', async () => {
  for (const name of ['Bejan', 'Piet Jansen', 'Jan 1', 'Jan 2', 'Jan 3', 'Jan 4']) {
    await addCampaign(name);
  }
  await addContact({ email: 'jan@example.com', firstName: 'Zoë' });
  const found = await find('jan');
  expect(found.map(({ id }) => id)).toEqual(['campaigns', 'contacts']);
  expect(found[0]?.results.map(({ title }) => title)).toEqual([
    ...['Jan 1', 'Jan 2', 'Jan 3', 'Jan 4', 'Piet Jansen'],
  ]);
  expect(found[0]?.list).toMatchObject({ to: '/campaigns#search={typed}' });
  expect(found[1]).not.toHaveProperty('list');
  // An exact email address puts its group first.
  expect((await find('jan@example.com'))[0]?.id).toBe('contacts');
});

test('signs in what someone types are only signs', async () => {
  await addCampaign('100% (a+b) c_d');
  for (const typed of ['100%', '(a+b)', 'c_', 'a+', '1']) {
    expect(await titles(typed), typed).toEqual(
      typed === '1' ? {} : { campaigns: ['100% (a+b) c_d'] },
    );
  }
  expect(await titles('100_')).toEqual({});
  expect(await titles("' or 1=1 --")).toEqual({});
  expect((await admin('/auth/api/search', { json: { typed: 'a'.repeat(201) } })).status).toBe(400);
});

const group = (find: SearchGroup['find'], more = {}) => ({
  ...{ id: 'webshop:orders', title: 'Orders', icon: 'money' as const, find },
  ...more,
});
const searchIn = (...groups: ReturnType<typeof group>[]) =>
  createSearch({ db, allow: createAllow(corePermissions), groups, wait: 200 });

test('a group that is slow or broken is named, and the others are still there', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const works = group(async () => [{ title: 'Order secretword', to: '/orders/1' }], { id: 'good' });
  const search = searchIn(
    works,
    group(() => new Promise(() => {}), { id: 'slow' }),
    group(({ db }) => sql`select pg_sleep(5)`.execute(db).then(() => []), { id: 'asleep' }),
    group(({ typed }) => Promise.reject(new Error(`No ${typed}`)), { id: 'broken' }),
    group(({ db, typed }) => sql`select ${typed}::int`.execute(db).then(() => []), { id: 'cast' }),
    group(async () => [{ title: 'Away', to: 'https://example.com' }], { id: 'elsewhere' }),
    group(
      async ({ db }) => {
        await sql`delete from contacts`.execute(db);
        return [];
      },
      { id: 'writes' },
    ),
  );
  const started = Date.now();
  const found = await ask(search, someone({}), 'SecretWord');
  expect(Date.now() - started).toBeLessThan(1500);
  expect(found.map(({ id, failed }) => [id, failed ?? false])).toEqual([
    ['good', false],
    ...['slow', 'asleep', 'broken', 'cast', 'elsewhere', 'writes'].map((id) => [id, true]),
  ]);
  // What someone searched for is never in the log.
  const said = log.mock.calls.flat().map(String).join('\n');
  expect(log).toHaveBeenCalledTimes(6);
  expect(said).not.toMatch(/secretword/i);
  expect(said).toContain('Could not search in slow. Error: It took longer than 0.2 seconds.');
  expect(describe(new Error('No table'), 'jan')).toContain('No table');
});

test('the log and the activity have nothing of what someone searched for', async () => {
  const kinds = ['log', 'info', 'warn', 'error'] as const;
  const spies = kinds.map((kind) => vi.spyOn(console, kind).mockImplementation(() => {}));
  await find('verysecretname');
  expect(spies.flatMap((spy) => spy.mock.calls)).toEqual([]);
  const { rows } = await sql<{ found: number }>`
    select count(*)::int as found from activity where activity::text ilike '%verysecretname%'`.execute(
    db,
  );
  expect(rows[0]?.found).toBe(0);
});

test('a group with a permission that can be limited has to use reach', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const results = [{ title: 'Order 1', to: '/orders/1' }];
  const forgot = group(async () => results, { permission: 'contacts.view' });
  const used = group(
    async ({ db, reach }) => {
      await db
        .selectFrom('contacts')
        .select('id')
        .where(reach('contacts.view', 'ownerId'))
        .execute();
      return results;
    },
    { permission: 'contacts.view' },
  );
  const limited = someone({ 'contacts.view': 'own' });
  expect((await ask(searchIn(forgot), limited, 'order'))[0]).toMatchObject({ failed: true });
  expect(log.mock.calls.flat().join()).toContain("reach('contacts.view', …)");
  expect((await ask(searchIn(used), limited, 'order'))[0]?.results).toEqual(results);
  const everyone = someone({ 'contacts.view': 'all' });
  expect((await ask(searchIn(forgot), everyone, 'order'))[0]?.results).toEqual(results);
  expect(await ask(searchIn(forgot), someone({}), 'order')).toEqual([]);
});

test('themes, users, roles, apps and what was deleted', async () => {
  const name = 'Quiet garden';
  const { id } = await db
    .insertInto('themes')
    .values({ name, theme: JSON.stringify({}), css: '', file: Buffer.from('') } as never)
    .returning('id')
    .executeTakeFirstOrThrow();
  expect((await titles(name)).themes).toContain(name);
  await db
    .updateTable('themes')
    .set({ deletedAt: new Date() } as never)
    .where('id', '=', id)
    .execute();
  expect((await titles(name)).themes ?? []).not.toContain(name);
  await db
    .updateTable('themes')
    .set({ deletedAt: null } as never)
    .where('id', '=', id)
    .execute();

  expect((await find('admin@example.com'))[0]).toMatchObject({
    ...{ id: 'users', rank: 0, results: [{ title: 'Admin', detail: 'admin@example.com' }] },
  });
  expect((await titles('administrator')).roles).toHaveLength(1);
  await db.insertInto('apps').values({ name: 'Till', permissions: {}, makerName: 'Ada' }).execute();
  expect(await titles('till')).toEqual({ apps: ['Till'] });
});
