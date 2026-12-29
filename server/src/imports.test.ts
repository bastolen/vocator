import { readdir, rename } from 'node:fs/promises';
import { join } from 'node:path';

import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import { runBackground } from './background-commands.ts';
import { connect } from './database.ts';
import { filesDir, removeDeletedFiles } from './files.ts';
import { forgetOldImports, importSome } from './import-work.ts';
import { updateAll } from './segment-updates.ts';
import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, url, drop } = await createTestDatabase();
/** Another server with the same database. */
const elsewhere = connect(url);
const sendMail = vi.fn(async (_: { to: string; subject: string; text: string }) => {});
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;

beforeAll(async () => {
  vocator = await startVocator({ db, sendMail });
  admin = await vocator.logInAsAdmin();
});

afterAll(async () => {
  vocator.stop();
  await elsewhere.destroy();
  await drop();
});

beforeEach(async () => {
  for (const table of [
    'contacts',
    'contactImports',
    'activity',
    'duplicateRules',
    'segments',
  ] as const) {
    await db.deleteFrom(table).execute();
  }
  await db.deleteFrom('contactFields').where('name', '<>', 'city').execute();
  await removeDeletedFiles(db);
});

/** The files of imports that are still there. */
const savedFiles = () => readdir(join(filesDir(), 'imports'));

const imports = '/auth/api/imports';
const contacts = '/auth/api/contacts';
const tools = { fieldTypes: new Map(), ways: new Map(), rules: new Map() };
const settings = { titles: true, mode: 'both', dates: 'year', tags: [] };
const refusal = async (response: Response) => [response.status, (await response.json()).code];

/** More rows than Vocator does right away. */
const many = (count = 700) =>
  ['Email', ...Array.from({ length: count }, (_, n) => `person${n}@example.com`)].join('\n');

/** Runs the command `import:run`, and gives what it says. */
async function work({ from = db, signal = new AbortController().signal } = {}) {
  const log: string[] = [];
  const write = (line: string) => void log.push(line);
  const good = await runBackground('import:run', {
    activityDays: 31,
    ...{ db: from, signal, log: { log: write, error: write }, openApp: async () => vocator.app },
  });
  return { good, log };
}

/** Sends a file in pieces, as the screen does it. */
async function upload(file: string | Buffer, send = admin, size = Infinity) {
  const bytes = Buffer.from(file);
  const begun = await send(imports, { json: { name: 'students.csv', size: bytes.length } });
  if (!begun.ok) {
    return begun;
  }
  const { id } = await begun.clone().json();
  for (let at = 0; at < bytes.length;) {
    const sent = await sendPiece(id, at, bytes.subarray(at, at + size), send);
    if (!sent.ok) {
      return sent;
    }
    at = (await sent.json()).received;
  }
  return begun;
}

const sendPiece = (id: string, at: number, body: Buffer<ArrayBuffer>, send = admin) =>
  send(`${imports}/${id}/file?at=${at}`, {
    ...{ method: 'PUT', body },
    headers: { 'Content-Type': 'application/octet-stream' },
  });

async function uploaded(text: string | Buffer, send = admin): Promise<string> {
  const response = await upload(text, send);
  expect(response.status, await response.clone().text()).toBe(201);
  return (await response.json()).id;
}

const read = async (id: string, send = admin) => (await send(`${imports}/${id}`)).json();
const check = (id: string, json: object, send = admin) =>
  send(`${imports}/${id}/check`, { json: { ...settings, ...json } });
const step = (id: string, name: 'start' | 'stop', send = admin) =>
  send(`${imports}/${id}/${name}`, { method: 'POST' });

/** Does everything as the screen does it. The check has to say what really happens. */
async function imported(text: string, json: object, send = admin) {
  const id = await uploaded(text, send);
  const checking = await check(id, json, send);
  expect(checking.status, await checking.clone().text()).toBe(200);
  const before = await read(id, send);
  expect(before.status).toBe('checked');
  expect((await step(id, 'start', send)).status).toBe(200);
  const after = await read(id, send);
  expect(after.status).toBe('done');
  expect({ ...before.checked, duplicates: 0 }).toEqual({ ...after.result, duplicates: 0 });
  return { id, ...after.result };
}

const everyone = () => db.selectFrom('contacts').selectAll().orderBy('id').execute();
const eventsOf = async (id: string) =>
  (await (await admin(`${contacts}/${id}/events`)).json()).events as Json[];
const make = async (json: object) => (await (await admin(contacts, { json })).json()).id as string;

test('adds new people and updates the ones that are there', async () => {
  const old = await make({
    ...{ email: 'sanne@example.com', firstName: 'Sanne', phone: '030' },
    fields: { city: 'Utrecht' },
  });
  const result = await imported(
    'Email;Voornaam;Plaats;Telefoon\nsanne@example.com;Sanne;Ede;\nJORIS@example.com;Joris;;1\n',
    { columns: ['email', 'firstName', 'field:city', 'phone'], tags: ['Student'] },
  );
  expect(result).toMatchObject({ added: 1, updated: 1, same: 0, skipped: 0 });
  const [sanne, joris] = await everyone();
  // The empty cell erased nothing.
  expect(sanne).toMatchObject({ id: old, phone: '030', fields: { city: 'Ede' } });
  expect(joris).toMatchObject({ email: 'joris@example.com', firstName: 'Joris', fields: {} });

  // The timeline says which import, why and what changed. Who started it is on the page of the import.
  const from = { id: result.id, name: 'students.csv' };
  expect((await eventsOf(old))[0]).toMatchObject({
    ...{ kind: 'contact.changed', userName: null },
    details: {
      ...{ import: from, match: { by: 'email' }, addedTags: ['Student'] },
      fields: { city: ['Utrecht', 'Ede'] },
    },
  });
  expect(await eventsOf(sure(joris).id)).toMatchObject([
    { kind: 'contact.added', userName: null, details: { import: from } },
  ]);
  const log = await db.selectFrom('activity').selectAll().execute();
  expect(log.filter(({ kind }) => kind === 'contact.imported')).toMatchObject([
    { details: { contacts: 2 }, subjectName: null },
  ]);

  // You can also see only the people of one import.
  const search = async (only?: string) => {
    const json = { import: { id: result.id, only } };
    const { contacts: found, ...rest } = await (await admin(`${contacts}/search`, { json })).json();
    expect(rest.import).toBe('students.csv');
    return found.map(({ firstName }: { firstName: string }) => firstName).sort();
  };
  expect(await search()).toEqual(['Joris', 'Sanne']);
  expect(await search('added')).toEqual(['Joris']);
  // Changing everyone in that list leaves the others alone.
  await make({ email: 'other@example.com' });
  const target = { import: { id: result.id } };
  const many = await admin(`${contacts}/bulk/count`, { json: { target, kind: 'tags' } });
  expect(await many.json()).toEqual({ total: 2 });
  // Nothing of the file is left.
  expect(await savedFiles()).toEqual([]);
});

