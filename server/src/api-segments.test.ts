import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import { updateAll } from './segment-updates.ts';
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
let full: TestApp;
let trusted: TestApp;
/** May change segments, and not see contacts. */
let editor: TestApp;
beforeAll(async () => {
  vocator = await startVocator({ db });
  admin = await vocator.logInAsAdmin();
  const at = { db, publicUrl: vocator.publicUrl };
  const own = ['segments.view', 'segments.edit', 'segments.delete'];
  const most = [
    ...own,
    'contacts.view',
    'contacts.edit',
    'fields.view',
    'fields.edit',
    'fields.delete',
  ];
  full = await makeTestApp(at, 'Webshop', most);
  trusted = await makeTestApp(at, 'Care', [...most, 'contacts.sensitive']);
  editor = await makeTestApp(at, 'Website', own);
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

beforeEach(async () => {
  for (const table of ['segments', 'contacts', 'tags', 'activity'] as const) {
    await db.deleteFrom(table).execute();
  }
  await db.deleteFrom('contactFields').where('name', 'like', 'my\\_%').execute();
});

async function ok(sent: ReturnType<TestApp>) {
  const { status, json } = await sent;
  expect(status, JSON.stringify(json)).toBeLessThan(300);
  return json;
}
async function refusal(sent: ReturnType<TestApp>) {
  const { status, json } = await sent;
  return [status, json.code, ...(json.errors ?? []).map(({ field }: Json) => field)];
}
const contact = async (json: object, app = full) =>
  (await ok(app('POST', '/contacts', { contacts: [json] }))).results[0].id as string;
const all = (...rules: object[]) => ({ match: 'all', rules });
const segment = (name: string, rules?: object, app = full) =>
  ok(app('POST', '/segments', { name, rules }));
async function update() {
  for await (const _ of updateAll(db, new Map(), 'UTC')) {
    continue;
  }
}
const people = async (id: string, show = 'in', app = full) =>
  (await ok(app('GET', `/segments/${id}/contacts?show=${show}`))).data.map(({ id }: Json) => id);

test('makes a segment with rules, and gives who is in it after an update', async () => {
  const eva = await contact({ externalId: '1', firstName: 'Eva', addTags: ['Student'] });
  await contact({ externalId: '2', firstName: 'Sam' });
  const [tag] = (await ok(full('GET', '/tags'))).data;
  const inside = { match: 'any', rules: [{ on: 'tags', is: 'any', value: [tag.id] }] };
  const rules = all({ on: 'contact:first_name', is: 'starts', value: 'E' }, inside);
  const made = await segment('Students', rules);
  expect(made).toMatchObject({
    name: 'Students',
    description: '',
    rules,
    closed: false,
    people: 0,
  });
  expect(made.updatedAt).toBeNull();
  await update();
  expect(await people(made.id)).toEqual([eva]);
  expect(await ok(full('GET', `/segments/${made.id}`))).toMatchObject({ people: 1, rules });
  const [person] = (await ok(full('GET', `/segments/${made.id}/contacts`))).data;
  expect(person).toMatchObject({ firstName: 'Eva', joinedAt: expect.any(String) });

  const path = `/segments/${made.id}`;
  expect(await ok(full('PATCH', path, { description: 'All of them' }))).toMatchObject({
    ...{ name: 'Students', description: 'All of them', rules },
    rulesChangedAt: made.rulesChangedAt,
  });
  expect((await full('DELETE', path)).status).toBe(204);
  expect(await refusal(full('GET', path))).toEqual([404, 'no-segment']);
  const log = await db.selectFrom('activity').select(['kind', 'details']).orderBy('at').execute();
  expect(log.map(({ kind, details }) => [kind, details.app])).toEqual([
    ['segment.made', 'Webshop'],
    ['segment.changed', 'Webshop'],
    ['segment.deleted', 'Webshop'],
  ]);
});

test('says which rule is not right', async () => {
  const wrong = (...rules: object[]) =>
    refusal(full('POST', '/segments', { name: 'Wrong', rules: all(...rules) }));
  const good = { on: 'contact:first_name', is: 'filled' };
  expect(await wrong(good, { on: 'contact:shoe', is: 'filled' })).toEqual([
    ...[400, 'segment-rules', 'rules.rules.1.on'],
  ]);
  expect(await wrong(all(good, { ...good, is: 'more' }))).toEqual([
    ...[400, 'segment-rules', 'rules.rules.0.rules.1.is'],
  ]);
  expect(await wrong({ ...good, is: 'starts' })).toEqual([
    ...[400, 'segment-rules', 'rules.rules.0.value'],
  ]);
  expect((await wrong({ on: 'contact:first_name' })).slice(0, 2)).toEqual([422, 'check-input']);
  expect(await wrong({ on: 'segment', is: 'any', value: [crypto.randomUUID()] })).toEqual([
    ...[404, 'no-segment'],
  ]);
});

test('segments that use each other stay right', async () => {
  const first = await segment('First');
  const second = await segment('Second', all({ on: 'segment', is: 'any', value: [first.id] }));
  expect(await refusal(full('POST', '/segments', { name: 'first' }))).toEqual([
    ...[409, 'segment-name-taken'],
  ]);
  const circle = { rules: all({ on: 'segment', is: 'none', value: [second.id] }) };
  expect(await refusal(full('PATCH', `/segments/${first.id}`, circle))).toEqual([
    ...[400, 'segment-circle'],
  ]);
  expect(await refusal(full('DELETE', `/segments/${first.id}`))).toEqual([409, 'segment-in-use']);
});

test('adds and removes contacts by hand, with the name of the app', async () => {
  const [eva, sam] = [await contact({ externalId: '1' }), await contact({ externalId: '2' })];
  const { id } = await segment('Open day');
  const gone = crypto.randomUUID();
  const choose = async (...contacts: object[]) =>
    (await ok(editor('POST', `/segments/${id}/contacts`, { contacts }))).results;
  expect(
    await choose(
      { id: eva, choice: 'add' },
      { id: gone, choice: 'add' },
      { id: sam, choice: 'add' },
    ),
  ).toMatchObject([
    { status: 'done', id: eva },
    { status: 'refused', id: gone, problem: 'no-contact' },
    { status: 'done', id: sam },
  ]);
  expect((await people(id)).toSorted()).toEqual([eva, sam].toSorted());
  expect((await ok(full('GET', `/segments/${id}`))).people).toBe(2);
  const [event] = (await ok(full('GET', `/contacts/${eva}/timeline`))).data;
  expect(event).toMatchObject({
    ...{ kind: 'segment.joined', by: { type: 'app', name: 'Website' }, segment: { id } },
  });
  // What people see on the page of the contact.
  const [shown] = await (await admin(`/auth/api/segments/of/${eva}`)).json();
  expect(shown).toMatchObject({ included: true, chosenBy: null, chosenByApp: 'Website' });

  await choose({ id: eva, choice: 'remove' });
  expect([await people(id), await people(id, 'removed'), await people(id, 'added')]).toEqual([
    ...[[sam], [eva], [sam]],
  ]);
  await choose({ id: sam, choice: 'rules' });
  await update();
  expect(await people(id)).toEqual([]);
});

test('a copy of a segment still knows which app chose someone', async () => {
  const eva = await contact({ externalId: '1' });
  const { id } = await segment('Open day');
  await ok(full('POST', `/segments/${id}/contacts`, { contacts: [{ id: eva, choice: 'add' }] }));
  const copy = await admin(`/auth/api/segments/${id}/copy`, { json: { name: 'Copy' } });
  expect(copy.status).toBe(201);
  await update();
  const { data } = await ok(full('GET', `/contacts/${eva}/timeline`));
  expect(data[0]).toMatchObject({
    segment: { name: 'Copy' },
    by: { type: 'app', name: 'Webshop' },
  });
});

test('needs permission for the contacts too, to see who is in a segment', async () => {
  const { id } = await segment('Open day');
  const { status, json } = await editor('GET', `/segments/${id}/contacts`);
  expect([status, json.code]).toEqual([403, 'not-allowed']);
  expect(json.detail).toContain('contacts.view');
});

test('a segment about a sensitive field is closed', async () => {
  const json = { name: 'my_health', title: 'Health', type: 'text', sensitive: true };
  await ok(trusted('POST', '/contact-fields', json));
  const eva = await contact({ externalId: '1' });
  const rules = all({ on: 'contact:my_health', is: 'filled' });
  expect(await refusal(full('POST', '/segments', { name: 'Care', rules }))).toEqual([
    ...[403, 'not-allowed'],
  ]);
  const { id } = await segment('Care', rules, trusted);
  const path = `/segments/${id}`;
  expect(await ok(full('GET', path))).toMatchObject({ closed: true, rules: null });
  expect((await ok(full('GET', '/segments'))).data).toMatchObject([{ closed: true, rules: null }]);
  expect(await ok(trusted('GET', path))).toMatchObject({ closed: false, rules });
  expect(await refusal(full('GET', `${path}/contacts`))).toEqual([403, 'not-allowed']);
  expect(await refusal(full('PATCH', path, { name: 'Mine' }))).toEqual([403, 'not-allowed']);
  const add = { contacts: [{ id: eva, choice: 'add' }] };
  expect(await refusal(full('POST', `${path}/contacts`, add))).toEqual([403, 'not-allowed']);

  const about = async (app: TestApp) =>
    (await ok(app('GET', '/segment-subjects'))).data.map(({ on }: Json) => on);
  expect(await about(trusted)).toContain('contact:my_health');
  expect(await about(full)).not.toContain('contact:my_health');
  expect(await about(full)).toContain('contact:first_name');
});
