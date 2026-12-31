import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import type { CampaignStep } from './campaign-content.ts';
import type { Block, Content } from './email-content.ts';
import {
  formAfter,
  formTexts,
  type FormAction,
  type FormBlock,
  type FormContent,
} from './form-content.ts';
import { createVisits } from './form-visits.ts';
import type { SendMail } from './mail.ts';
import { updateAll } from './segment-updates.ts';
import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import { createTestDatabase, makeTestApp, startVocator, testSecret, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
const mails: Parameters<SendMail>[0][] = [];
const patience = 100;
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
let donor: string;
let engagement: string;

beforeAll(async () => {
  vocator = await startVocator({
    ...{ db, clickPatience: patience },
    env: { TRACKING: 'on', TRACKING_WEBSITES: 'example.com' },
    sendMail: async (mail) => void mails.push(mail),
  });
  admin = await vocator.logInAsAdmin();
  donor = (await json(admin(scores, { json: { name: 'donor', title: 'Donor' } }), 201)).id;
  engagement = (await json(admin(scores))).scores.find(({ name }: Json) => name !== 'donor').id;
});
afterAll(async () => {
  vocator.stop();
  await drop();
});
beforeEach(async () => {
  mails.length = 0;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  await sql`truncate score_rules, campaigns, forms, contacts, emails cascade`.execute(db);
});

const scores = '/auth/api/scores';
const newRevision = () => crypto.randomUUID().replaceAll('-', '');
async function json(response: Promise<Response>, status = 200) {
  const found = await response;
  const body = await found.text();
  expect([found.status, found.status === status ? '' : body]).toEqual([status, '']);
  return body ? JSON.parse(body) : undefined;
}
async function refused(response: Promise<Response>) {
  const found = await response;
  return [found.status, (await found.json()).code];
}

const rule = (kind: string, more: object = {}) => ({ kind, points: 5, often: 'every', ...more });
const save = (saved: object[], { score = donor, deleted = [] as string[], send = admin } = {}) =>
  send(`${scores}/${score}`, { method: 'PATCH', json: { rules: { saved, deleted } } });
const read = (score = donor, send = admin) => json(send(`${scores}/${score}/rules`));
/** Makes one rule, and gives its ID. */
async function add(kind: string, more: object = {}, score = donor) {
  await json(save([rule(kind, more)], { score }));
  return (await read(score)).rules.at(-1).id as string;
}

let people = 0;
async function makeContact(more: object = {}) {
  const contact = { email: `ada${++people}@example.com`, first_name: 'Ada', ...more };
  return (await json(admin('/auth/api/contacts', { json: contact }), 201)).id as string;
}
async function pointsOf(contact: string) {
  const rows = await db
    .selectFrom('contactScores')
    .innerJoin('scores', 'scores.id', 'scoreId')
    .select(['name', 'points'])
    .where('contactId', '=', contact)
    .execute();
  return Object.fromEntries(rows.map(({ name, points }) => [name, points]));
}
/** What the lines of the timeline say about points, by their kind. */
async function linesOf(contact: string) {
  const { events } = await json(admin(`/auth/api/contacts/${contact}/events`));
  return Object.fromEntries(
    events.flatMap(({ kind, details }: Json) => (details.points ? [[kind, details.points]] : [])),
  );
}
const today = () => Temporal.Now.plainDateISO('UTC').toString();
const letDayPass = () => sql`update score_rule_contacts set day = day - 1`.execute(db);

const button = (link: string): Block => ({
  ...{ id: link.replace(/\W/g, ''), type: 'button', link },
  text: [{ type: 'text', text: 'Look' }],
});
/** Publishes an email with two links. */
async function publish(opens: Content['opens'] = 'person') {
  const emails = '/auth/api/emails';
  const { id } = await json(admin(emails, { json: { name: 'News' } }), 201);
  const { revision } = await json(admin(`${emails}/${id}`));
  const to = newRevision();
  const content = {
    ...{ format: 3, subject: [{ type: 'text', text: 'Hello' }], preview: [], opens },
    blocks: [button('https://example.com/donate'), button('https://example.com/news')],
  };
  await json(
    admin(`${emails}/${id}`, {
      method: 'PUT',
      json: { name: 'News', content, from: [revision], to },
    }),
  );
  await json(admin(`${emails}/${id}/publish`, { json: { revision: to, note: '' } }), 201);
  return id as string;
}
/** Sends an email. Gives its links, and the picture that says that someone opened it. */
async function sendTo(contact: string, email: string) {
  await json(
    admin(`/auth/api/contacts/${contact}/emails`, { json: { email, once: newRevision() } }),
    201,
  );
  await sql`update sent_emails set started_at = now() - interval '1 hour'`.execute(db);
  const { html } = sure(mails.at(-1));
  const all = (name: string) =>
    [...html.matchAll(new RegExp(`${name}="([^"]+)"`, 'g'))].map(([, one]) =>
      sure(one).replaceAll('&#61;', '='),
    );
  return {
    links: all('href').filter((link) => link.includes('/r/')),
    picture: all('src').find((address) => address.includes('/r/')),
  };
}
const headers = { 'User-Agent': 'Mozilla/5.0 (Macintosh) Safari/605' };
const visit = (address?: string) => fetch(sure(address), { redirect: 'manual', headers });
/** Until Vocator is done, which is after the answer. It first waits whether a click was automatic. */
const settled = () => new Promise((resolve) => setTimeout(resolve, patience + 250));

test('a click gives points on its own line, also for the open that comes with it', async () => {
  await add('email:clicked', { points: 3, often: 'day' });
  await add('email:clicked', {
    points: 20,
    details: { link: { is: 'contains', value: '/donate' } },
    often: 'once',
  });
  await add('email:opened', { points: 1 }, engagement);
  const email = await publish();
  const contact = await makeContact();
  const { links } = await sendTo(contact, email);
  // Two clicks at the same moment count once.
  await Promise.all([visit(links[1]), visit(links[1])]);
  await settled();
  expect(await pointsOf(contact)).toEqual({ donor: 3, engagement: 1 });
  await visit(links[0]);
  await settled();
  expect(await pointsOf(contact)).toEqual({ donor: 23, engagement: 1 });

  await letDayPass();
  await sql`update email_clicks set at = at - interval '1 day'`.execute(db);
  await visit(links[0]);
  await settled();
  expect(await pointsOf(contact)).toEqual({ donor: 26, engagement: 1 });
  const { events } = await json(admin(`/auth/api/contacts/${contact}/events`));
  const clicks = events.filter(({ kind }: Json) => kind === 'email.clicked');
  expect(clicks.flatMap(({ details }: Json) => details.points ?? [])).toEqual(
    expect.arrayContaining([
      { title: 'Donor', add: 20 },
      { title: 'Engagement', add: 1 },
    ]),
  );
});

test('only the first open of an email counts, and only when it counts opens per person', async () => {
  await add('email:opened');
  const contact = await makeContact();
  const { picture } = await sendTo(contact, await publish());
  await visit(picture);
  await visit(picture);
  await expect.poll(() => pointsOf(contact)).toEqual({ donor: 5 });
  expect(await linesOf(contact)).toEqual({ 'email.opened': [{ title: 'Donor', add: 5 }] });

  const other = await makeContact();
  const totals = await sendTo(other, await publish('totals'));
  await visit(totals.picture);
  await settled();
  expect(await pointsOf(other)).toEqual({});
});

/** More than there are connections to the database. */
const crowd = 30;
/** Everyone in a crowd gets the same email, so all of them change the same row with the totals. */
async function sendToCrowd() {
  const email = await publish();
  const sent = [];
  for (let one = 0; one < crowd; one++) {
    const contact = await makeContact();
    sent.push({ contact, ...(await sendTo(contact, email)) });
  }
  return sent;
}
const donorPoints = async () =>
  (
    await db.selectFrom('contactScores').select('points').where('scoreId', '=', donor).execute()
  ).map(({ points }) => points);

test('many opens and clicks at the same moment all count', async () => {
  await add('email:opened', { points: 1 });
  await add('email:clicked', { points: 10 });
  const sent = await sendToCrowd();
  await Promise.all(sent.map(({ picture }) => visit(picture)));
  await expect.poll(donorPoints, { timeout: 10_000 }).toEqual(sent.map(() => 1));
  await Promise.all(sent.map(({ links }) => visit(links[0])));
  await expect.poll(donorPoints, { timeout: 10_000 }).toEqual(sent.map(() => 11));
});

test('an open counts when the same person unsubscribes at that moment', async () => {
  const problems = vi.spyOn(console, 'error').mockImplementation(() => {});
  await add('email:opened', { points: 1 });
  await add('unsubscribed', { points: 10 });
  const sent = await sendToCrowd();
  const unsubscribe = async (contact: string) => {
    const { code } = await db
      .selectFrom('sentEmails')
      .select('code')
      .where('contactId', '=', contact)
      .executeTakeFirstOrThrow();
    const body = new URLSearchParams({ do: 'unsubscribe' });
    const response = await fetch(`${vocator.publicUrl}/unsubscribe/${code}`, {
      method: 'POST',
      body,
    });
    expect(response.status).toBe(200);
  };
  await Promise.all(sent.flatMap(({ contact, picture }) => [visit(picture), unsubscribe(contact)]));
  await expect.poll(donorPoints, { timeout: 10_000 }).toEqual(sent.map(() => 11));
  expect(problems).not.toHaveBeenCalled();
});

test('a rule about one email only counts for that one', async () => {
  const [email, other] = [await publish(), await publish()];
  await add('email:opened', { details: { email: { is: 'any', value: [email] } } });
  await add('email:opened', { details: { email: { is: 'any', value: ['service'] } }, points: 50 });
  const contact = await makeContact();
  await visit((await sendTo(contact, other)).picture);
  await settled();
  expect(await pointsOf(contact)).toEqual({});
  await visit((await sendTo(contact, email)).picture);
  await expect.poll(() => pointsOf(contact)).toEqual({ donor: 5 });
});

const browse = (visitor: string, body: object) =>
  fetch(`${vocator.publicUrl}/vo.js`, {
    method: 'POST',
    body: JSON.stringify({ title: 'A page', visitor, agreed: true, ...body }),
    headers: { ...headers, Origin: 'https://www.example.com' },
  });

test('pages and events of a website give points on the line of the visit', async () => {
  await add('visit:page', { details: { page: { is: 'contains', value: '/Donate' } } });
  await add('visit:page', {
    details: { page: { is: 'any', value: ['https://example.com/donate/now/'] } },
    points: 2,
  });
  await add('visit:event', {
    details: { name: { is: 'any', value: ['brochure downloaded'] } },
    points: 7,
  });
  const visitor = newRevision();
  const view = (address: string) => browse(visitor, { type: 'view', address });
  // Nobody knows who this is yet, so there are no points.
  await view('/donate');
  const { id } = await db.selectFrom('contacts').select('id').executeTakeFirstOrThrow();
  expect(await pointsOf(id)).toEqual({});

  await db.updateTable('contacts').set({ email: 'ada@example.com' }).where('id', '=', id).execute();
  await view('/news');
  expect(await pointsOf(id)).toEqual({});
  await view('/donate/now');
  expect(await pointsOf(id)).toEqual({ donor: 7 });
  const event = { type: 'event', address: '/news', kind: 'event', name: 'Brochure downloaded' };
  expect((await browse(visitor, event)).status).toBe(204);
  expect(await pointsOf(id)).toEqual({ donor: 14 });
  expect(await linesOf(id)).toEqual({ 'visitor.visited': [{ title: 'Donor', add: 14 }] });
});

const question = { id: 'a', type: 'email', title: 'Email', name: 'email', field: 'email' };
async function addForm(actions: FormAction[] = [], name = 'Brochure') {
  const content: FormContent = {
    ...{ format: 1, blocks: [question as unknown as FormBlock], texts: formTexts.en },
    ...{ after: formAfter.en, actions },
  };
  const { id } = await db
    .insertInto('forms')
    .values({
      ...{ name, draft: content, published: content, revision: 'a' },
      ...{ publishedRevision: 'a', publishedAt: new Date(), createdBy: null, changedBy: null },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}
async function fillIn(form: string, email: string) {
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now - 60_000);
  const { token } = createVisits(testSecret).open(form);
  clock.mockRestore();
  const response = await fetch(`${vocator.publicUrl}/e/forms/${form}`, {
    ...{ method: 'POST', redirect: 'manual' },
    body: new URLSearchParams({ _token: token, email }),
    headers: { 'X-Forwarded-For': `198.51.100.${++people % 250}` },
  });
  expect(response.status).toBeLessThan(400);
}
const contactOf = async (email: string) =>
  (
    await db
      .selectFrom('contacts')
      .select('id')
      .where('email', '=', email)
      .executeTakeFirstOrThrow()
  ).id;
const changes = (...all: [string, number][]) =>
  all.map(([score, points]) => ({
    ...{ score, way: points > 0 ? ('add' as const) : ('take' as const) },
    points: Math.abs(points),
  }));

test('a form gives its own points on top of those for any form', async () => {
  await add('form:sent', { points: 2 });
  const own = changes([donor, 5], [engagement, -15]);
  const form = await addForm([{ id: 'one', type: 'score', changes: own }]);
  await fillIn(form, 'ada@example.com');
  const contact = await contactOf('ada@example.com');
  expect(await pointsOf(contact)).toEqual({ donor: 7, engagement: -15 });
  expect(await linesOf(contact)).toEqual({
    'form.sent': [
      { title: 'Donor', add: 7 },
      { title: 'Engagement', add: -15 },
    ],
  });
  await fillIn(form, 'ada@example.com');
  expect(await pointsOf(contact)).toEqual({ donor: 14, engagement: -30 });

  expect((await read()).others).toEqual([
    { type: 'form', id: form, name: 'Brochure', points: [5] },
  ]);
  const { rules } = await json(admin(`${scores}/form-rules`));
  expect(rules).toMatchObject([{ scoreId: donor, title: 'Donor', points: 2, often: 'every' }]);
  const viewer = await vocator.logInWithRole({ 'scores.view': 'all' });
  expect(await read(donor, viewer)).toMatchObject({ others: [], hidden: 1 });
});

test('a form goes on without a score that was deleted, and says so when none is left', async () => {
  const { id: gone } = await json(admin(scores, { json: { name: 'gone', title: 'Gone' } }), 201);
  const both = await addForm([{ id: 'a', type: 'score', changes: changes([gone, 1], [donor, 4]) }]);
  const one = await addForm([{ id: 'a', type: 'score', changes: changes([gone, 1]) }]);
  await json(admin(`${scores}/${gone}`, { method: 'DELETE' }));
  await fillIn(both, 'ada@example.com');
  await fillIn(one, 'ada@example.com');
  expect(await pointsOf(await contactOf('ada@example.com'))).toEqual({ donor: 4 });
  const ran = await db
    .selectFrom('formEntryActions')
    .select(['status', 'problem'])
    .orderBy('entryId')
    .execute();
  expect(ran).toEqual([
    { status: 'done', problem: null },
    { status: 'skipped', problem: 'no-score' },
  ]);
});

async function startCampaign(steps: CampaignStep[]) {
  const path = '/auth/api/campaigns';
  const form = await addForm([], 'Sign up');
  const start = { type: 'form', form };
  const { id } = await json(admin(path, { json: { name: 'Welcome', start } }), 201);
  const { revision } = await json(admin(`${path}/${id}`));
  const to = newRevision();
  const content = { format: 1, start, steps };
  await json(admin(`${path}/${id}`, { method: 'PUT', json: { content, from: [revision], to } }));
  await json(admin(`${path}/${id}/live`, { json: { revision: to } }));
  await fillIn(form, 'ada@example.com');
  return id as string;
}
const runCampaigns = () =>
  vocator.app.campaigns.run(new AbortController().signal, { log: vi.fn(), error: vi.fn() });

test('a step of a campaign changes scores when it happens', async () => {
  const step = (id: string, ...all: [string, number][]) =>
    ({ id, type: 'score', settings: { changes: changes(...all) } }) as CampaignStep;
  const id = await startCampaign([
    step('one', [donor, 5], [engagement, 15]),
    step('two', [donor, -20]),
  ]);
  const contact = await contactOf('ada@example.com');
  expect(await pointsOf(contact)).toEqual({});
  await runCampaigns();
  // Below zero is fine.
  expect(await pointsOf(contact)).toEqual({ donor: -15, engagement: 15 });
  expect(await linesOf(contact)).toEqual({
    'campaign.started': [
      { title: 'Engagement', add: 15 },
      { title: 'Donor', add: -15 },
    ],
  });
  expect((await read()).others).toEqual([
    { type: 'campaign', id, name: 'Welcome', points: [5, -20] },
  ]);
});

test('a form in the bin does not change a score, until someone restores it', async () => {
  const form = await addForm([{ id: 'one', type: 'score', changes: changes([donor, 5]) }]);
  const others = async () => (await read()).others.map(({ id }: Json) => id);
  expect(await others()).toEqual([form]);
  await json(admin(`/auth/api/forms/${form}`, { method: 'DELETE' }));
  expect(await others()).toEqual([]);
  await json(admin(`/auth/api/bin/form/${form}/restore`, { method: 'POST' }));
  expect(await others()).toEqual([form]);
  await fillIn(form, 'ada@example.com');
  expect(await pointsOf(await contactOf('ada@example.com'))).toEqual({ donor: 5 });
});

test('lists, segments, exports and the API have the points of rules, forms and campaigns', async () => {
  await add('form:sent', { points: 2 });
  const step = { id: 'one', type: 'score', settings: { changes: changes([donor, 20]) } };
  const form = await addForm([{ id: 'one', type: 'score', changes: changes([donor, 5]) }]);
  await startCampaign([step as CampaignStep]);
  await runCampaigns();
  await fillIn(form, 'ada@example.com');
  // Two entries, one action and one step.
  const all = 2 + 2 + 5 + 20;

  const filter = (on: string, is: string, value: unknown) => ({
    match: 'all',
    rules: [{ on, is, value }],
  });
  const search = async (json: object) =>
    (await (await admin('/auth/api/contacts/search', { json })).json()).contacts;
  const [found] = await search({ sort: 'score:donor', rules: filter('score:donor', 'is', all) });
  expect(found).toMatchObject({ email: 'ada@example.com', scores: { donor: all } });
  const { scores: listed } = await json(admin(scores));
  const { levels } = listed.find(({ name }: Json) => name === 'donor');
  const medium = filter('level:donor', 'any', [levels[1].id]);
  expect(await search({ rules: medium })).toHaveLength(1);
  const segment = { name: 'Medium donors', rules: medium };
  const { id } = await json(admin('/auth/api/segments', { json: segment }), 201);
  for await (const _ of updateAll(db, new Map(), 'UTC')) {
    // The update does the work.
  }
  const { people } = await json(admin(`/auth/api/segments/${id}/people`, { json: {} }));
  expect(people).toHaveLength(1);
  await json(admin(`/auth/api/segments/${id}`, { method: 'DELETE' }));

  const columns = ['score:donor', 'level:donor'].map((id) => ({ id, title: id }));
  const exported = admin('/auth/api/contacts/export', { json: { target: {}, columns } });
  expect(await (await exported).text()).toContain(`"${all}","Medium"`);
  const options = { db, publicUrl: vocator.publicUrl };
  const shop = await makeTestApp(options, 'Webshop', [
    'contacts.view',
    'contacts.edit',
    'scores.view',
  ]);
  const contact = await contactOf('ada@example.com');
  const { json: seen } = await shop('GET', `/contacts/${contact}`);
  expect(seen).toMatchObject({ scores: { donor: all }, scoreLevels: { donor: 'Medium' } });
  // What another system adds comes on top of it, and makes a new level as well.
  await shop('POST', `/contacts/${contact}/points`, { points: { donor: 30 }, reason: 'Gift' });
  expect(await pointsOf(contact)).toEqual({ donor: all + 30 });
  const kinds = await db
    .selectFrom('contactEvents')
    .select('kind')
    .where('contactId', '=', contact)
    .where('kind', 'in', ['score.changed', 'score.level'])
    .orderBy('id')
    .execute();
  expect(kinds.map(({ kind }) => kind)).toEqual(['score.level', 'score.changed', 'score.level']);
});

test('it says everything that uses a score, and a live campaign with a rule keeps it', async () => {
  const { id: gone } = await json(admin(scores, { json: { name: 'uses', title: 'Uses' } }), 201);
  const form = await addForm([{ id: 'one', type: 'score', changes: changes([gone, 5]) }], 'Gift');
  const rules = {
    match: 'all',
    rules: [{ on: 'score:uses', is: 'more', value: 3 }],
  };
  const campaign = await startCampaign([
    {
      id: 'one',
      type: 'split',
      settings: { paths: [{ id: 'many', rules }] },
      paths: ['many', 'else'].map((id) => ({ id, steps: [] })),
    },
  ] as unknown as CampaignStep[]);
  const path = `${scores}/${gone}`;
  expect(await json(admin(`${path}/use`))).toEqual({
    uses: [
      { type: 'campaign', id: campaign, name: 'Welcome', how: 'keeps' },
      { type: 'form', id: form, name: 'Gift', how: 'changes' },
    ],
    hidden: { keeps: 0, rule: 0, changes: 0 },
  });
  const viewer = await vocator.logInWithRole({ 'scores.view': 'all' });
  expect(await json(viewer(`${path}/use`))).toEqual({
    ...{ uses: [], hidden: { keeps: 1, rule: 0, changes: 1 } },
  });
  expect(await refused(admin(path, { method: 'DELETE' }))).toEqual([409, 'campaign-live']);
});

test('unsubscribing counts, and nothing gives it back', async () => {
  await add('unsubscribed', { points: -10 });
  const contact = await makeContact();
  const setTo = (way: string) =>
    admin(`/auth/api/contacts/${contact}/contactable`, { json: { way, reason: 'They asked' } });
  await json(setTo('unsubscribed'));
  expect(await pointsOf(contact)).toEqual({ donor: -10 });
  expect(await linesOf(contact)).toEqual({
    'contact.unsubscribed': [{ title: 'Donor', add: -10 }],
  });
  await json(setTo('subscribed'));
  expect(await pointsOf(contact)).toEqual({ donor: -10 });
});

test('a rule that is about something else starts again, and one that counts less often does not', async () => {
  const id = await add('form:sent', { often: 'day' });
  const form = await addForm();
  const send = () => fillIn(form, 'ada@example.com');
  await send();
  await send();
  const contact = await contactOf('ada@example.com');
  expect(await pointsOf(contact)).toEqual({ donor: 5 });
  await json(save([rule('form:sent', { id, often: 'once', points: 8 })]));
  await letDayPass();
  await send();
  expect(await pointsOf(contact)).toEqual({ donor: 5 });
  await json(save([rule('form:sent', { id, often: 'day', points: 8 })]));
  await send();
  expect(await pointsOf(contact)).toEqual({ donor: 13 });
  await json(save([rule('unsubscribed', { id })]));
  expect(await db.selectFrom('scoreRuleContacts').selectAll().execute()).toEqual([]);
  await json(save([], { deleted: [id] }));
  expect((await read()).rules).toEqual([]);
});

test('people who are left out get no points, and merging keeps what counted', async () => {
  await add('form:sent', { often: 'day' });
  const form = await addForm();
  await fillIn(form, 'ada@example.com');
  await fillIn(form, 'bo@example.com');
  const [ada, bo] = [await contactOf('ada@example.com'), await contactOf('bo@example.com')];
  await db
    .updateTable('scoreRuleContacts')
    .set({ day: '2026-01-01' })
    .where('contactId', '=', ada)
    .execute();
  const seen = await db.selectFrom('contacts').select(['id', 'changedAt']).execute();
  const main = { email: ada };
  await json(admin('/auth/api/contacts/merge', { json: { contacts: seen, main } }));
  expect(
    await db
      .selectFrom('scoreRuleContacts')
      .select(sql`day::text`.as('day'))
      .execute(),
  ).toEqual([{ day: today() }]);
  const { id } = await db
    .selectFrom('contacts')
    .select('id')
    .where('id', 'in', [ada, bo])
    .executeTakeFirstOrThrow();
  expect(await pointsOf(id)).toEqual({ donor: 10 });

  const leftOut = { method: 'PUT', json: { leftOut: true } };
  await json(admin(`/auth/api/contacts/${id}/scores/left-out`, leftOut));
  await letDayPass();
  await fillIn(form, 'ada@example.com');
  expect(await pointsOf(id)).toEqual({});
  expect(await db.selectFrom('scoreRuleContacts').selectAll().execute()).toEqual([]);
});

test('a rule has to be finished, and is only for who may see what it is about', async () => {
  expect(await refused(save([rule('email:gone')]))).toEqual([400, 'score-rule']);
  const nothing = { details: { page: { is: 'contains', value: '' } } };
  expect(await refused(save([rule('visit:page', nothing)]))).toEqual([400, 'score-rule']);
  expect((await save([rule('form:sent', { points: 0 })])).status).toBe(400);
  const unknown = { id: crypto.randomUUID() };
  expect(await refused(save([rule('form:sent', unknown)]))).toEqual([409, 'rules-changed']);

  const email = await publish();
  const id = await add('email:clicked', { details: { email: { is: 'any', value: [email] } } });
  const editor = await vocator.logInWithRole({ 'scores.view': 'all', 'scores.edit': 'all' });
  expect((await save([rule('email:opened')], { send: editor })).status).toBe(403);
  const seen = await read(donor, editor);
  expect(seen.rules).toMatchObject([{ id, details: {} }]);
  expect(JSON.stringify(seen.kinds)).not.toContain(email);
  const viewer = await vocator.logInWithRole({ 'scores.view': 'all' });
  expect((await save([], { send: viewer })).status).toBe(403);
});