test('a Vocator ID decides who is meant, so an email address can change', async () => {
  const ada = await make({ email: 'ada@example.com', firstName: 'Ada', externalId: 'A1' });
  const bo = await make({ email: 'bo@example.com', firstName: 'Bo' });
  const old = await make({ firstName: 'Bo', externalId: 'O1' });
  const other = await make({ email: 'other@example.com', externalId: 'O2' });
  const seen = (await everyone()).filter(({ id }) => id === bo || id === old);
  const merged = await admin(`${contacts}/merge`, {
    json: { contacts: seen.map(({ id, changedAt }) => ({ id, changedAt })) },
  });
  expect(merged.status, await merged.clone().text()).toBeLessThan(300);
  const gone = '01a2a9f4-b2fa-7455-90fc-11d59578350c';
  const result = await imported(
    [
      'Vocator ID,Email,External ID,First name',
      `${ada.toUpperCase()},ada.new@example.com,,Ada`,
      `${old},,,Bob`,
      `${gone},someone@example.com,,Someone`,
      `not-an-id,wrong@example.com,,Wrong`,
      `${ada},ada.again@example.com,,Ada`,
      `${other},,,Other`,
      `,new@example.com,,New`,
      `${other},new@example.com,,Taken`,
      `,ada.newer@example.com,A1,Ada`,
      `${bo},,,Bobby`,
    ].join('\n'),
    { columns: ['vocatorId', 'email', 'externalId', 'firstName'] },
  );
  expect(result.reasons).toEqual([
    { problem: 'import-id-unknown', field: 'vocatorId', count: 2, rows: [4, 5] },
    { problem: 'import-id-twice', field: 'vocatorId', count: 3, rows: [6, 9, 11] },
  ]);
  expect(result).toMatchObject({ added: 1, updated: 4, skipped: 5 });
  const found = await everyone();
  const emails = found.map(({ email }) => email).sort();
  expect(emails).toEqual([
    ...['ada.newer@example.com', 'bo@example.com', 'new@example.com', 'other@example.com'],
  ]);
  // The ID of a contact that was merged is of the one that stayed.
  expect(found.find(({ id }) => id === bo)?.firstName).toBe('Bob');
  expect((await eventsOf(ada))[1]).toMatchObject({
    ...{ kind: 'contact.changed', userName: null },
    details: {
      ...{ match: { by: 'id' }, import: { id: result.id, name: 'students.csv' } },
      main: { email: ['ada@example.com', 'ada.new@example.com'] },
    },
  });
});

test('two contacts can share an external ID after an import, until someone merges them', async () => {
  const pairs = async () =>
    (await (await admin('/auth/api/duplicates/search', { json: {} })).json()).pairs;
  const send = (id: string, json: object) => admin(`${contacts}/${id}`, { method: 'PATCH', json });
  const ada = await make({ email: 'ada@example.com', externalId: 'A1' });
  const adele = await make({ email: 'adele@example.com', externalId: 'A2' });
  const columns = ['vocatorId', 'externalId', 'firstName'];
  const file = `Vocator ID,External ID,First name\n${ada},A2,Ada`;
  // The check says it already.
  const id = await uploaded(file);
  await check(id, { columns });
  expect((await read(id)).checked).toMatchObject({ updated: 1, skipped: 0, duplicates: 1 });

  expect(await imported(file, { columns })).toMatchObject({ updated: 1, duplicates: 1 });
  expect((await everyone()).map(({ externalId }) => externalId)).toEqual(['A2', 'A2']);
  expect((await eventsOf(ada))[0]).toMatchObject({
    details: { main: { externalId: ['A1', 'A2'] }, match: { by: 'id' } },
  });
  // Nothing changed for the other one.
  expect(await eventsOf(adele)).toHaveLength(1);
  const [pair, ...more] = await pairs();
  expect(more).toEqual([]);
  expect(pair.contacts.map(({ id }: { id: string }) => id).sort()).toEqual([ada, adele].sort());
  expect(pair.reasons).toEqual([
    { kind: 'externalId', fields: [{ name: 'external_id', match: 'exact' }] },
  ]);
  expect(await imported(file, { columns })).toMatchObject({ same: 1, updated: 0 });

  // With only that ID nobody knows who is meant, so nobody changes and nobody is added.
  const unclear = `External ID,Email,First name\nA2,adele@example.com,Wrong`;
  const skipped = await imported(unclear, { columns: ['externalId', 'email', 'firstName'] });
  expect(skipped.reasons).toEqual([
    { problem: 'external-id-shared', field: 'externalId', count: 1, rows: [2] },
  ]);
  // Everywhere else an external ID is still of one contact. Other details can change.
  const taken = [409, 'external-id-taken'];
  expect(await refusal(await admin(contacts, { json: { externalId: 'A2' } }))).toEqual(taken);
  const third = await make({ email: 'third@example.com', externalId: 'A3' });
  expect(await refusal(await send(third, { externalId: 'A2' }))).toEqual(taken);
  for (const one of [ada, adele]) {
    expect((await send(one, { externalId: 'A2', lastName: 'Bos' })).status).toBe(200);
  }
  expect(await pairs()).toHaveLength(1);

  // After one gets another ID, the other can only have it alone.
  expect((await send(adele, { externalId: 'A4' })).status).toBe(200);
  expect(await pairs()).toEqual([]);
  expect(await refusal(await send(adele, { externalId: 'A2' }))).toEqual(taken);

  // Together again and merged, the ID says who is meant.
  await imported(`Vocator ID,External ID\n${ada},A4`, { columns: ['vocatorId', 'externalId'] });
  const seen = (await everyone()).filter(({ id }) => id !== third);
  const chosen = { email: ada, firstName: ada };
  const merged = await admin(`${contacts}/merge`, {
    json: {
      contacts: seen.map(({ id, changedAt }) => ({ id, changedAt })),
      main: chosen,
    },
  });
  expect(merged.status, await merged.clone().text()).toBe(200);
  const after = await imported('External ID,Phone\nA4,1', { columns: ['externalId', 'phone'] });
  expect(after).toMatchObject({ updated: 1, skipped: 0 });
  expect((await everyone()).find(({ id }) => id === ada)).toMatchObject({
    ...{ externalId: 'A4', phone: '1', sharedExternalId: null },
  });
});

