import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import { addEvent } from './contact-events.ts';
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
  await db.deleteFrom('contacts').execute();
  await db.deleteFrom('contactFields').execute();
});

const address = '/auth/api/contacts';

async function made(json: object = {}, send = admin): Promise<string> {
  const response = await send(address, { json: { email: 'anna@example.com', ...json } });
  expect(response.status).toBe(201);
  return (await response.json()).id;
}

async function change(id: string, json: object, send = admin) {
  expect((await send(`${address}/${id}`, { method: 'PATCH', json })).status).toBe(200);
}

async function events(id: string, query = '', send = admin): Promise<Json[]> {
  return (await (await send(`${address}/${id}/events${query}`)).json()).events;
}

const note = (id: string, text: string, send = admin) =>
  send(`${address}/${id}/notes`, { json: { text } });

async function noted(id: string, text: string, send = admin): Promise<string> {
  const response = await note(id, text, send);
  expect(response.status).toBe(201);
  return (await response.json()).id;
}

async function makeField(json: object): Promise<string> {
  const response = await admin('/auth/api/contact-fields', { json: { type: 'text', ...json } });
  expect(response.status).toBe(201);
  return (await response.json()).id;
}

const idOf = async (send: Send) => (await (await send('/auth/api/session')).json()).user.id;
const refusal = async (response: Response) => [response.status, (await response.json()).code];

test('the timeline starts with who added the contact', async () => {
  const id = await made();
  expect(await events(id)).toMatchObject([
    { kind: 'contact.added', userName: 'Admin', mayEdit: false, mayDelete: false },
  ]);
});

test('a change says what it was and what it became, and only of what is different', async () => {
  await makeField({ name: 'course', title: 'Course' });
  await makeField({ name: 'level', title: 'Level' });
  const id = await made({ firstName: 'Anna', fields: { course: 'Ceramics', level: '1' } });
  await change(id, {
    ...{ email: 'anna@new.example', firstName: 'Anna', phone: '0', ownerId: await idOf(admin) },
    fields: { course: null, level: '1' },
  });
  const [latest] = await events(id);
  expect(latest).toMatchObject({ kind: 'contact.changed', userName: 'Admin' });
  expect(latest.details).toEqual({
    main: { email: ['anna@example.com', 'anna@new.example'], phone: [null, '0'] },
    owner: [null, 'Admin'],
    fields: { course: ['Ceramics', null] },
    ...{ addedTags: [], removedTags: [] },
  });
});

test('saving without a change adds nothing', async () => {
  const id = await made({ firstName: 'Anna', addTags: ['Student'] });
  await change(id, { firstName: 'Anna', addTags: ['student'], removeTags: ['Teacher'] });
  expect(await events(id)).toHaveLength(1);
});

test('only the tags that are really added or removed count', async () => {
  const id = await made({ addTags: ['Student'] });
  await change(id, { addTags: ['STUDENT', 'Teacher'] });
  await change(id, { removeTags: ['student', 'Nobody'] });
  const [removed, added] = await events(id);
  expect(added.details).toMatchObject({ addedTags: ['Teacher'], removedTags: [] });
  expect(removed.details).toMatchObject({ addedTags: [], removedTags: ['Student'] });
});

test('nobody sees the value of a sensitive field, also not in the database', async () => {
  await makeField({ name: 'health', title: 'Health', sensitive: true });
  const id = await made();
  await change(id, { fields: { health: 'secret value' } });
  expect((await events(id))[0].details.fields).toEqual({ health: null });
  const stored = await db.selectFrom('contactEvents').selectAll().execute();
  expect(JSON.stringify(stored)).not.toContain('secret value');
});

test('a field that becomes sensitive or is erased loses its values in the timeline', async () => {
  const open = await makeField({ name: 'open', title: 'Open' });
  const gone = await makeField({ name: 'gone', title: 'Gone' });
  const id = await made();
  await change(id, { fields: { open: 'first', gone: 'second' } });
  const field = '/auth/api/contact-fields';
  const fieldsNow = async () => (await events(id))[0].details.fields;

  await admin(`${field}/${open}`, { method: 'PATCH', json: { sensitive: true } });
  expect(await fieldsNow()).toEqual({ open: null, gone: [null, 'second'] });
  await admin(`${field}/${open}`, { method: 'PATCH', json: { sensitive: false } });
  expect(await fieldsNow()).toEqual({ open: null, gone: [null, 'second'] });

  // A deleted field can still come back, with its values.
  await admin(`${field}/${gone}`, { method: 'DELETE' });
  expect(await fieldsNow()).toEqual({ open: null, gone: null });
  await admin(`${field}/${gone}/restore`, { method: 'POST' });
  expect(await fieldsNow()).toEqual({ open: null, gone: [null, 'second'] });
  await admin(`${field}/${gone}`, { method: 'DELETE' });
  await admin(`${field}/${gone}/values`, { method: 'DELETE' });
  const stored = await db.selectFrom('contactEvents').selectAll().execute();
  expect(JSON.stringify(stored)).not.toMatch(/first|second/);
});

