import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;

beforeAll(async () => {
  vocator = await startVocator({ db, env: { TIME_ZONE: 'Europe/Amsterdam' } });
  admin = await vocator.logInAsAdmin();
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

beforeEach(async () => {
  for (const table of ['contacts', 'segments', 'contactFields', 'tags', 'activity'] as const) {
    await db.deleteFrom(table).execute();
  }
});

const address = '/auth/api/contacts';

async function answer(response: Response | Promise<Response>) {
  const { ok, status } = await response;
  const body = await (await response).json();
  if (!ok) {
    throw new Error(`${status} ${body.code}`);
  }
  return body;
}
const refusal = async (response: Promise<Response>) => {
  const { status } = await response;
  return [status, (await (await response).json()).code];
};
const contact = async (json: object): Promise<string> =>
  (await answer(admin(address, { json }))).id;
const field = async (json: object) => answer(admin('/auth/api/contact-fields', { json }));
const columns = (...ids: string[]) => ids.map((id) => ({ id, title: id }));
const send = (json: object, by = admin) =>
  by(`${address}/export`, { json: { target: {}, columns: columns('firstName'), ...json } });

/** The lines of the file, without the sign that says it is UTF-8. */
async function lines(json: object, by = admin) {
  const response = await send(json, by);
  expect(response.status).toBe(200);
  const bytes = Buffer.from(await response.arrayBuffer());
  expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  const all = bytes.toString().slice(1).split('\r\n');
  expect(all.pop()).toBe('');
  return all;
}
const newest = async (id: string) =>
  (await answer(admin(`${address}/${id}/events`))).events[0] as Record<string, Json>;

test('puts the chosen columns in a file, in the order of the list', async () => {
  const id = await contact({
    ...{ email: 'zoe@example.com', firstName: 'Zoë "Zo"', lastName: 'de Wit, Smit' },
    ...{ phone: '+31 6 12345678', externalId: '007', addTags: ['Student', 'Fair'] },
  });
  await contact({ email: 'anna@example.com', firstName: 'Anna' });
  const at = new Date('2026-07-01T10:00:00.123Z');
  await db.updateTable('contacts').set({ activeAt: at }).where('id', '=', id).execute();
  const wanted = columns(
    ...['vocatorId', 'firstName', 'lastName', 'email', 'phone', 'externalId'],
    ...['tags', 'owner', 'activity'],
  );
  sure(wanted[0]).title = 'Vocator ID';
  const file = await lines({ columns: wanted, order: { sort: 'name', down: true } });
  expect(file).toHaveLength(3);
  expect(file[0]).toMatch(/^"Vocator ID","firstName",/);
  expect(file[1]).toBe(
    `"${id}","Zoë ""Zo""","de Wit, Smit","zoe@example.com","+31 6 12345678","007","Fair; Student","","2026-07-01T12:00:00+02:00"`,
  );
  expect(file[2]).toMatch(/,"Anna","","anna@example.com","","","","",""$/);
});

test('a spreadsheet never runs what someone filled in', async () => {
  const texts = ['=1+1', '@SUM(A1)', '-2+cmd|x', '+31 (0)6-12.34', '-5', 'a=b', "'quote"];
  for (const [index, firstName] of texts.entries()) {
    await contact({ externalId: String(index), firstName });
  }
  const order = { sort: 'added', down: false };
  const title = '=HYPERLINK("x")';
  const file = await lines({ order, columns: [{ id: 'firstName', title }] });
  expect(file).toEqual([
    ...[`"'=HYPERLINK(""x"")"`, `"'=1+1"`, `"'@SUM(A1)"`, `"'-2+cmd|x"`],
    ...['"+31 (0)6-12.34"', '"-5"', '"a=b"', `"'quote"`],
  ]);
});

test('writes custom fields so that an import can read them', async () => {
  const options = [
    { label: 'Netherlands', value: 'NL' },
    { label: 'Bonaire, Saba', value: 'BQ' },
  ];
  await field({ title: 'Country', name: 'country', type: 'choice', options });
  await field({ title: 'Lived in', name: 'lived', type: 'choices', options });
  await field({ title: 'Member', name: 'member', type: 'yes-no' });
  await field({ title: 'Balance', name: 'balance', type: 'number' });
  await field({ title: 'Visit', name: 'visit', type: 'date-time' });
  await field({ title: 'Born', name: 'born', type: 'date' });
  const fields = {
    ...{ country: 'NL', lived: ['NL', 'BQ'], member: true, balance: -0.0000001 },
    ...{ visit: '2026-12-31T19:00:00Z', born: '1990-02-03' },
  };
  await contact({ externalId: '1', fields });
  await contact({ externalId: '2', fields: { member: false, balance: 1e21 } });
  const names = ['country', 'lived', 'member', 'balance', 'visit', 'born'];
  const wanted = columns(...names.map((name) => `field:${name}`));
  const [, second, first] = await lines({
    ...{ yes: 'Ja', no: 'Nee' },
    columns: [...wanted, { id: 'field:lived', title: 'Code', value: true }],
  });
  expect(first).toBe(
    '"Netherlands","Netherlands; Bonaire, Saba","Ja","-0.0000001","2026-12-31T20:00:00+01:00","1990-02-03","NL; BQ"',
  );
  expect(second).toBe('"","","Nee","1000000000000000000000","","",""');
});

test('only has the contacts that someone chose', async () => {
  const anna = await contact({ externalId: '1', firstName: 'Anna' });
  await contact({ externalId: '2', firstName: 'Ben' });
  await db.insertInto('contacts').values({ firstName: 'Visitor' }).execute();
  expect(await lines({})).toHaveLength(3);
  expect(await lines({ target: { anonymous: true } })).toHaveLength(4);
  expect(await lines({ target: { ids: [anna] } })).toEqual(['"firstName"', '"Anna"']);
  expect(await lines({ target: { query: 'ben' } })).toEqual(['"firstName"', '"Ben"']);
  const rules = { match: 'all', rules: [{ on: 'contact:first_name', is: 'starts', value: 'an' }] };
  expect(await lines({ target: { rules } })).toEqual(['"firstName"', '"Anna"']);
  expect(await refusal(send({ target: { query: 'nobody' } }))).toEqual([404, 'no-contact']);
});

test('says it in the timeline of everyone in the file, and in the activity log', async () => {
  const ids = [await contact({ externalId: '1' }), await contact({ externalId: '2' })];
  const other = await contact({ externalId: '3' });
  await lines({ target: { ids } });
  for (const id of ids) {
    expect(await newest(id)).toMatchObject({
      ...{ kind: 'contact.exported', userName: 'Admin', details: { exported: 2 } },
    });
  }
  expect((await newest(other)).kind).toBe('contact.added');
  const { entries } = await answer(admin('/auth/api/activity'));
  expect(entries[0]).toMatchObject({ kind: 'contact.exported', details: { contacts: 2 } });
});

test('a large file has everyone once, in the right order', async () => {
  const values = Array.from({ length: 1201 }, (_, n) => ({ externalId: `n${n}` }));
  await db.insertInto('contacts').values(values).execute();
  const order = { sort: 'added', down: false };
  const file = await lines({ order, columns: columns('externalId') });
  expect(file.slice(1)).toEqual(values.map(({ externalId }) => `"${externalId}"`));
});

test('asks for the password again after a while', async () => {
  await contact({ externalId: '1' });
  const colleague = await vocator.logInWithRole({
    'contacts.view': 'all',
    'contacts.export': 'all',
  });
  const { id } = (await answer(colleague('/auth/api/session'))).user;
  const long = new Date(Date.now() - 16 * 60 * 1000);
  await db
    .updateTable('userSessions')
    .set({ confirmedAt: long })
    .where('userId', '=', id)
    .execute();
  expect(await refusal(send({}, colleague))).toEqual([403, 'confirm-password']);
});

test('nobody exports more than their role allows', async () => {
  const views = await vocator.logInWithRole({ 'contacts.view': 'all', 'contacts.edit': 'all' });
  const mine = await vocator.logInWithRole({ 'contacts.view': 'all', 'contacts.export': 'own' });
  const ownerId = (await answer(mine('/auth/api/session'))).user.id;
  await db
    .insertInto('contacts')
    .values([
      { externalId: '1', firstName: 'Mine', ownerId },
      { externalId: '2', firstName: 'Other' },
    ])
    .execute();
  expect((await send({}, views)).status).toBe(403);
  expect(await lines({}, mine)).toEqual(['"firstName"', '"Mine"']);
  const count = { target: {}, kind: 'export' };
  expect(await answer(mine(`${address}/bulk/count`, { json: count }))).toEqual({ total: 1 });
});

test('sensitive fields need their own permission', async () => {
  await field({ title: 'Diet', name: 'diet', type: 'text', sensitive: true });
  await contact({ externalId: '1', fields: { diet: 'Nuts' } });
  const wanted = { columns: columns('field:diet') };
  const role = { 'contacts.view': 'all', 'contacts.export': 'all' } as const;
  expect((await send(wanted, await vocator.logInWithRole(role))).status).toBe(403);
  const sees = await vocator.logInWithRole({ ...role, 'contacts.sensitive': 'all' });
  expect(await lines(wanted, sees)).toEqual(['"field:diet"', '"Nuts"']);
});

test('refuses a column or a format that is not there', async () => {
  await contact({ externalId: '1' });
  expect(await refusal(send({ columns: columns('field:gone') }))).toEqual([400, 'no-field']);
  expect(await refusal(send({ columns: columns('constructor') }))).toEqual([400, 'no-field']);
  expect(await refusal(send({ columns: [] }))).toEqual([400, 'check-input']);
  expect(await refusal(send({ format: 'shop:gone' }))).toEqual([404, 'no-format']);
});

test('stops when someone cancels the download', async () => {
  const errors = vi.spyOn(console, 'error');
  await field({ title: 'Story', name: 'story', type: 'long-text' });
  // Much more than what fits between Vocator and a browser that stopped reading.
  const fields = JSON.stringify({ story: 'x'.repeat(10_000) });
  const values = Array.from({ length: 4000 }, (_, n) => ({ externalId: `${n}`, fields }));
  await db.insertInto('contacts').values(values).execute();
  const response = await send({ columns: columns('field:story') });
  const reader = sure(response.body).getReader();
  await reader.read();
  await reader.cancel();
  const said = async () => {
    const { count } = await db
      .selectFrom('contactEvents')
      .select((row) => row.fn.countAll<string>().as('count'))
      .where('kind', '=', 'contact.exported')
      .executeTakeFirstOrThrow();
    return Number(count);
  };
  // The timelines of the rest say nothing.
  await new Promise((resolve) => setTimeout(resolve, 300));
  const now = await said();
  expect(now).toBeLessThan(4000);
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(await said()).toBe(now);
  expect(errors).not.toHaveBeenCalled();
  errors.mockRestore();
});

test('has who unsubscribed or is blocked, so an import can read it again', async () => {
  const id = await contact({ email: 'stopped@example.com' });
  const at = new Date('2026-03-01T10:00:00Z');
  await db
    .updateTable('contacts')
    .set({ unsubscribedAt: at, unsubscribedReason: 'Too many', blockedAt: at })
    .where('id', '=', id)
    .execute();
  const file = await lines({
    target: { ids: [id] },
    columns: columns('unsubscribed', 'unsubscribedReason', 'blocked', 'blockedReason'),
  });
  expect(file[1]).toMatch(
    /^"2026-03-01T1\d:00:00[^"]*","Too many","2026-03-01T1\d:00:00[^"]*",""$/,
  );
});