test('an import can also give a contact an ID that was of a merged one', async () => {
  const ada = await make({ email: 'ada@example.com', externalId: 'A1' });
  await make({ email: 'ada@example.com', externalId: 'A2' });
  const bo = await make({ email: 'bo@example.com' });
  const seen = (await everyone()).filter(({ id }) => id !== bo);
  const merged = await admin(`${contacts}/merge`, {
    json: {
      contacts: seen.map(({ id, changedAt }) => ({ id, changedAt })),
      main: { externalId: ada },
    },
  });
  expect(merged.status, await merged.clone().text()).toBe(200);
  const columns = ['vocatorId', 'externalId'];
  const result = await imported(`Vocator ID,External ID\n${bo},A2`, { columns });
  expect(result).toMatchObject({ updated: 1, duplicates: 1 });
  const unclear = await imported('External ID,Phone\nA2,1', { columns: ['externalId', 'phone'] });
  expect(unclear.reasons).toMatchObject([{ problem: 'external-id-shared' }]);
  // Its other details can still change.
  const json = { externalId: 'A2', lastName: 'Bos' };
  expect((await admin(`${contacts}/${bo}`, { method: 'PATCH', json })).status).toBe(200);
});

test('an email address of someone else is not taken over with a Vocator ID', async () => {
  const one = await make({ email: 'one@example.com' });
  await make({ email: 'two@example.com' });
  const json = { columns: ['vocatorId', 'email'], mode: 'update' };
  const file = `Vocator ID,Email\n${one},two@example.com`;
  const id = await uploaded(file);
  await check(id, json);
  expect((await read(id)).checked).toMatchObject({ skipped: 1, duplicates: 1 });
  const taken = await imported(file, json);
  expect(taken).toMatchObject({
    duplicates: 1,
    reasons: [{ problem: 'contact-email-taken', field: 'email', rows: [2] }],
  });
  // A role that is limited to its own contacts cannot reach others with their ID.
  const limited = await vocator.logInWithRole({ 'contacts.view': 'all', 'contacts.edit': 'own' });
  const mine = await imported(`Vocator ID,Email\n${one},mine@example.com`, json, limited);
  expect(mine.reasons).toMatchObject([{ problem: 'import-not-yours', rows: [2] }]);
  expect((await everyone()).map(({ email }) => email).sort()).toEqual([
    ...['one@example.com', 'two@example.com'],
  ]);
});

test('the same file again changes nothing', async () => {
  const file = 'Email,Name\na@example.com,Ada\nb@example.com,Bo';
  const json = { columns: ['email', 'firstName'], tags: ['Student'] };
  await imported(file, json);
  const before = await everyone();
  expect(await imported(file, json)).toMatchObject({ added: 0, updated: 0, same: 2 });
  expect(await everyone()).toEqual(before);
  expect(await eventsOf(sure(before[0]).id)).toHaveLength(1);
});

test('a file that Vocator exported changes nothing', async () => {
  const kinds = {
    note: ['text', '=1+1, "so"'],
    story: ['long-text', 'One\nTwo; three'],
    size: ['number', -12.5],
    active: ['yes-no', false],
    born: ['date', '2001-02-03'],
    seen: ['date-time', '2026-07-01T10:30:00Z'],
    level: ['choice', 'low'],
    likes: ['choices', ['low', 'high']],
    site: ['url', 'https://example.com/?a=1,2'],
  } as const;
  const options = [
    { label: 'Low, or none', value: 'low' },
    { label: 'High', value: 'high' },
  ];
  for (const [name, [type]] of Object.entries(kinds)) {
    const json = { name, title: name, type, ...(type.startsWith('choice') && { options }) };
    const made = await admin('/auth/api/contact-fields', { json });
    expect(made.status, `${name} ${await made.clone().text()}`).toBeLessThan(300);
  }
  const fields = Object.fromEntries(
    Object.entries(kinds).map(([name, [, value]]) => [name, value]),
  );
  const id = await make({
    ...{ email: 'zoe@example.com', firstName: 'Zoë', lastName: '@Smit', phone: '+31 6 12345678' },
    ...{ externalId: '007', addTags: ['Student', 'Fair'], fields },
  });
  await make({ email: 'only@example.com' });
  const before = await everyone();
  const main = ['vocatorId', 'firstName', 'lastName', 'email', 'phone', 'externalId'];
  const own = Object.keys(kinds).map((name) => `field:${name}`);
  for (const value of [false, true]) {
    const columns = [...main, 'tags', 'added', ...own];
    const json = {
      ...{ target: {}, yes: 'Ja', no: 'Nee' },
      columns: columns.map((id) => ({ id, title: id, value })),
    };
    const file = await (await admin(`${contacts}/export`, { json })).text();
    const result = await imported(file, { columns: [...main, null, null, ...own], dates: 'day' });
    expect(result).toMatchObject({ added: 0, updated: 0, same: 2, skipped: 0 });
  }
  expect(await everyone()).toEqual(before);
  // The timeline only has that it was added and exported.
  expect((await eventsOf(id)).some(({ details }) => details.import)).toBe(false);
});

