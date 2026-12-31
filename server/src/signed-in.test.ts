import { createHmac } from 'node:crypto';

import { afterAll, beforeEach, expect, onTestFinished, test } from 'vitest';

import { createTestDatabase, startVocator } from './testing.ts';

const { db, drop } = await createTestDatabase();
afterAll(drop);

const key = 'k'.repeat(40);
const address = '/auth/api/tracking';
const agent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/143.0.0.0';
const newCode = () => crypto.randomUUID().replaceAll('-', '');

beforeEach(async () => {
  await db.deleteFrom('contacts').execute();
  await db.deleteFrom('contactFields').execute();
  await db.deleteFrom('settings').where('name', 'like', 'tracking.%').execute();
  await db.deleteFrom('activity').execute();
});

const start = async (env = {}) => {
  const vocator = await startVocator({
    db,
    env: { TRACKING: 'on', TRACKING_WEBSITES: 'example.com', ...env },
  });
  onTestFinished(vocator.stop);
  const tell = (message: object) =>
    fetch(`${vocator.publicUrl}/vo.js`, {
      method: 'POST',
      body: JSON.stringify(message),
      headers: { 'User-Agent': agent, Origin: 'https://example.com' },
    });
  const view = (visitor: string, path = '/') =>
    tell({ type: 'view', address: path, title: '', visitor, agreed: true });
  const identify = (visitor: string, who: object, { by = key, agreed = true } = {}) => {
    const person = JSON.stringify(who);
    const signature = createHmac('sha256', by).update(person).digest('hex');
    return tell({ type: 'identify', visitor, person, signature, agreed });
  };
  return { ...vocator, tell, view, identify };
};
const add = async (values: { email?: string; externalId?: string; fields?: string }) =>
  (
    await db
      .insertInto('contacts')
      .values({ fields: '{}', ...values })
      .returning('id')
      .executeTakeFirstOrThrow()
  ).id;
const ownerOf = async () =>
  (await db.selectFrom('websiteBrowsers').select('contactId').execute()).map(
    ({ contactId }) => contactId,
  );

test('gives the earlier visits of a browser to the customer who signs in', async () => {
  const { view, identify } = await start({ TRACKING_KEY: key });
  const visitor = newCode();
  await view(visitor);
  const eva = await add({ email: 'eva@example.com' });
  const answer = await identify(visitor, { email: 'Eva@example.com' });
  expect(await answer.json()).toEqual({ found: true });
  expect(await ownerOf()).toEqual([eva]);
  const events = await db
    .selectFrom('contactEvents')
    .select(['kind', 'details'])
    .where('contactId', '=', eva)
    .where('kind', '=', 'visitor.recognized')
    .execute();
  expect(events).toMatchObject([{ details: { website: 'example.com', signedIn: true } }]);
  const { activeAt } = await db
    .selectFrom('contacts')
    .select('activeAt')
    .where('id', '=', eva)
    .executeTakeFirstOrThrow();
  expect(activeAt).not.toBeNull();
});

test('looks at the ID, the external ID, a unique field and then the email address', async () => {
  const { logInAsAdmin, identify } = await start({ TRACKING_KEY: key });
  const admin = await logInAsAdmin();
  const json = { name: 'customer', title: 'Customer', type: 'text', isUnique: true };
  expect((await admin('/auth/api/contact-fields', { json })).status).toBeLessThan(300);
  const ids = [
    await add({ email: 'a@example.com' }),
    await add({ externalId: '10442' }),
    await add({ email: 'c@example.com', fields: JSON.stringify({ customer: 'C7' }) }),
    await add({ email: 'd@example.com' }),
  ];
  const all = {
    ...{ id: ids[0], externalId: '10442', fields: { customer: 'C7' }, email: 'd@example.com' },
  };
  const { id: _id, ...withoutId } = all;
  const { externalId: _externalId, ...withoutExternalId } = withoutId;
  const { fields: _fields, ...onlyEmail } = withoutExternalId;
  for (const [place, who] of [all, withoutId, withoutExternalId, onlyEmail].entries()) {
    await db.deleteFrom('websiteBrowsers').execute();
    await identify(newCode(), who);
    expect((await ownerOf()).map((id) => ids.indexOf(id))).toEqual([place]);
  }
});

