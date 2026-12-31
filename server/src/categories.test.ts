import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import type { Permissions } from '@vocator/plugin-kit/server';

import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;

beforeAll(async () => {
  vocator = await startVocator({ db });
  admin = await vocator.logInAsAdmin();
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

beforeEach(async () => {
  await db.deleteFrom('categories').execute();
  await db.deleteFrom('segments').execute();
  await db.deleteFrom('emails').execute();
});

async function ask(path: string, init?: Parameters<Send>[1], send = admin) {
  const response = await send(`/auth/api${path}`, init);
  const text = await response.text();
  return { status: response.status, json: (text ? JSON.parse(text) : undefined) as Json };
}
const make = async (kind: string, json: object): Promise<string> => {
  const { status, json: made } = await ask(`/${kind}`, { json });
  expect(status, JSON.stringify(made)).toBe(201);
  return made.id;
};
const put = (id: string, ...items: [kind: string, id: string][]) =>
  ask(`/categories/${id}/items`, { json: { items: items.map(([kind, id]) => ({ kind, id })) } });
const change = (kind: string, id: string, json: object, send?: Send) =>
  ask(`/categories/kinds/${kind}/${id}`, { json }, send);
/** The names of the categories of an item. */
async function namesOf(kind: string, id: string) {
  const { categories, items } = (await ask(`/categories/kinds/${kind}`)).json;
  return (items[id] ?? []).map(
    (own: string) => categories.find((category: Json) => category.id === own).name,
  );
}
const withRole = (permissions: Permissions) => vocator.logInWithRole(permissions);

test('a category has every kind of item, and counts them', async () => {
  const id = await make('categories', { name: 'Open day', description: 'All of it' });
  const segment = await make('segments', { name: 'Visitors' });
  const email = await make('emails', { name: 'Invitation' });
  const form = await make('forms', { name: 'Sign up' });
  const page = await make('pages', { name: 'Open day', language: 'en' });
  const campaign = await make('campaigns', { name: 'Welcome', start: { type: 'form' } });
  const all: [string, string][] = [
    ['campaigns', campaign],
    ['segments', segment],
    ['emails', email],
    ['forms', form],
    ['pages', page],
  ];
  expect((await put(id, ...all)).json).toEqual({ added: 5 });
  expect((await put(id, ...all)).json).toEqual({ added: 0 });

  const { json } = await ask(`/categories/${id}`);
  expect(json).toMatchObject({ name: 'Open day', description: 'All of it', all: 5, mayAdd: true });
  expect(json.groups.map(({ kind, items }: Json) => [kind, items[0].id])).toEqual(all);
  expect(json.groups[0].items[0]).toMatchObject({ name: 'Welcome', about: { status: 'draft' } });
  expect((await ask('/categories')).json).toMatchObject([{ items: 5, all: 5 }]);
  expect((await ask(`/categories/${id}/choices`)).json).toEqual([]);
});

test('a name is taken whatever the capitals', async () => {
  const id = await make('categories', { name: 'Open day' });
  await make('categories', { name: 'Autumn' });
  const taken = { status: 409, json: { code: 'category-name-taken' } };
  expect(await ask('/categories', { json: { name: 'OPEN DAY' } })).toMatchObject(taken);
  const rename = (name: string) => ask(`/categories/${id}`, { method: 'PATCH', json: { name } });
  expect(await rename('autumn')).toMatchObject(taken);
  expect((await rename('open day')).status).toBe(200);
});

test('the field of an item changes its categories by name, and makes new ones', async () => {
  const email = await make('emails', { name: 'Invitation' });
  await make('categories', { name: 'Autumn' });
  await change('emails', email, { add: ['autumn', 'Open day'] });
  expect(await namesOf('emails', email)).toEqual(expect.arrayContaining(['Autumn', 'Open day']));
  await change('emails', email, { remove: ['Autumn'] });
  expect(await namesOf('emails', email)).toEqual(['Open day']);
  // Nothing about the email itself is different.
  const { published } = (await ask(`/emails/${email}`)).json;
  expect(published ?? null).toBeNull();
});

test('deleting a category keeps the items, and deleting an item takes it out', async () => {
  const [one, other] = [
    await make('categories', { name: 'One' }),
    await make('categories', { name: 'Other' }),
  ];
  const segment = await make('segments', { name: 'Visitors' });
  await put(one, ['segments', segment]);
  await put(other, ['segments', segment]);
  expect((await ask(`/categories/${one}`, { method: 'DELETE' })).status).toBe(200);
  expect((await ask(`/segments/${segment}`)).status).toBe(200);
  expect(await namesOf('segments', segment)).toEqual(['Other']);
  await ask(`/segments/${segment}`, { method: 'DELETE' });
  expect((await ask(`/categories/${other}`)).json.groups).toEqual([]);
  await ask(`/bin/segment/${segment}`, { method: 'DELETE' });
  expect(await db.selectFrom('categoryItems').selectAll().execute()).toEqual([]);
});

test('a copy starts in the same categories', async () => {
  const id = await make('categories', { name: 'Open day' });
  const items: [string, string, object][] = [
    ['segments', await make('segments', { name: 'Visitors' }), {}],
    ['emails', await make('emails', { name: 'Invitation' }), {}],
    ['forms', await make('forms', { name: 'Sign up' }), {}],
    ['pages', await make('pages', { name: 'Day', language: 'en' }), {}],
    [
      'campaigns',
      await make('campaigns', { name: 'Welcome', start: { type: 'form' } }),
      { start: { type: 'form' } },
    ],
  ];
  for (const [kind, item, more] of items) {
    await put(id, [kind, item]);
    const copy = await make(`${kind}/${item}/copy`, { name: `Copy of ${kind}`, ...more });
    expect(await namesOf(kind, copy)).toEqual(['Open day']);
  }
});

test('an item goes out of one category', async () => {
  const id = await make('categories', { name: 'Open day' });
  const email = await make('emails', { name: 'Invitation' });
  await put(id, ['emails', email]);
  await ask(`/categories/${id}/items/emails/${email}`, { method: 'DELETE' });
  expect(await namesOf('emails', email)).toEqual([]);
  expect((await ask(`/emails/${email}`)).status).toBe(200);
});

test('what does not exist cannot be in a category', async () => {
  const id = await make('categories', { name: 'Open day' });
  const missing = crypto.randomUUID();
  expect((await put(id, ['emails', missing])).status).toBe(404);
  expect((await put(id, ['emails', 'no id'])).status).toBe(404);
  expect((await put(id, ['contacts', missing])).status).toBe(400);
  expect((await put(missing, ['emails', missing])).status).toBe(404);
});

test('a role decides which kinds someone sees and changes', async () => {
  const id = await make('categories', { name: 'Open day' });
  const email = await make('emails', { name: 'Invitation' });
  const segment = await make('segments', { name: 'Visitors' });
  await put(id, ['emails', email], ['segments', segment]);
  const send = await withRole({
    ...{ 'categories.view': 'all', 'emails.view': 'all' },
    ...{ 'segments.view': 'all', 'segments.edit': 'all' },
  });
  const status = async (path: string, init?: Parameters<Send>[1]) =>
    (await ask(path, init, send)).status;

  const { json } = await ask(`/categories/${id}`, {}, send);
  expect(json.groups.map(({ kind, mayEdit }: Json) => [kind, mayEdit])).toEqual([
    ['segments', true],
    ['emails', false],
  ]);
  // Only an existing category, and only for what they may edit.
  expect((await change('segments', segment, { remove: ['Open day'] }, send)).status).toBe(200);
  expect((await change('segments', segment, { add: ['Open day'] }, send)).status).toBe(200);
  expect((await change('segments', segment, { add: ['New'] }, send)).status).toBe(403);
  expect((await change('emails', email, { remove: ['Open day'] }, send)).status).toBe(403);
  expect(await status(`/categories/${id}/items/emails/${email}`, { method: 'DELETE' })).toBe(403);
  expect(await status('/categories', { json: { name: 'New' } })).toBe(403);
  expect(await status(`/categories/${id}`, { method: 'PATCH', json: { name: 'New' } })).toBe(403);
  expect(await status(`/categories/${id}`, { method: 'DELETE' })).toBe(403);

  // Someone else sees that there is more, but not what.
  const little = await withRole({ 'categories.view': 'all' });
  expect((await ask('/categories', {}, little)).json).toMatchObject([{ items: 0, all: 2 }]);
  expect((await ask(`/categories/${id}`, {}, little)).json).toMatchObject({ groups: [], all: 2 });
  expect((await ask('/categories/kinds/emails', {}, little)).status).toBe(403);
  expect((await ask('/categories', {}, await withRole({ 'emails.view': 'all' }))).status).toBe(403);
});

test('the activity log says what happened', async () => {
  await db.deleteFrom('activity').execute();
  const id = await make('categories', { name: 'Open day' });
  const email = await make('emails', { name: 'Invitation' });
  await put(id, ['emails', email]);
  await ask(`/categories/${id}`, { method: 'PATCH', json: { name: 'Open days' } });
  await ask(`/categories/${id}/items/emails/${email}`, { method: 'DELETE' });
  await ask(`/categories/${id}`, { method: 'DELETE' });
  const entries = await db
    .selectFrom('activity')
    .select(['kind', 'subjectName', 'details'])
    .where('kind', 'like', 'category.%')
    .orderBy('id')
    .execute();
  expect(entries.map(({ kind, subjectName, details }) => [kind, subjectName, details])).toEqual([
    ['category.made', 'Open day', {}],
    ['category.added', 'Open day', { items: 'Invitation' }],
    ['category.changed', 'Open days', { name: ['Open day', 'Open days'] }],
    ['category.removed', 'Open days', { items: 'Invitation' }],
    ['category.deleted', 'Open days', {}],
  ]);
  expect(sure(entries[0]).kind).toBe('category.made');
});