test('skips rows that do not fit, and says why', async () => {
  await admin('/auth/api/contact-fields', {
    json: {
      ...{ name: 'level', title: 'Level', type: 'choice' },
      options: [
        { label: 'Start', value: 'a' },
        { label: 'a', value: 'b' },
      ],
    },
  });
  const rows = ['good@example.com,Good,a', 'wrong,Wrong,', ',Nobody,', 'x@example.com,Level,z'];
  const result = await imported(`Email,Name,Level\n${rows.join('\n')}`, {
    columns: ['email', 'firstName', 'field:level'],
  });
  expect(result).toMatchObject({
    ...{ added: 1, skipped: 3 },
    reasons: [
      { problem: 'check-input', field: 'email', count: 1, rows: [3] },
      { problem: 'contact-not-known', field: null, count: 1, rows: [4] },
      { problem: 'field-value', field: 'level', count: 1, rows: [5] },
    ],
  });
  // The value of an option counts before the label of another one.
  expect(sure((await everyone())[0]).fields).toEqual({ level: 'a' });
  const { rows: skipped } = await (await admin(`${imports}/${result.id}/skipped`)).json();
  expect(skipped).toMatchObject([
    { number: 3, who: 'Wrong', value: 'wrong' },
    { number: 4, who: 'Nobody', problem: 'contact-not-known' },
    { number: 5, who: 'Level', value: 'z' },
  ]);
  // They go away after a while, and what happened stays.
  await sql`update contact_imports set finished_at = now() - interval '91 days'`.execute(db);
  await forgetOldImports(db);
  expect((await (await admin(`${imports}/${result.id}/skipped`)).json()).rows).toEqual([]);
  expect((await read(result.id)).result.skipped).toBe(3);
});

test('only adds or only updates', async () => {
  await make({ email: 'old@example.com' });
  const file = 'Email,Name\nold@example.com,Old\nnew@example.com,New';
  const columns = ['email', 'firstName'];
  expect(await imported(file, { columns, mode: 'update' })).toMatchObject({
    ...{ added: 0, updated: 1, skipped: 1, reasons: [{ problem: 'import-not-there' }] },
  });
  expect(await imported(file, { columns, mode: 'add' })).toMatchObject({
    ...{ added: 1, updated: 0, skipped: 1, reasons: [{ problem: 'import-there-already' }] },
  });
});

test('someone who is in the file twice is one person', async () => {
  const file = 'Email,Name\na@example.com,Ada\nA@example.com ,Ada Lovelace';
  expect(await imported(file, { columns: ['email', 'firstName'] })).toMatchObject({
    ...{ added: 1, updated: 1 },
  });
  expect(await everyone()).toMatchObject([{ firstName: 'Ada Lovelace' }]);
});

test('a shared email address adds a possible duplicate, and blocks nothing', async () => {
  for (const externalId of ['1', '2']) {
    await make({ email: 'family@example.com', externalId });
  }
  const file = 'Email\nfamily@example.com';
  // The check counts them in the same way.
  const id = await uploaded(file);
  await check(id, { columns: ['email'] });
  expect((await read(id)).checked).toMatchObject({ added: 1, duplicates: 2 });
  const result = await imported(file, { columns: ['email'] });
  expect(result).toMatchObject({ added: 1, duplicates: 2, skipped: 0 });
});

test('shows which possible duplicates it caused, and what happened with them', async () => {
  const find = async (id: string, send = admin) =>
    (await (await send(`${imports}/${id}/duplicates`)).json()).pairs as Json[];
  const fields = [{ name: 'phone', match: 'exact' }];
  const rule = { fields, action: 'show' };
  expect((await admin('/auth/api/duplicates/rules', { json: rule })).status).toBe(201);
  const ada = await make({ email: 'ada@example.com', phone: '1' });
  for (const n of [2, 3, 4]) {
    await make({ email: `p${n}@example.com`, phone: `${n}` });
  }
  // These two are there already, so they are not because of the import.
  for (const n of [5, 6]) {
    await make({ email: `p${n}@example.com`, phone: '5' });
  }
  const { id, duplicates, added } = await imported(
    'Email,Phone,First name\nnew@example.com,9,New\nadele@example.com,1,Adele\n' +
      'n2@example.com,2,\nn3@example.com,3,\nn4@example.com,4,',
    { columns: ['email', 'phone', 'firstName'] },
  );
  expect({ duplicates, added }).toEqual({ duplicates: 4, added: 5 });
  const pairs = await find(id);
  expect(pairs.map(({ number, state }) => [number, state])).toEqual([
    ...[3, 4, 5, 6].map((number) => [number, 'open']),
  ]);
  const [first, second, third, fourth] = pairs.map(({ contacts }) =>
    contacts.map(({ id }: { id: string }) => id),
  );
  expect(pairs[0]).toMatchObject({
    contacts: [{ id: ada }, { firstName: 'Adele' }],
    reasons: [{ kind: 'rule', fields: [{ name: 'phone', match: 'exact' }] }],
    mayMerge: true,
  });

  const all = await everyone();
  const seen = all.filter(({ id }) => first.includes(id));
  const merged = await admin(`${contacts}/merge`, {
    json: {
      contacts: seen.map(({ id, changedAt }) => ({ id, changedAt })),
      main: { email: ada, firstName: first[1] },
    },
  });
  expect(merged.status, await merged.clone().text()).toBe(200);
  const json = { ids: second, different: true };
  await admin('/auth/api/duplicates/different', { method: 'PUT', json });
  await admin(`${contacts}/${third[1]}`, { method: 'PATCH', json: { phone: '99' } });
  await db.deleteFrom('contacts').where('id', '=', fourth[1]).execute();
  const now = await find(id);
  expect(now.map(({ state }) => state)).toEqual(['merged', 'different', 'changed', 'deleted']);
  expect(now[0].contacts[0].id).toBe(now[0].contacts[1].id);
  expect(now[3]).toMatchObject({ contacts: [{ id: fourth[0] }, null], reasons: [] });
  expect(now.map(({ mayMerge }) => mayMerge)).toEqual([false, true, true, false]);

  // Only who may see both contacts knows that they look the same.
  const limited = await vocator.logInWithRole({ 'contacts.view': 'own', 'contacts.edit': 'own' });
  expect(await find(id, limited)).toEqual([]);
});