test('a note is written, changed and deleted', async () => {
  const id = await made();
  const one = await noted(id, '  Called about parking.\nWill call back. ');
  expect((await events(id))[0]).toMatchObject({
    ...{ id: one, kind: 'note', note: 'Called about parking.\nWill call back.' },
    ...{ userName: 'Admin', changedAt: null, mayEdit: true, mayDelete: true },
  });
  const path = `${address}/${id}/notes/${one}`;
  expect((await admin(path, { method: 'PATCH', json: { text: 'Called.' } })).status).toBe(200);
  expect((await events(id))[0]).toMatchObject({ note: 'Called.', changedAt: expect.any(String) });
  expect((await admin(path, { method: 'DELETE' })).status).toBe(200);
  expect(await refusal(await admin(path, { method: 'DELETE' }))).toEqual([404, 'no-note']);
  expect(await events(id)).toHaveLength(1);
});

test.each(['', '  \n ', 'a'.repeat(10_001)])(
  'refuses a note that is empty or too long',
  async (text) => {
    expect(await refusal(await note(await made(), text))).toEqual([400, 'check-input']);
  },
);

test('only the writer changes a note, and an administrator can delete it', async () => {
  const all = { 'contacts.view': 'all', 'contacts.edit': 'all' } as const;
  const writer = await vocator.logInWithRole(all);
  const colleague = await vocator.logInWithRole(all);
  const id = await made();
  const path = `${address}/${id}/notes/${await noted(id, 'Mine', writer)}`;
  const patch = { method: 'PATCH', json: { text: 'Changed' } };
  for (const [send, mayEdit, mayDelete] of [
    [writer, true, true],
    [colleague, false, false],
    [admin, false, true],
  ] as const) {
    expect((await events(id, '', send))[0]).toMatchObject({ mayEdit, mayDelete });
  }
  expect(await refusal(await colleague(path, patch))).toEqual([404, 'no-note']);
  expect(await refusal(await admin(path, patch))).toEqual([404, 'no-note']);
  expect(await refusal(await colleague(path, { method: 'DELETE' }))).toEqual([404, 'no-note']);
  expect((await admin(path, { method: 'DELETE' })).status).toBe(200);
});

test('only a note can be changed or deleted, and only on its own contact', async () => {
  const id = await made();
  const other = await made({ email: 'tom@example.com' });
  const [added] = await events(id);
  const own = await noted(id, 'Mine');
  for (const path of [`${id}/notes/${added.id}`, `${other}/notes/${own}`]) {
    const patch = { method: 'PATCH', json: { text: 'Changed' } };
    expect((await admin(`${address}/${path}`, patch)).status).toBe(404);
    expect((await admin(`${address}/${path}`, { method: 'DELETE' })).status).toBe(404);
  }
});

test('a role only reaches the timeline of its own contacts', async () => {
  const own = await vocator.logInWithRole({ 'contacts.view': 'all', 'contacts.edit': 'own' });
  const reader = await vocator.logInWithRole({ 'contacts.view': 'own' });
  const nobody = await vocator.logInWithRole({});
  const id = await made();
  const list = `${address}/${id}/events`;
  expect((await own(list)).status).toBe(200);
  expect(await refusal(await note(id, 'Hi', own))).toEqual([404, 'no-contact']);
  expect(await refusal(await reader(list))).toEqual([404, 'no-contact']);
  expect((await note(id, 'Hi', reader)).status).toBe(403);
  expect((await nobody(list)).status).toBe(403);

  await change(id, { ownerId: await idOf(own) });
  const mine = await noted(id, 'Hi', own);
  // Without the contact, the note is out of reach too.
  await change(id, { ownerId: null });
  const path = `${address}/${id}/notes/${mine}`;
  expect((await own(path, { method: 'DELETE' })).status).toBe(404);
  expect((await events(id, '?only=notes', own))[0]).toMatchObject({ mayEdit: false });
});

