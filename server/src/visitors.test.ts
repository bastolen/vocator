import { sql } from 'kysely';
import { afterAll, beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { formAfter, formTexts, type FormBlock, type FormContent } from './form-content.ts';
import { createVisits } from './form-visits.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, testSecret } from './testing.ts';
import { withVisitor } from './visitors.ts';

const { db, drop } = await createTestDatabase();
afterAll(drop);
beforeEach(async () => {
  await db.deleteFrom('contacts').execute();
  await db.deleteFrom('forms').execute();
});

const newCode = () => crypto.randomUUID().replaceAll('-', '');
const agent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/143.0.0.0';

const start = async () => {
  const vocator = await startVocator({
    db,
    env: { TRACKING: 'on', TRACKING_WEBSITES: 'example.com, example.org' },
  });
  onTestFinished(vocator.stop);
  const tell = async (message: object, headers = {}) => {
    const response = await fetch(`${vocator.publicUrl}/vo.js`, {
      method: 'POST',
      body: JSON.stringify(message),
      headers: { 'User-Agent': agent, Origin: 'https://example.com', ...headers },
    });
    expect(response.ok).toBe(true);
    return response;
  };
  const view = (visitor: string, address = '/', code?: string) =>
    tell({ type: 'view', address, title: 'A page', visitor, agreed: true, code });
  /** Sends a form as the script does. */
  const send = async (id: string, answers: Record<string, string>) => {
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now - 60_000);
    const { token } = createVisits(testSecret).open(id);
    clock.mockRestore();
    const response = await fetch(`${vocator.publicUrl}/e/forms/${id}`, {
      method: 'POST',
      body: new URLSearchParams({ _token: token, ...answers }),
      headers: { 'Vocator-Form': 'script' },
    });
    expect(response.status, await response.text()).toBe(200);
  };
  return { ...vocator, tell, view, send };
};