test('a large file waits for the command, and goes on where it was', async () => {
  const id = await uploaded(many());
  expect(await read(id)).toMatchObject({ isLarge: true, waiting: false });
  await check(id, { columns: ['email'] });
  expect(await read(id)).toMatchObject({ status: 'checking', waiting: true, done: 0 });
  expect(await work()).toEqual({
    ...{ good: true, log: ['students.csv: checked, and nothing changed yet'] },
  });
  expect(await read(id)).toMatchObject({ status: 'checked', waiting: false });
  await step(id, 'start');
  await importSome(db, tools);
  const count = async () => (await everyone()).length;
  const first = await count();
  expect(first).toBeGreaterThan(0);
  expect(first).toBeLessThan(700);
  // Someone stops the command.
  const stopped = { good: true, log: ['Stopped. The next time goes on from here.'] };
  expect(await work({ signal: AbortSignal.abort() })).toEqual(stopped);
  const { imports: list } = await (await admin(imports)).json();
  expect(list).toMatchObject([{ id, status: 'running', waiting: true, done: first }]);
  // Someone stops the import in Vocator.
  expect((await step(id, 'stop')).status).toBe(200);
  expect((await work()).log).toEqual(['No import was waiting.']);
  expect(await read(id)).toMatchObject({ status: 'stopped', done: first, total: 700 });
  // What is left is little, so that happens right away.
  await step(id, 'start');
  expect(await count()).toBe(700);
  expect(await read(id)).toMatchObject({ status: 'done', result: { added: 700 } });
  expect(await refusal(await step(id, 'start'))).toEqual([409, 'import-changed']);
}, 30_000);

test('of two times the command at the same moment, one does the work', async () => {
  const id = await uploaded(many(900));
  await check(id, { columns: ['email'], background: true });
  const said = (await Promise.all([work(), work({ from: elsewhere })])).map(({ log }) => log[0]);
  expect(said.sort()).toEqual([
    'import:run is busy already, so this one stops.',
    'students.csv: 900 new, 0 updated, 0 skipped',
  ]);
  expect(await everyone()).toHaveLength(900);
  expect(await read(id)).toMatchObject({ status: 'done', result: { added: 900, skipped: 0 } });
}, 30_000);

test('a small import does not wait for a large one', async () => {
  const large = await uploaded(many(900));
  await check(large, { columns: ['email'], background: true });
  await importSome(db, tools);
  expect(await imported('Email\nsmall@example.com', { columns: ['email'] })).toMatchObject({
    added: 1,
  });
  expect(await read(large)).toMatchObject({ status: 'running', done: 300 });
});

test('waits for the command when very many contacts still have to be compared', async () => {
  const id = await uploaded('Email\na@example.com');
  await check(id, { columns: ['email'] });
  await db
    .insertInto('contacts')
    .values(Array.from({ length: 501 }, (_, n) => ({ email: `old${n}@example.com` })))
    .execute();
  await sql`insert into contacts_to_check (contact_id) select id from contacts
    on conflict do nothing`.execute(db);
  await step(id, 'start');
  expect((await read(id)).status).toBe('running');
  sendMail.mockClear();
  expect((await work()).good).toBe(true);
  expect((await read(id)).status).toBe('done');
  expect(sendMail).toHaveBeenCalledOnce();
});

test('forgets a file that nobody comes back for', async () => {
  const id = await uploaded('Email\na@example.com');
  await forgetOldImports(db);
  expect((await read(id)).status).toBe('ready');
  await sql`update contact_imports set worked_at = now() - interval '25 hours'`.execute(db);
  await forgetOldImports(db);
  await removeDeletedFiles(db);
  expect(await refusal(await admin(`${imports}/${id}`))).toEqual([404, 'no-import']);
  expect(await savedFiles()).toEqual([]);
});

test('refuses files and columns that make no sense', async () => {
  expect(await refusal(await upload('PK\0'))).toEqual([400, 'import-not-csv']);
  expect(await refusal(await upload('\n\n'))).toEqual([400, 'import-empty']);
  expect(await refusal(await upload('a,"b'))).toEqual([400, 'import-quote']);
  const id = await uploaded('a,b\nc,d');
  const refused = async (json: object) => (await refusal(await check(id, json)))[1];
  expect(await refused({ columns: ['firstName', null] })).toBe('import-no-person');
  expect(await refused({ columns: ['email', 'email'] })).toBe('import-same-field');
  expect(await refused({ columns: ['email', 'field:gone'] })).toBe('import-field-gone');
  expect(await refused({ columns: ['email'] })).toBe('import-columns');
  expect(await refused({ columns: ['firstName', null], mode: 'update' })).toBeUndefined();
});