test('shows the newest first, some at a time and of one kind', async () => {
  const id = await made();
  const at = (day: number) => new Date(Date.UTC(2020, 0, day));
  await addEvent(db, { contactId: id, kind: 'hello:ordered', at: at(2), details: { what: '7' } });
  await addEvent(db, { contactId: id, kind: 'contact.changed', at: at(1) });
  await noted(id, 'Newest');
  const kinds = async (query: string) => (await events(id, query)).map(({ kind }) => kind);
  expect(await kinds('')).toEqual(['note', 'contact.added', 'hello:ordered', 'contact.changed']);
  expect(await kinds('?limit=2')).toEqual(['note', 'contact.added']);
  expect(await kinds('?only=notes')).toEqual(['note']);
  expect(await kinds('?only=changes')).toEqual(['contact.added', 'contact.changed']);
  expect(await kinds('?only=plugins')).toEqual(['hello:ordered']);
  const more = async (limit: number) =>
    (await (await admin(`${address}/${id}/events?limit=${limit}`)).json()).more;
  expect([await more(3), await more(4)]).toEqual([true, false]);
});

test('counts what each choice in the filter shows', async () => {
  const id = await made();
  await noted(id, 'Hi');
  await addEvent(db, { contactId: id, kind: 'hello:ordered' });
  // Someone started the import, but did not do this by hand.
  await addEvent(db, {
    ...{ contactId: id, kind: 'contact.changed', userId: await idOf(admin) },
    details: { import: { id: crypto.randomUUID(), name: 'students.csv' } },
  });
  const { counts } = await (await admin(`${address}/${id}/events?limit=1`)).json();
  expect(counts).toEqual({
    ...{
      all: 4,
      people: 2,
      notes: 1,
      changes: 2,
      segments: 0,
      scores: 0,
      campaigns: 0,
      emails: 0,
      forms: 0,
      visits: 0,
      plugins: 1,
    },
  });
  expect((await events(id, '?only=people')).map(({ kind }) => kind)).toEqual([
    'note',
    'contact.added',
  ]);
});

test('segments that belong together are never cut in two', async () => {
  const id = await made();
  const at = new Date(Date.UTC(2020, 0, 1));
  for (const segmentId of ['a', 'b', 'c', 'd']) {
    const details = { segmentId, segment: segmentId, cause: 'rules' };
    await addEvent(db, { contactId: id, kind: 'segment.joined', at, details });
  }
  await addEvent(db, { contactId: id, kind: 'contact.changed', at: new Date(0) });
  const read = async (limit: number) =>
    (await admin(`${address}/${id}/events?limit=${limit}`)).json();
  const part = await read(2);
  expect(part.events).toHaveLength(5);
  expect(part.more).toBe(true);
  expect(await read(6)).toMatchObject({ more: false });
  const viewer = await vocator.logInWithRole({ 'contacts.view': 'all' });
  const { counts } = await (await viewer(`${address}/${id}/events`)).json();
  expect(counts).toMatchObject({ all: 2, segments: 0 });
});

test('an event is never in the future', async () => {
  const contactId = await made();
  const at = new Date(Date.now() + 86_400_000);
  await addEvent(db, { contactId, kind: 'hello:ordered', at });
  const [event] = await events(contactId);
  expect(new Date(event.at).getTime()).toBeLessThanOrEqual(Date.now() + 1000);
});

test('the name of a colleague stays when they are gone, and a note does too', async () => {
  const writer = await vocator.logInWithRole({ 'contacts.view': 'all', 'contacts.edit': 'all' });
  const id = await made();
  await noted(id, 'Hi', writer);
  await db
    .deleteFrom('users')
    .where('id', '=', await idOf(writer))
    .execute();
  expect((await events(id))[0]).toMatchObject({ userName: 'Someone', note: 'Hi', mayEdit: false });
});

test('the timeline and notes go away with the contact, and a note is no activity', async () => {
  const id = await made();
  await noted(id, 'Hi');
  expect(await (await admin(`${address}/${id}`)).json()).toMatchObject({ activeAt: null });
  await admin(`${address}/${id}`, { method: 'DELETE' });
  expect(await db.selectFrom('contactEvents').selectAll().execute()).toEqual([]);
});
