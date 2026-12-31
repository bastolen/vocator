import { afterAll, beforeAll, expect, test } from 'vitest';

import type { Json } from './testing-json.ts';
import {
  createTestDatabase,
  makeTestApp,
  startVocator,
  type Send,
  type TestApp,
} from './testing.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
let app: TestApp;
let old: TestApp;
const kinds = ['campaigns', 'segments', 'emails', 'forms', 'pages'];
const views = kinds.map((kind) => `${kind}.view`);

beforeAll(async () => {
  vocator = await startVocator({ db });
  admin = await vocator.logInAsAdmin();
  const at = { db, publicUrl: vocator.publicUrl };
  const all = ['view', 'edit', 'delete'].map((what) => `categories.${what}`);
  app = await makeTestApp(at, 'Website', [...all, ...views]);
  old = await makeTestApp(at, 'From before', views);
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

async function ok(sent: ReturnType<TestApp>) {
  const { status, json } = await sent;
  expect(status, JSON.stringify(json)).toBeLessThan(300);
  return json;
}
const refusal = async (sent: ReturnType<TestApp>) => {
  const { status, json } = await sent;
  return [status, json?.code];
};
const made = async (path: string, json: object) =>
  (await (await admin(`/auth/api/${path}`, { json })).json()).id as string;

test('an app makes, changes and deletes a category', async () => {
  const category = await ok(app('POST', '/categories', { name: 'Autumn' }));
  expect(category).toMatchObject({ name: 'Autumn', description: '' });
  expect(await refusal(app('POST', '/categories', { name: 'AUTUMN' }))).toEqual([
    ...[409, 'category-name-taken'],
  ]);
  const path = `/categories/${category.id}`;
  expect(await ok(app('PATCH', path, { description: 'Leaves' }))).toMatchObject({
    ...{ name: 'Autumn', description: 'Leaves' },
  });
  expect((await ok(app('GET', '/categories'))).data).toHaveLength(1);
  await ok(app('DELETE', path));
  expect(await refusal(app('GET', path))).toEqual([404, 'no-category']);
  const entry = await db
    .selectFrom('activity')
    .selectAll()
    .where('kind', '=', 'category.deleted')
    .executeTakeFirstOrThrow();
  expect(JSON.stringify(entry)).toContain('Website');
});

test('every kind says its categories, and its list can be filtered', async () => {
  const { id } = await ok(app('POST', '/categories', { name: 'Open day' }));
  const form = await made('forms', { name: 'Sign up' });
  const { revision } = await (await admin(`/auth/api/forms/${form}`)).json();
  const published = await admin(`/auth/api/forms/${form}/publish`, { json: { revision } });
  expect(published.status).toBeLessThan(300);
  const items: Record<string, string> = {
    campaigns: await made('campaigns', { name: 'Welcome', start: { type: 'form' } }),
    segments: await made('segments', { name: 'Visitors' }),
    emails: await made('emails', { name: 'Invitation' }),
    forms: form,
    pages: await made('pages', { name: 'Day', language: 'en' }),
  };
  await made('emails', { name: 'Another' });
  const all = Object.entries(items).map(([kind, id]) => ({ kind, id }));
  expect(await ok(app('POST', `/categories/${id}/items`, { items: all }))).toEqual({ added: 5 });
  expect((await ok(app('GET', `/categories/${id}`))).items).toHaveLength(5);

  const categories = [{ id, name: 'Open day' }];
  for (const { kind, id: item } of all) {
    expect(await ok(app('GET', `/${kind}/${item}`)), kind).toMatchObject({ categories });
    const { data } = await ok(app('GET', `/${kind}?category=${id}`));
    expect(data, kind).toMatchObject([{ id: item, categories }]);
    const without: Json[] = (await ok(app('GET', `/${kind}?category=none`))).data;
    expect(without.map(({ id }) => id)).not.toContain(item);
    // An app from before sees no categories, and cannot filter by them.
    expect(await ok(old('GET', `/${kind}/${item}`)), kind).toMatchObject({ categories: null });
    expect(await refusal(old('GET', `/${kind}?category=${id}`))).toEqual([403, 'not-allowed']);
  }
  expect((await ok(app('GET', '/emails?category=none'))).data).toMatchObject([
    { name: 'Another', categories: [] },
  ]);

  await ok(app('DELETE', `/categories/${id}/items/emails/${items.emails}`));
  expect(await ok(app('GET', `/emails/${items.emails}`))).toMatchObject({ categories: [] });
});

test('an app needs its own permissions, and to see the kind of item', async () => {
  const { id } = await ok(app('POST', '/categories', { name: 'Winter' }));
  const segment = await made('segments', { name: 'Skaters' });
  const items = [{ kind: 'segments', id: segment }];
  expect(await refusal(old('GET', '/categories'))).toEqual([403, 'not-allowed']);
  const at = { db, publicUrl: vocator.publicUrl };
  const reader = await makeTestApp(at, 'Reader', ['categories.view', 'segments.view']);
  expect(await refusal(reader('POST', `/categories/${id}/items`, { items }))).toEqual([
    ...[403, 'not-allowed'],
  ]);
  const blind = await makeTestApp(at, 'Blind', ['categories.view', 'categories.edit']);
  expect(await refusal(blind('POST', `/categories/${id}/items`, { items }))).toEqual([
    ...[403, 'not-allowed'],
  ]);
  await ok(app('POST', `/categories/${id}/items`, { items }));
  expect((await ok(blind('GET', `/categories/${id}`))).items).toEqual([]);

  const add = (kind: string, item: string) =>
    refusal(app('POST', `/categories/${id}/items`, { items: [{ kind, id: item }] }));
  expect(await add('contacts', segment)).toEqual([400, 'no-category-kind']);
  expect(await add('emails', segment)).toEqual([404, 'no-category-item']);
});