test('accepts the ID of an anonymous contact, but only as an ID', async () => {
  const { view, identify } = await start({ TRACKING_KEY: key });
  const anonymous = await add({});
  const visitor = newCode();
  await view(visitor);
  expect(await (await identify(visitor, { id: anonymous })).json()).toEqual({ found: true });
  expect(await ownerOf()).toEqual([anonymous]);
  expect(await db.selectFrom('contacts').select('id').execute()).toEqual([{ id: anonymous }]);
});

test('refuses a wrong signature, and tells nothing about who is there', async () => {
  const { tell, identify } = await start({ TRACKING_KEY: key });
  await add({ email: 'eva@example.com' });
  expect((await identify(newCode(), { email: 'eva@example.com' }, { by: 'x' })).status).toBe(403);
  const person = JSON.stringify({ email: 'eva@example.com' });
  for (const signature of ['', 'eva', 'é'.repeat(64)]) {
    const answer = await tell({ type: 'identify', visitor: newCode(), person, signature });
    expect(answer.status).toBe(403);
  }
  expect(await ownerOf()).toEqual([]);
});

test('adds no contact, and does not guess between two', async () => {
  const { identify } = await start({ TRACKING_KEY: key });
  expect(await (await identify(newCode(), { email: 'new@example.com' })).json()).toEqual({
    found: false,
  });
  await add({ email: 'us@example.com', externalId: '1' });
  await add({ email: 'us@example.com', externalId: '2' });
  await identify(newCode(), { email: 'us@example.com' });
  expect(await ownerOf()).toEqual([]);
  expect(await db.selectFrom('contacts').select('id').execute()).toHaveLength(2);
});

test('does not follow someone who did not agree, or who withdrew', async () => {
  const { tell, view, identify } = await start({ TRACKING_KEY: key });
  await add({ email: 'eva@example.com' });
  await identify(newCode(), { email: 'eva@example.com' }, { agreed: false });
  expect(await ownerOf()).toEqual([]);
  const visitor = newCode();
  await view(visitor);
  await tell({ type: 'withdraw', visitor });
  const before = await ownerOf();
  await identify(visitor, { email: 'eva@example.com' });
  expect(await ownerOf()).toEqual(before);
});

test('an administrator makes the key, sees it once and can delete it', async () => {
  const { logInAsAdmin, identify } = await start();
  const admin = await logInAsAdmin();
  const eva = await add({ email: 'eva@example.com' });
  expect((await identify(newCode(), { email: 'eva@example.com' })).status).toBe(403);
  expect((await (await admin(address)).json()).key).toEqual({ isThere: false, inEnv: false });
  const { key: made } = await (await admin(`${address}/key`, { method: 'POST' })).json();
  const read = await (await admin(address)).text();
  expect(JSON.parse(read).key).toEqual({ isThere: true, inEnv: false });
  expect(read).not.toContain(made);
  const saved = await db
    .selectFrom('settings')
    .select('value')
    .where('name', '=', 'tracking.key')
    .executeTakeFirstOrThrow();
  expect(JSON.stringify(saved)).not.toContain(made);
  await identify(newCode(), { email: 'eva@example.com' }, { by: made });
  expect(await ownerOf()).toEqual([eva]);
  expect((await admin(`${address}/key`, { method: 'DELETE' })).status).toBe(200);
  expect((await identify(newCode(), { email: 'eva@example.com' }, { by: made })).status).toBe(403);
  const kinds = await db.selectFrom('activity').select('kind').orderBy('at').execute();
  expect(kinds.map(({ kind }) => kind).filter((kind) => kind.startsWith('tracking.'))).toEqual([
    'tracking.key',
    'tracking.key-deleted',
  ]);
});

test('a key in .env stays there', async () => {
  const { logInAsAdmin } = await start({ TRACKING_KEY: key });
  const admin = await logInAsAdmin();
  const data = await (await admin(address)).text();
  expect(JSON.parse(data).key).toEqual({ isThere: true, inEnv: true });
  expect(data).not.toContain(key);
  expect((await admin(`${address}/key`, { method: 'POST' })).status).toBe(409);
});