test('keeps to the role of who imports', async () => {
  const viewer = await vocator.logInWithRole({ 'contacts.view': 'all' });
  expect((await upload('Email\na@example.com', viewer)).status).toBe(403);
  await admin('/auth/api/contact-fields', {
    json: { name: 'secret', title: 'Secret', type: 'text', sensitive: true },
  });
  const own = await vocator.logInWithRole({ 'contacts.view': 'own', 'contacts.edit': 'own' });
  const other = await vocator.logInWithRole({ 'contacts.view': 'all', 'contacts.edit': 'all' });
  const theirs = await make({ email: 'theirs@example.com' });
  const file = 'Email,Name\ntheirs@example.com,Changed\nmine@example.com,Mine';
  const id = await uploaded(file, own);
  // Another colleague sees that it is there, but cannot go on with it.
  expect(await read(id, other)).toMatchObject({ mayChange: false, lines: 3, sample: [] });
  expect((await other(`${imports}/${id}`, { method: 'DELETE' })).status).toBe(404);
  expect((await check(id, { columns: ['email', null] }, other)).status).toBe(404);
  expect((await check(id, { columns: ['email', 'field:secret'] }, own)).status).toBe(403);

  const result = await imported(file, { columns: ['email', 'firstName'] }, own);
  expect(result).toMatchObject({
    ...{ added: 1, updated: 0, skipped: 1, reasons: [{ problem: 'import-not-yours' }] },
  });
  expect(sure((await everyone()).find(({ id }) => id === theirs)).firstName).toBeNull();
  // They still see who they added.
  const { total } = await (await own(`${contacts}/search`, { json: {} })).json();
  expect(total).toBe(1);
});

test('everyone who may import sees what an import did', async () => {
  for (const [name, sensitive] of Object.entries({ secret: true, code: false })) {
    await admin('/auth/api/contact-fields', {
      json: { name, title: name, type: 'number', sensitive },
    });
  }
  const columns = ['email', 'field:secret', 'field:code'];
  const file = 'Email,Secret,Code\na@example.com,,\nb@example.com,hidden,\nc@example.com,,wrong';
  const { id } = await imported(file, { columns });
  const other = await vocator.logInWithRole({ 'contacts.view': 'all', 'contacts.edit': 'all' });
  const own = await vocator.logInWithRole({ 'contacts.view': 'own', 'contacts.edit': 'own' });
  const viewer = await vocator.logInWithRole({ 'contacts.view': 'all' });

  const { imports: list } = await (await own(imports)).json();
  expect(list).toMatchObject([{ id, userName: 'Admin', status: 'done' }]);
  expect(await read(id, own)).toMatchObject({ result: { added: 1, skipped: 2 } });
  const skipped = async (send: Send) =>
    (await (await send(`${imports}/${id}/skipped`)).json()).rows.map((row: Json) => [
      ...[row.number, row.who, row.value],
    ]);
  expect(await skipped(admin)).toEqual([
    [3, 'b@example.com', 'hidden'],
    [4, 'c@example.com', 'wrong'],
  ]);
  expect(await skipped(other)).toEqual([
    [3, 'b@example.com', null],
    [4, 'c@example.com', 'wrong'],
  ]);
  // These people can be of someone else.
  expect(await skipped(own)).toEqual([
    [3, null, null],
    [4, null, null],
  ]);
  expect((await viewer(`${imports}/${id}`)).status).toBe(403);

  // The timeline only leads to the import for who may open it, and as long as it is there.
  const [contact] = await everyone();
  const from = async (send: Send) => {
    const { events } = await (await send(`${contacts}/${sure(contact).id}/events`)).json();
    return events[0].details.import;
  };
  expect(await from(other)).toEqual({ id, name: 'students.csv' });
  expect(await from(viewer)).toEqual({ name: 'students.csv' });
  await db.deleteFrom('contactImports').execute();
  expect(await from(other)).toEqual({ name: 'students.csv' });
});

test('stops when who started it may not do it any more', async () => {
  const editor = await vocator.logInWithRole({ 'contacts.view': 'all', 'contacts.edit': 'all' });
  const id = await uploaded(many(), editor);
  await check(id, { columns: ['email'], background: true }, editor);
  const { user } = await (await editor('/auth/api/session')).json();
  await db.updateTable('users').set({ active: false }).where('id', '=', user.id).execute();
  const { good, log } = await work();
  expect(good).toBe(false);
  expect(log).toEqual([
    'students.csv: stopped (import-no-access). Until then: 0 new, 0 updated, 0 skipped',
  ]);
  expect(await read(id)).toMatchObject({ status: 'stopped', problem: 'import-no-access' });
  expect(await everyone()).toEqual([]);
});

test('one row that goes wrong does not stop the others', async () => {
  const silent = vi.spyOn(console, 'error').mockImplementation(() => {});
  await sql`
    create function no_bad_people() returns trigger language plpgsql as $$
    begin raise exception 'bad'; end $$`.execute(db);
  await sql`
    create trigger no_bad_people before insert on contacts for each row
    when (new.first_name = 'Bad') execute function no_bad_people()`.execute(db);
  const id = await uploaded('Email,Name\na@example.com,A\nb@example.com,Bad\nc@example.com,C');
  await check(id, { columns: ['email', 'firstName'] });
  await step(id, 'start');
  await sql`drop function no_bad_people cascade`.execute(db);
  silent.mockRestore();
  expect((await read(id)).result).toMatchObject({
    ...{ added: 2, skipped: 1, reasons: [{ problem: 'import-failed', rows: [3] }] },
  });
});

test('reads a file in pieces, whatever its letters are', async () => {
  const rows = [
    ['Naam', 'Plaats'],
    ['Zoë', 'Łódź'],
    ['a\nb', '😀'],
    ...Array.from({ length: 60 }, (_, n) => [`É${n}`, 'Ede']),
  ];
  const text = rows.map((row) => row.map((cell) => `"${cell}"`).join(';')).join('\n');
  const sample = rows.slice(0, 6);
  const utf16 = Buffer.from(`\ufeff${text}`, 'utf16le');
  for (const file of [text, `\ufeff${text}`, utf16, Buffer.from(utf16).swap16()]) {
    for (const size of [101, 10_000]) {
      const response = await upload(file, admin, size);
      expect(response.status, await response.clone().text()).toBe(201);
      const { id } = await response.json();
      expect(await read(id)).toMatchObject({ status: 'ready', lines: 63, columns: 2, sample });
    }
  }
  const id = await uploaded(Buffer.from('Naam;Plaats\nZoë;Café', 'latin1'));
  expect((await read(id)).sample[1]).toEqual(['Zoë', 'Café']);
});