async function addForm() {
  const question = (name: string) =>
    ({
      id: name,
      type: name === 'email' ? 'email' : 'text',
      name,
      title: name,
      field: name,
    }) as const;
  const consent = { id: 'news', type: 'consent', name: 'news', title: 'News', marketing: true };
  const content = {
    ...{ format: 1, texts: formTexts.en, after: formAfter.en },
    blocks: [question('email'), question('first_name'), consent] as unknown as FormBlock[],
  } as FormContent;
  const { id } = await db
    .insertInto('forms')
    .values({
      ...{ name: 'Contact', draft: content, published: content, revision: 'a' },
      ...{ publishedRevision: 'a', publishedAt: new Date(), createdBy: null, changedBy: null },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}
async function addContact(email: string) {
  const { id } = await db
    .insertInto('contacts')
    .values({ email, firstName: 'Anna' })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}
/** The code in a link of an email to this contact. */
async function clickOf(contactId: string) {
  const { id: sentId } = await db
    .insertInto('sentEmails')
    .values({
      ...{ contactId, name: 'News', address: 'x@example.com', status: 'sent', endedAt: new Date() },
      ...{ code: newCode(), source: '{"type":"user"}' },
    } as never)
    .returning('id')
    .executeTakeFirstOrThrow();
  const address = await withVisitor(db, 'https://example.com/', { contactId, sentId });
  return sure(new URL(address).searchParams.get('vo'));
}
const contactOf = async (address: string) =>
  db.selectFrom('contacts').selectAll().where('email', '=', address).executeTakeFirstOrThrow();
const countContacts = async () => (await db.selectFrom('contacts').select('id').execute()).length;
const visitsOf = async (contactId: string) =>
  (
    await db
      .selectFrom('websiteVisitPages')
      .innerJoin('websiteVisits', 'websiteVisits.id', 'visitId')
      .select('address')
      .where('contactId', '=', contactId)
      .orderBy('at')
      .execute()
  ).map(({ address }) => address);
const eventsOf = (contactId: string) =>
  db
    .selectFrom('contactEvents')
    .select(['kind', 'details'])
    .where('contactId', '=', contactId)
    .orderBy('at')
    .execute();

test('a form with an email address gives the earlier visits to the contact', async () => {
  const { view, send, logInAsAdmin } = await start();
  const visitor = newCode();
  await view(visitor, '/before');
  const { id: anonymous } = await db.selectFrom('contacts').select('id').executeTakeFirstOrThrow();
  await send(await addForm(), { email: 'anna@example.com', _visitor: visitor });
  const anna = await contactOf('anna@example.com');
  expect(await countContacts()).toBe(1);
  await view(visitor, '/after');
  expect(await visitsOf(anna.id)).toEqual(['/before', '/after']);
  const events = await eventsOf(anna.id);
  // She was added once, by the form.
  expect(events.filter(({ kind }) => kind === 'contact.added')).toHaveLength(1);
  expect(events.at(-1)).toMatchObject({
    kind: 'visitor.recognized',
    details: { website: 'example.com', form: { name: 'Contact' } },
  });
  // The old address of the anonymous contact still leads somewhere.
  const admin = await logInAsAdmin();
  expect((await admin(`/auth/api/contacts/${anonymous}/events`)).status).toBe(200);
});

test('a form without email address belongs to who the browser belongs to, and changes only an anonymous one', async () => {
  const { view, send } = await start();
  const form = await addForm();
  const visitor = newCode();
  await view(visitor);
  await send(form, { first_name: 'Jan', _visitor: visitor });
  const [entry] = await db.selectFrom('formEntries').select('contactId').execute();
  const anonymous = sure(entry?.contactId);
  expect((await eventsOf(anonymous)).at(-1)).toMatchObject({
    kind: 'form.sent',
    details: { byBrowser: true, main: { firstName: [null, 'Jan'] } },
  });

  await send(form, { email: 'anna@example.com', first_name: 'Anna', _visitor: visitor });
  await db
    .updateTable('contacts')
    .set({ unsubscribedAt: new Date() })
    .where('email', '=', 'anna@example.com')
    .execute();
  await send(form, { first_name: 'Jan', news: 'yes', _visitor: visitor });
  const anna = await contactOf('anna@example.com');
  expect([anna.firstName, anna.unsubscribedAt !== null]).toEqual(['Anna', true]);
  const entries = await db.selectFrom('formEntries').select('contactId').execute();
  expect(entries.map(({ contactId }) => contactId)).toEqual([anna.id, anna.id, anna.id]);
});

test('without permission every entry has a new anonymous contact', async () => {
  const { view, tell, send } = await start();
  const form = await addForm();
  const visitor = newCode();
  // Vocator never saw this one.
  await send(form, { first_name: 'Jan', _visitor: newCode() });
  await view(visitor);
  await tell({ type: 'withdraw', visitor });
  await send(form, { first_name: 'Jan', _visitor: visitor });
  const entries = await db
    .selectFrom('formEntries')
    .innerJoin('contacts', 'contacts.id', 'contactId')
    .select(['contactId', 'known'])
    .execute();
  expect(entries).toMatchObject([{ known: false }, { known: false }]);
  expect(new Set(entries.map(({ contactId }) => contactId)).size).toBe(2);
  // The visitor who withdrew has a contact of their own.
  expect(await countContacts()).toBe(3);
});

test('two people on one browser keep their own visits', async () => {
  const { view, send } = await start();
  const form = await addForm();
  const visitor = newCode();
  await view(visitor, '/anna');
  await send(form, { email: 'anna@example.com', _visitor: visitor });
  await send(form, { email: 'ben@example.com', _visitor: visitor });
  await view(visitor, '/ben');
  const [anna, ben] = [await contactOf('anna@example.com'), await contactOf('ben@example.com')];
  expect(await visitsOf(anna.id)).toEqual(['/anna']);
  expect(await visitsOf(ben.id)).toEqual(['/ben']);
});

test('a link in an email says who came, once', async () => {
  const { view, logInAsAdmin } = await start();
  const anna = await addContact('anna@example.com');
  const code = await clickOf(anna);
  // A new browser, so there is never an anonymous contact.
  await view(newCode(), '/offer', code);
  expect(await countContacts()).toBe(1);
  const admin = await logInAsAdmin();
  const { events } = await (await admin(`/auth/api/contacts/${anna}/events`)).json();
  const [visit] = events.filter(({ kind }: { kind: string }) => kind === 'visitor.visited');
  expect(visit.visit).toMatchObject({ email: { name: 'News' }, pages: [{ address: '/offer' }] });
  expect(events.map(({ kind }: { kind: string }) => kind)).toContain('visitor.recognized');
  // Someone else who gets the same address.
  await view(newCode(), '/offer', code);
  expect(await countContacts()).toBe(2);
});

test('a link gives an anonymous contact to the contact, but never takes a browser away', async () => {
  const { view } = await start();
  const [anna, ben] = [await addContact('anna@example.com'), await addContact('ben@example.com')];
  const visitor = newCode();
  await view(visitor, '/before');
  await view(visitor, '/anna', await clickOf(anna));
  expect(await countContacts()).toBe(2);
  // Ben forwarded his email to Anna.
  await view(visitor, '/forwarded', await clickOf(ben));
  expect(await visitsOf(anna)).toEqual(['/before', '/anna', '/forwarded']);
  expect(await visitsOf(ben)).toEqual([]);
  expect(await eventsOf(ben)).toEqual([]);
});

test('a link works for an hour', async () => {
  const { view } = await start();
  const code = await clickOf(await addContact('anna@example.com'));
  await db
    .updateTable('visitorCodes')
    .set({ expiresAt: sql<Date>`now() - interval '1 second'` })
    .execute();
  await view(newCode(), '/', code);
  expect(await countContacts()).toBe(2);
});

/** What the script does at a link to another website. */
const linkCode = () => 'c'.repeat(12) + newCode().slice(0, 20);
const browsersOf = async (contactId: string) =>
  (
    await db
      .selectFrom('websiteBrowsers')
      .select('website')
      .where('contactId', '=', contactId)
      .orderBy('createdAt')
      .execute()
  ).map(({ website }) => website);
const shop = { Origin: 'https://example.org' };

test('stays the same visitor on another website, and becomes known on both', async () => {
  const { tell, send } = await start();
  const [here, there, code] = [newCode(), newCode(), linkCode()];
  const view = (visitor: string, address: string, more = {}, headers = {}) =>
    tell({ type: 'view', address, title: '', visitor, agreed: true, ...more }, headers);
  await view(here, '/a');
  await tell({ type: 'leave', visitor: here, code });
  await view(there, '/b', { code }, shop);
  expect(await countContacts()).toBe(1);
  const { id } = await db.selectFrom('contacts').select('id').executeTakeFirstOrThrow();
  expect(await browsersOf(id)).toEqual(['example.com', 'example.org']);
  expect((await eventsOf(id)).find(({ kind }) => kind === 'visitor.recognized')).toMatchObject({
    details: { website: 'example.org', from: 'example.com' },
  });
  // It works once.
  await view(newCode(), '/c', { code }, shop);
  expect(await countContacts()).toBe(2);
  await send(await addForm(), { email: 'anna@example.com', _visitor: there });
  const anna = await contactOf('anna@example.com');
  expect(await visitsOf(anna.id)).toEqual(['/a', '/b']);
});

test('a link to a website that knows someone tells who the visitor was before', async () => {
  const { tell, send } = await start();
  const [here, there, code] = [newCode(), newCode(), linkCode()];
  const view = (visitor: string, address: string, more = {}, headers = {}) =>
    tell({ type: 'view', address, title: '', visitor, agreed: true, ...more }, headers);
  await view(there, '/b', {}, shop);
  await send(await addForm(), { email: 'anna@example.com', _visitor: there });
  await view(here, '/a');
  await tell({ type: 'leave', visitor: here, code });
  await view(there, '/c', { code }, shop);
  const anna = await contactOf('anna@example.com');
  expect(await visitsOf(anna.id)).toEqual(['/b', '/a', '/c']);
  expect(await countContacts()).toBe(1);
});

test('only a landing page hears whether someone agreed elsewhere', async () => {
  const { tell, publicUrl } = await start();
  const [visitor, code] = [newCode(), linkCode()];
  await tell({ type: 'view', address: '/', title: '', visitor, agreed: true });
  await tell({ type: 'leave', visitor, code });
  const ask = async (headers: object, asked = code) =>
    (await tell({ type: 'arrive', code: asked }, headers)).json();
  expect(await ask({ Origin: publicUrl })).toEqual({ agreed: true });
  expect(await ask(shop)).toEqual({ agreed: false });
  expect(await ask({ Origin: publicUrl }, linkCode())).toEqual({ agreed: false });
  // Not after they changed their mind, and nothing for a browser that is not followed.
  await tell({ type: 'withdraw', visitor });
  expect(await ask({ Origin: publicUrl })).toEqual({ agreed: false });
  await db.deleteFrom('visitorCodes').execute();
  await tell({ type: 'leave', visitor, code });
  expect(await db.selectFrom('visitorCodes').select('expiresAt').execute()).toEqual([]);
});
