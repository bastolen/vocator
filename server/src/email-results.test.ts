import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import type { Content } from './email-content.ts';
import type { EmailPerson, EmailResults } from './email-results.ts';
import type { SendMail } from './mail.ts';
import { sure } from './sure.ts';
import { createTestDatabase, setTestMode, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
const mails: Parameters<SendMail>[0][] = [];
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
/** May see emails, and only their own contacts. */
let owner: Send;
let viewer: Send;

const browser = 'Mozilla/5.0 (Macintosh) Safari/605';
/** Long enough for a slow computer to open a few links before Vocator decides who that was. */
const patience = 750;

beforeAll(async () => {
  vocator = await startVocator({
    ...{ db, clickPatience: patience },
    sendMail: async (mail) => void mails.push(mail),
  });
  admin = await vocator.logInAsAdmin();
  owner = await vocator.logInWithRole({ 'emails.view': 'all', 'contacts.view': 'own' });
  viewer = await vocator.logInWithRole({ 'emails.view': 'all' });
  const field = { name: 'diet', title: 'Diet', type: 'text', sensitive: true };
  expect((await admin('/auth/api/contact-fields', { json: field })).status).toBe(201);
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

beforeEach(() => {
  mails.length = 0;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const links = [
  'https://example.com/one',
  'https://example.com/two#part',
  'https://example.com/for/{{contact:diet|all}}',
];
const content = (more: Partial<Content>): Content => ({
  ...{ format: 3, preview: [], utm: { source: 'news' } },
  subject: [{ type: 'text', text: 'Hello' }],
  blocks: [
    ...links.map((link, index) => ({
      ...{ id: `button${index}`, type: 'button' as const, link },
      text: [{ type: 'text' as const, text: `Button ${index}` }],
    })),
    {
      ...{ id: 'view', type: 'button', link: '{{email:view_online_link}}' },
      text: [{ type: 'text', text: 'View online' }],
    },
  ],
  ...more,
});

const newRevision = () => crypto.randomUUID().replaceAll('-', '');

async function makeEmail(more: Partial<Content> = {}) {
  const { id } = await (
    await admin('/auth/api/emails', { json: { name: 'News', kind: 'marketing' } })
  ).json();
  const path = `/auth/api/emails/${id}`;
  const { revision } = await (await admin(path)).json();
  const to = newRevision();
  const json = { name: 'News', content: content(more), from: [revision], to };
  const saved = await admin(path, { method: 'PUT', json });
  expect(saved.status, await saved.text()).toBe(200);
  expect((await admin(`${path}/publish`, { json: { revision: to, note: '' } })).ok).toBe(true);
  return id as string;
}

let people = 0;
async function person(more = {}) {
  const { id } = await db
    .insertInto('contacts')
    .values({
      ...{ firstName: 'Ada', email: `person${++people}@example.com`, activeAt: null },
      ...{ fields: JSON.stringify({ diet: 'a secret' }) as never, ...more },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

/** Sends the email to someone, a while ago, and gives what is in it. */
async function sendTo(contactId: string, email: string, { isNew = false } = {}) {
  const answer = await admin(`/auth/api/contacts/${contactId}/emails`, {
    json: { email, once: newRevision() },
  });
  const sent = await answer.json();
  expect(sent).toMatchObject({ status: 'sent' });
  if (!isNew) {
    const past = sql<Date>`now() - interval '1 hour'`;
    await db.updateTable('sentEmails').set({ startedAt: past }).where('id', '=', sent.id).execute();
  }
  const { html, text } = sure(mails.at(-1));
  const inHtml = [...html.matchAll(/href="([^"]+)"/g)].map(([, link]) =>
    sure(link).replaceAll('&#61;', '='),
  );
  return {
    ...{ id: sent.id as string, html, text: sure(text), links: inHtml },
    followed: inHtml.filter((link) => link.includes('/r/')),
    picture: html.match(/src="([^"]+\.gif)"/)?.[1],
  };
}

/** As a person in their own browser, who is not logged in. */
const open = (address: string, agent = browser, init: RequestInit = {}) =>
  fetch(address, {
    redirect: 'manual',
    ...init,
    headers: { 'User-Agent': agent, ...init.headers },
  });

const settled = () => new Promise((resolve) => setTimeout(resolve, patience + 150));

async function resultsOf(id: string, query = '', from = admin) {
  const response = await from(`/auth/api/emails/${id}/results${query}`);
  expect(response.status).toBe(200);
  return (await response.json()) as EmailResults;
}
/** A link that nobody fixed, in the results. */
const row = (index: number, times = 0) => ({
  ...{ now: links[index], people: times, clicks: times },
  ...{ counted: true, addresses: [] },
});
const timeline = async (contactId: string) =>
  (await (await admin(`/auth/api/contacts/${contactId}/events?only=emails`)).json()).events as {
    kind: string;
    details: { click?: { link: string }; automatic?: number; device?: string };
  }[];
const kinds = async (contactId: string) => (await timeline(contactId)).map(({ kind }) => kind);

test('a link goes through Vocator to the website, with the UTM tags and the details', async () => {
  const contact = await person();
  const { followed, links: all, text } = await sendTo(contact, await makeEmail());
  expect(followed).toHaveLength(3);
  expect(text).toContain('/r/');
  const answers = await Promise.all(followed.map((link) => open(link)));
  expect(answers.map(({ status, headers }) => [status, headers.get('Location')])).toEqual([
    [302, 'https://example.com/one?utm_source=news'],
    [302, 'https://example.com/two?utm_source=news#part'],
    [302, 'https://example.com/for/a%20secret?utm_source=news'],
  ]);
  expect(sure(answers[0]).headers.get('Referrer-Policy')).toBe('no-referrer');
  expect(sure(answers[0]).headers.get('Cache-Control')).toContain('no-store');
  // The links of Vocator itself do not count.
  expect(all.filter((link) => /\/(v|unsubscribe)\//.test(link))).toHaveLength(2);
});

test('a link to a website with the script says who came, only for people', async () => {
  const contact = await person();
  const { followed, id } = await sendTo(contact, await makeEmail());
  const goTo = async (agent = browser) =>
    (await open(sure(followed[1]), agent)).headers.get('location');
  const before = await goTo();
  expect(before).not.toContain('vo=');
  const save = (on: string, version: number) =>
    admin('/auth/api/tracking', {
      method: 'PUT',
      json: { on: { value: on, version }, websites: { value: 'example.com', version } },
    });
  expect((await save('on', 0)).status).toBe(200);
  const after = sure(await goTo());
  expect(after).toMatch(/[?&]vo=[\w-]{32}#part$/);
  expect(after.replace(/[?&]vo=[\w-]{32}/, '')).toBe(before);
  expect(await goTo('curl/8')).toBe(before);
  expect(await db.selectFrom('visitorCodes').select(['contactId', 'sentId']).execute()).toEqual([
    { contactId: contact, sentId: id },
  ]);
  expect((await save('off', 1)).status).toBe(200);
});

test('an address that is not in an email leads nowhere', async () => {
  const { followed } = await sendTo(await person(), await makeEmail());
  const [link] = followed;
  const wrong = [
    sure(link).replace(/\/1(\?|$)/, '/9$1'),
    sure(link).replace(/\/1(\?|$)/, '/x$1'),
    `${new URL(sure(link)).origin}/r/${'a'.repeat(32)}/1`,
    `${new URL(sure(link)).origin}/r/example/1`,
  ];
  for (const address of wrong) {
    const answer = await open(address);
    expect([answer.status, answer.headers.get('Location')]).toEqual([404, null]);
  }
  // A code that does not exist gives the same picture.
  expect((await open(`${new URL(sure(link)).origin}/r/${'a'.repeat(32)}.gif`)).status).toBe(200);
});

test('a click counts, and marks the email as opened in the totals', async () => {
  const email = await makeEmail();
  const contact = await person();
  const { followed, picture } = await sendTo(contact, email);
  await open(sure(followed[0]));
  await settled();
  await open(sure(picture));
  await settled();
  const { numbers, links: clicked, unit, points } = await resultsOf(email);
  expect(numbers).toEqual({
    ...{ sent: 1, failed: 0, test: 0, single: 1, clicked: 1, followsClicks: 1, followsOpens: 1 },
    ...{ opensOfPeople: false, opened: 1, unsubscribed: 0, automatic: 0 },
    ...{ arrived: null, bounced: 0, spam: 0 },
  });
  expect(clicked).toEqual([row(0, 1), row(1), row(2)]);
  expect(unit).toBe('hour');
  const sum = (key: 'opened' | 'clicked') => points.reduce((sum, point) => sum + point[key], 0);
  expect([sum('opened'), sum('clicked')]).toEqual([1, 1]);
  expect(await kinds(contact)).toEqual(['email.clicked', 'email.sent']);
  const { activeAt } = await db
    .selectFrom('contacts')
    .select('activeAt')
    .where('id', '=', contact)
    .executeTakeFirstOrThrow();
  expect(activeAt).not.toBeNull();
});

test('with only totals, nothing says who opened it', async () => {
  const email = await makeEmail();
  const [one, two] = [await person(), await person()];
  const first = await sendTo(one, email);
  await sendTo(two, email);
  await open(sure(first.picture));
  await open(sure(first.picture));
  await settled();
  const { numbers } = await resultsOf(email);
  expect([numbers.opened, numbers.opensOfPeople]).toEqual([1, false]);
  expect(await kinds(one)).toEqual(['email.sent']);
  const rows = await db
    .selectFrom('sentEmails')
    .select(['openedAt', 'filled', 'code'])
    .where('emailId', '=', email)
    .execute();
  expect(rows.every(({ openedAt }) => openedAt === null)).toBe(true);
  // The code of the picture is nowhere next to the person.
  const code = sure(sure(sure(first.picture).match(/([\w-]{32})\.gif/))[1]);
  expect(JSON.stringify(rows)).not.toContain(code);
});

test('per person, the timeline says when someone opened it for the first time', async () => {
  const email = await makeEmail({ opens: 'person' });
  const contact = await person();
  const { picture } = await sendTo(contact, email);
  await open(sure(picture));
  await open(sure(picture));
  await settled();
  const { numbers } = await resultsOf(email);
  expect([numbers.opened, numbers.opensOfPeople]).toEqual([1, true]);
  expect(await kinds(contact)).toEqual(['email.opened', 'email.sent']);
  const [event] = await timeline(contact);
  const devices = await db
    .selectFrom('contactDevices')
    .selectAll()
    .where('contactId', '=', contact)
    .execute();
  expect(devices.map(({ id }) => id)).toEqual([sure(event).details.device]);
});

test('without counting, the email has no picture and its own links', async () => {
  const email = await makeEmail({ opens: 'off', clicks: false });
  const { picture, followed, links: all } = await sendTo(await person(), email);
  expect(picture).toBeUndefined();
  expect(followed).toEqual([]);
  expect(all[0]).toBe('https://example.com/one?utm_source&#61;news'.replace('&#61;', '='));
  const { numbers } = await resultsOf(email);
  expect([numbers.followsClicks, numbers.followsOpens]).toEqual([0, 0]);
});

test('viewing it online is no open, but a click there counts', async () => {
  const email = await makeEmail({ opens: 'person' });
  const contact = await person();
  const { links: all } = await sendTo(contact, email);
  const online = await open(sure(all.find((link) => link.includes('/v/'))));
  const html = await online.text();
  expect(html).not.toContain('.gif');
  await settled();
  expect((await resultsOf(email)).numbers).toMatchObject({ opened: 0, clicked: 0 });
  await open(sure(sure(html.match(/href="([^"]+\/r\/[^"]+)"/))[1]));
  await settled();
  expect((await resultsOf(email)).numbers).toMatchObject({ clicked: 1 });
});

test('a click of a colleague who is logged in does not count', async () => {
  const email = await makeEmail();
  const contact = await person();
  const { followed } = await sendTo(contact, email);
  const { pathname, search } = new URL(sure(followed[0]));
  const answer = await viewer(pathname + search, {
    redirect: 'manual',
    headers: { 'User-Agent': browser },
  });
  expect(answer.status).toBe(302);
  await settled();
  expect((await resultsOf(email)).numbers).toMatchObject({ clicked: 0, opened: 0, automatic: 0 });
  // What a colleague sees of this email has the links of the website itself.
  const { id } = await db
    .selectFrom('sentEmails')
    .select('id')
    .where('emailId', '=', email)
    .executeTakeFirstOrThrow();
  const shown = await (await admin(`/auth/api/contacts/${contact}/emails/${id}/html`)).text();
  expect(shown).not.toContain('/r/');
});

test('programs that check links are not people', async () => {
  const email = await makeEmail();
  const contact = await person();
  const { followed, picture } = await sendTo(contact, email);
  await open(sure(followed[0]), browser, { method: 'HEAD' });
  // The same scanner looks at the page as a browser right after that.
  await open(sure(followed[0]));
  await open(sure(followed[1]), 'LinkScannerBot/1.0');
  await open(sure(picture), 'curl/8');
  await settled();
  const { numbers, links: clicked } = await resultsOf(email);
  expect(numbers).toMatchObject({ clicked: 0, opened: 0 });
  expect(numbers.automatic).toBeGreaterThan(1);
  expect(clicked).toEqual([row(0), row(1), row(2)]);
  const events = await timeline(contact);
  expect(events.map(({ kind }) => kind)).toEqual(['email.clicked', 'email.sent']);
  expect(sure(events[0]).details.automatic).toBe(numbers.automatic);
  const devices = db.selectFrom('contactDevices').select('id').where('contactId', '=', contact);
  expect(await devices.execute()).toEqual([]);
});

test('many links at once were a program, also the first ones', async () => {
  const email = await makeEmail();
  const contact = await person();
  const { followed } = await sendTo(contact, email);
  for (const link of followed) {
    await open(link);
  }
  await settled();
  expect((await resultsOf(email)).numbers).toMatchObject({ clicked: 0, opened: 0, automatic: 3 });
  expect(sure((await timeline(contact))[0]).details).toMatchObject({ automatic: 3 });
});

test('one weak sign is not enough', async () => {
  const email = await makeEmail();
  // Right after sending, but only one link.
  const quick = await sendTo(await person(), email, { isNew: true });
  await open(sure(quick.followed[0]));
  // Two links, but long after sending.
  const two = await sendTo(await person(), email);
  await open(sure(two.followed[0]));
  await open(sure(two.followed[1]));
  // Both together.
  const both = await sendTo(await person(), email, { isNew: true });
  await open(sure(both.followed[0]));
  await open(sure(both.followed[1]));
  await settled();
  expect((await resultsOf(email)).numbers).toMatchObject({ clicked: 2, automatic: 2 });
});

test('a double click is one click', async () => {
  const email = await makeEmail();
  const { followed } = await sendTo(await person(), email);
  await Promise.all([open(sure(followed[0])), open(sure(followed[0]))]);
  await settled();
  expect((await resultsOf(email)).links[0]).toEqual(row(0, 1));
});

test('nobody can fill the database with one link', async () => {
  const email = await makeEmail();
  const { id, followed } = await sendTo(await person(), email);
  await sql`
    insert into email_clicks (sent_id, number, link, at)
    select ${id}, 1, 'https://example.com', now() - interval '1 hour' from generate_series(1, 200)`.execute(
    db,
  );
  await open(sure(followed[0]));
  await settled();
  expect((await resultsOf(email)).links[0]).toMatchObject({ clicks: 200 });
});

test('the value of a sensitive field is nowhere in the results or the timeline', async () => {
  const email = await makeEmail();
  const contact = await person();
  const { followed } = await sendTo(contact, email);
  await open(sure(followed[2]));
  await settled();
  const { links: clicked } = await resultsOf(email);
  expect(sure(clicked[0]).now).toBe(links[2]);
  expect(JSON.stringify(await timeline(contact))).not.toMatch(/a.{1,3}secret/);
});

test('unsubscribing with the email is in the results, until someone takes it back', async () => {
  const email = await makeEmail();
  const { links: all } = await sendTo(await person(), email);
  const page = sure(all.find((link) => link.includes('/unsubscribe/')));
  const post = (what: string) =>
    open(page, browser, { method: 'POST', body: new URLSearchParams({ do: what }) });
  await post('unsubscribe');
  expect((await resultsOf(email)).numbers).toMatchObject({ unsubscribed: 1, opened: 0 });
  await post('undo');
  expect((await resultsOf(email)).numbers.unsubscribed).toBe(0);
});

test('the list of people has only the contacts that someone may see', async () => {
  const email = await makeEmail();
  const { id: ownerId } = await db
    .selectFrom('users')
    .innerJoin('userSessions', 'userId', 'users.id')
    .select('users.id')
    .where('users.id', '=', (await (await owner('/auth/api/session')).json()).user.id)
    .executeTakeFirstOrThrow();
  const [mine, other] = [await person({ ownerId, firstName: 'Mine' }), await person()];
  await sendTo(mine, email);
  const { followed } = await sendTo(other, email);
  await open(sure(followed[0]));
  await settled();
  const list = async (query = '', from = admin) => {
    const response = await from(`/auth/api/emails/${email}/results/people${query}`);
    return response.status === 200
      ? ((await response.json()) as { people: EmailPerson[]; more: boolean })
      : response.status;
  };
  const ids = (answer: Awaited<ReturnType<typeof list>>) =>
    typeof answer === 'number' ? answer : answer.people.map(({ contactId }) => contactId);
  expect(ids(await list())).toEqual([other, mine]);
  expect(ids(await list('', owner))).toEqual([mine]);
  expect(ids(await list('', viewer))).toBe(403);
  expect(ids(await list('?only=clicked'))).toEqual([other]);
  expect(ids(await list('?only=unsubscribed'))).toEqual([]);
  expect(await list('?limit=1')).toMatchObject({ more: true });
  // The totals are for everyone who may see emails.
  expect((await resultsOf(email, '', viewer)).numbers.sent).toBe(2);
});

test('the graph has every hour, then every day, then every week', async () => {
  const email = await makeEmail();
  const { id } = await sendTo(await person(), email);
  const shape = async (ago: string, query: string) => {
    await sql`update sent_emails set started_at = now() - ${ago}::interval where id = ${id}`.execute(
      db,
    );
    const { unit, points } = await resultsOf(email, query);
    return [unit, points.length];
  };
  expect(await shape('5 hours', '')).toEqual(['hour', 6]);
  expect(await shape('10 days', '')).toEqual(['day', 11]);
  expect(await shape('60 days', '?days=30')).toEqual(['day', 31]);
  expect(await shape('60 days', '?days=7')).toEqual(['day', 8]);
  expect((await shape('400 days', '?days=all'))[0]).toBe('week');
  const never = await resultsOf(await makeEmail());
  expect([never.points, never.numbers.sent]).toEqual([[], 0]);
});

test('the settings say how opens count, and whether a new email counts clicks', async () => {
  const path = '/auth/api/mail/following';
  const read = async () => (await (await admin('/auth/api/mail')).json()).following;
  expect(await read()).toMatchObject({ opens: 'totals', clicks: 'on' });
  const { versions } = await read();
  const save = (json: object) => admin(path, { method: 'PUT', json });
  const old = await makeEmail();
  expect((await save({ opens: 'person', clicks: 'off', versions })).status).toBe(200);
  // Someone else had it open.
  expect((await save({ opens: 'off', clicks: 'off', versions })).status).toBe(409);
  expect((await save({ opens: 'maybe', clicks: 'off', versions })).status).toBe(400);
  const made = await admin('/auth/api/emails', { json: { name: 'New', kind: 'service' } });
  const fresh = await (await admin(`/auth/api/emails/${(await made.json()).id}`)).json();
  expect(fresh.draft.clicks).toBe(false);
  expect(fresh.usualOpens).toBe('person');
  // An email that was there already follows the choice for opens, and keeps its clicks.
  const sent = await sendTo(await person(), old);
  expect(sent.followed).toHaveLength(3);
  await open(sure(sent.picture));
  await settled();
  expect((await resultsOf(old)).numbers.opensOfPeople).toBe(true);
  expect((await viewer(path, { method: 'PUT', json: {} })).status).toBe(403);
  const { rows } = await sql<{ details: object }>`
    select details from activity where kind = 'mail.following' order by details ->> 'what'`.execute(
    db,
  );
  expect(rows.map(({ details }) => details)).toEqual([
    { what: 'clicks', from: 'on', to: 'off' },
    { what: 'opens', from: 'totals', to: 'person' },
  ]);
});

test('a rule about a click can choose from the links in the newest version', async () => {
  const [one, other] = [await makeEmail(), await makeEmail()];
  const answer = await admin(`/auth/api/emails/links?emails=${one},${other}`);
  expect(answer.status).toBe(200);
  const found: string[] = await answer.json();
  // Each address once, as clicks save it.
  expect(found.toSorted()).toEqual(links.toSorted());
});

test('an email that test mode held back is not in the results as sent', async () => {
  const id = await makeEmail();
  await sendTo(await person(), id);
  await setTestMode(admin, []);
  const contact = await person();
  const json = { email: id, once: newRevision() };
  await admin(`/auth/api/contacts/${contact}/emails`, { json });
  await setTestMode(admin, undefined);
  expect((await resultsOf(id)).numbers).toMatchObject({ sent: 1, failed: 0, test: 1 });
  const response = await admin(`/auth/api/emails/${id}/results/people?only=test`);
  const { people } = await response.json();
  expect(people.map((one: EmailPerson) => one.contactId)).toEqual([contact]);
});