test('takes each piece of a file once, and in order', async () => {
  const file = Buffer.from('Email\na@example.com');
  const begun = await admin(imports, { json: { name: 'a.csv', size: file.length } });
  const { id } = await begun.json();
  const changed = [409, 'import-changed'];
  expect((await sendPiece(id, 0, file.subarray(0, 9))).status).toBe(200);
  expect(await read(id)).toMatchObject({ status: 'uploading', received: 9, size: file.length });
  expect(await refusal(await sendPiece(id, 0, file.subarray(0, 9)))).toEqual(changed);
  expect(await refusal(await sendPiece(id, 9, file))).toEqual(changed);
  expect(await refusal(await check(id, { columns: ['email'] }))).toEqual(changed);
  const other = await vocator.logInWithRole({ 'contacts.view': 'all', 'contacts.edit': 'all' });
  expect((await sendPiece(id, 9, file.subarray(9), other)).status).toBe(404);
  expect((await sendPiece(id, 9, file.subarray(9))).status).toBe(200);
  expect(await refusal(await sendPiece(id, file.length, file))).toEqual(changed);
  const large = await admin(imports, { json: { name: 'a.csv', size: 11 * 1024 ** 3 } });
  expect(await refusal(large)).toEqual([413, 'import-too-large']);
});

test('tells who started a large import once that it is done', async () => {
  const news = async () =>
    (await (await admin(`${imports}/news`, { method: 'POST' })).json()) as {
      imports: object[];
      working: boolean;
    };
  sendMail.mockClear();
  const id = await uploaded(`${many()}\nwrong`);
  expect((await check(id, { columns: ['email'], background: true })).status).toBe(200);
  expect(await news()).toEqual({ imports: [], working: true });
  expect((await work()).log).toEqual(['students.csv: 700 new, 0 updated, 1 skipped']);
  await work();
  expect(sendMail).toHaveBeenCalledOnce();
  expect(sure(sendMail.mock.calls[0])[0].subject).toContain('students.csv');
  expect(sure(sendMail.mock.calls[0])[0].text).toContain(`/auth/contacts/import/${id}`);
  expect(await news()).toMatchObject({ imports: [{ id, status: 'done' }], working: false });
  expect((await news()).imports).toEqual([]);

  const { result, lines, workedMs, startedAt } = await read(id);
  expect(result).toMatchObject({ added: 700, skipped: 1 });
  expect({ lines, isTimed: workedMs > 0 && startedAt !== null }).toEqual({
    lines: 701,
    isTimed: true,
  });
  // The file is gone, and the report stays until someone deletes it.
  expect(await savedFiles()).toEqual([]);
  const other = await vocator.logInWithRole({ 'contacts.view': 'all', 'contacts.edit': 'all' });
  expect((await other(`${imports}/${id}`, { method: 'DELETE' })).status).toBe(404);
  expect((await admin(`${imports}/${id}`, { method: 'DELETE' })).status).toBe(200);
  expect(await everyone()).toHaveLength(700);

  // Someone who waited for a few rows needs no email.
  await imported('Email\na@example.com', { columns: ['email'] });
  await work();
  expect(sendMail).toHaveBeenCalledOnce();
}, 30_000);

test('says nothing to someone who stops it, and stops by itself after many failures', async () => {
  const id = await uploaded(many());
  await check(id, { columns: ['email'], background: true });
  await step(id, 'stop');
  const seen = () =>
    db.selectFrom('contactImports').select(['seen', 'told']).where('id', '=', id).execute();
  expect(await seen()).toEqual([{ seen: true, told: true }]);

  await step(id, 'start');
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const folder = join(filesDir(), 'imports');
  await rename(folder, `${folder}-away`);
  try {
    for (let n = 0; n < 5; n++) {
      expect(await importSome(db, tools)).toEqual({ id, failed: true });
    }
    expect(await importSome(db, tools)).toBeUndefined();
  } finally {
    await rename(`${folder}-away`, folder);
    log.mockRestore();
  }
  expect(await seen()).toEqual([{ seen: false, told: false }]);
  expect(await db.selectFrom('contactImports').select('problem').execute()).toEqual([
    { problem: 'import-failed' },
  ]);
});

test('a skipped row leads to its contact', async () => {
  const old = await make({ email: 'old@example.com' });
  const { id } = await imported('Email\nold@example.com', { columns: ['email'], mode: 'add' });
  const { rows } = await (await admin(`${imports}/${id}/skipped`)).json();
  expect(rows).toMatchObject([{ number: 2, who: 'old@example.com', contactId: old }]);
});

const segments = '/auth/api/segments';
async function makeSegment(rules?: object) {
  const response = await admin(segments, { json: { name: 'Newsletter', rules } });
  expect(response.status, await response.clone().text()).toBe(201);
  return (await response.json()).id as string;
}
const membersOf = async (id: string) =>
  (
    await db
      .selectFrom('segmentMembers')
      .innerJoin('contacts', 'contacts.id', 'contactId')
      .select('email')
      .where('segmentId', '=', id)
      .orderBy('email')
      .execute()
  ).map(({ email }) => email);

test('everyone who is not skipped joins the segment, except who was taken out by hand', async () => {
  const [same, out] = [
    await make({ email: 'same@example.com' }),
    await make({ email: 'out@example.com' }),
  ];
  // Nobody in the file fits its rules.
  const segmentId = await makeSegment({
    match: 'all',
    rules: [{ on: 'contact:first_name', is: 'filled' }],
  });
  const byHand = { json: { contactId: out, choice: 'out' } };
  expect((await admin(`${segments}/${segmentId}/by-hand`, byHand)).status).toBe(200);

  const file = 'Email;Phone\nsame@example.com;\nout@example.com;\nnew@example.com;030\nwrong;';
  const id = await uploaded(file);
  await check(id, { columns: ['email', 'phone'], segmentId });
  const before = await read(id);
  expect(before).toMatchObject({ segment: { id: segmentId, name: 'Newsletter' } });
  expect(before.checked).not.toHaveProperty('joined');
  expect(await membersOf(segmentId)).toEqual([]);
  await step(id, 'start');
  expect((await read(id)).result).toMatchObject({ added: 1, same: 2, skipped: 1, joined: 2 });
  const joined = ['new@example.com', 'same@example.com'];
  expect(await membersOf(segmentId)).toEqual(joined);
  expect(await (await admin(`${segments}/${segmentId}`)).json()).toMatchObject({
    ...{ people: 2, withEmail: 2, withPhone: 1 },
  });

  // It was the import, and who did not change is not in the list of imported contacts.
  const [event] = await eventsOf(same);
  expect(event).toMatchObject({
    ...{ kind: 'segment.joined', userName: null },
    details: { segment: 'Newsletter', cause: 'import', import: { id, name: 'students.csv' } },
  });
  const viewer = await vocator.logInWithRole({ 'contacts.view': 'all', 'segments.view': 'all' });
  const { events } = await (await viewer(`${contacts}/${same}/events`)).json();
  expect(events[0].details.import).toEqual({ name: 'students.csv' });
  const list = await admin(`${contacts}/search`, { json: { import: { id } } });
  expect((await list.json()).total).toBe(1);

  // The rules do not take them out again, and a second time nobody joins.
  for await (const _ of updateAll(db, new Map(), 'UTC')) {
    // Only until it is done.
  }
  expect(await membersOf(segmentId)).toEqual(joined);
  const again = await uploaded(file);
  await check(again, { columns: ['email', 'phone'], segmentId });
  await step(again, 'start');
  expect((await read(again)).result.joined).toBe(0);
});

test('a large import is one line in the graph of the segment', async () => {
  const segmentId = await makeSegment();
  const id = await uploaded(many());
  await check(id, { columns: ['email'], segmentId, background: true });
  expect((await work()).good).toBe(true);
  expect((await read(id)).result).toMatchObject({ added: 700, joined: 700 });
  expect(await membersOf(segmentId)).toHaveLength(700);
  expect(
    await db.selectFrom('segmentCounts').select(['people', 'joined', 'left']).execute(),
  ).toEqual([{ people: 700, joined: 700, left: 0 }]);
}, 30_000);

test('only who may change a segment can add people to it, and a deleted one stops the import', async () => {
  const segmentId = await makeSegment();
  const role = { 'contacts.view': 'all', 'contacts.edit': 'all' } as const;
  const editor = await vocator.logInWithRole({ ...role, 'segments.view': 'all' });
  const refused = await uploaded(many(), editor);
  const wanted = { columns: ['email'], segmentId, background: true };
  expect((await check(refused, wanted, editor)).status).toBe(403);

  const id = await uploaded(many());
  expect((await check(id, wanted)).status).toBe(200);
  // Someone who may not see segments does not see its name.
  const other = await vocator.logInWithRole(role);
  expect((await read(id, other)).segment).toBeNull();
  await admin(`${segments}/${segmentId}`, { method: 'DELETE' });
  expect((await work()).good).toBe(false);
  expect(await read(id)).toMatchObject({ status: 'stopped', problem: 'no-segment', segment: null });
  expect(await everyone()).toEqual([]);
  expect(await refusal(await check(id, wanted))).toEqual([404, 'no-segment']);
  // Without a segment it goes on.
  expect((await check(id, { ...wanted, segmentId: null })).status).toBe(200);
  await work();
  expect(await everyone()).toHaveLength(700);
}, 30_000);

test('nobody without that permission adds people to a segment about a sensitive field', async () => {
  const field = { name: 'secret', title: 'Secret', type: 'text', sensitive: true };
  expect((await admin('/auth/api/contact-fields', { json: field })).ok).toBe(true);
  const rules = { match: 'all', rules: [{ on: 'contact:secret', is: 'filled' }] };
  const segmentId = await makeSegment(rules);
  const editor = await vocator.logInWithRole({
    ...{ 'contacts.view': 'all', 'contacts.edit': 'all' },
    ...{ 'segments.view': 'all', 'segments.edit': 'all' },
  });
  const id = await uploaded('Email\na@example.com', editor);
  expect((await check(id, { columns: ['email'], segmentId }, editor)).status).toBe(403);
});

test('an import unsubscribes and blocks people, and never undoes that', async () => {
  const known = await make({ email: 'known@example.com' });
  const file = [
    'Email,Unsubscribed,Why,Blocked',
    'day@example.com,2026-02-03,Too busy,',
    'known@example.com,ja,,',
    'none@example.com,no,,nee',
    'reason@example.com,,Moved away,',
    'stop@example.com,,,x',
    'odd@example.com,maybe,,',
    'later@example.com,2999-01-01,,',
  ].join('\n');
  const json = { columns: ['email', 'unsubscribed', 'unsubscribedReason', 'blocked'] };
  const { id, updated, same, skipped, reasons } = await imported(file, json);
  expect([updated, same, skipped]).toEqual([1, 0, 2]);
  expect(reasons).toEqual([
    { problem: 'import-since', field: 'unsubscribed', count: 2, rows: [7, 8] },
  ]);
  const found = new Map((await everyone()).map((one) => [one.email, one]));
  expect(found.get('day@example.com')).toMatchObject({
    unsubscribedAt: new Date('2026-02-03'),
    unsubscribedReason: 'Too busy',
    blockedAt: null,
  });
  expect(found.get('none@example.com')).toMatchObject({ unsubscribedAt: null, blockedAt: null });
  expect(sure(found.get('reason@example.com')).unsubscribedAt).toBeInstanceOf(Date);
  expect(sure(found.get('stop@example.com')).blockedAt).toBeInstanceOf(Date);
  expect((await eventsOf(known))[0]).toMatchObject({
    ...{ kind: 'contact.unsubscribed', details: { import: { id, name: 'students.csv' } } },
  });

  const again = 'Email,Unsubscribed\nknown@example.com,no';
  expect(await imported(again, { columns: ['email', 'unsubscribed'] })).toMatchObject({ same: 1 });
  const kept = (await everyone()).find(({ email }) => email === 'known@example.com');
  expect(sure(kept).unsubscribedAt).toBeInstanceOf(Date);
});
