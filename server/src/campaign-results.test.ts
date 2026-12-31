import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import type { Email } from '@vocator/emails';

import type { CampaignStep } from './campaign-content.ts';
import type { Content } from './email-content.ts';
import { formAfter, formTexts, type FormBlock } from './form-content.ts';
import { createVisits } from './form-visits.ts';
import type { Failure } from './mail.ts';
import type { Json } from './testing-json.ts';
import { createTestDatabase, setTestMode, startVocator, testSecret, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
const mails: (Email & { to: string })[] = [];
let failure: Partial<Failure> | undefined;
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;

beforeAll(async () => {
  vocator = await startVocator({
    db,
    async sendMail(mail) {
      if (failure) {
        throw Object.assign(new Error('No mail today'), failure);
      }
      mails.push(mail);
    },
  });
  admin = await vocator.logInAsAdmin();
});
afterAll(async () => {
  vocator.stop();
  await drop();
});
beforeEach(async () => {
  await db.deleteFrom('campaigns').execute();
  await db.deleteFrom('contacts').execute();
  mails.length = 0;
  failure = undefined;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const path = '/auth/api/campaigns';
async function answer(response: Promise<Response>, status = 200) {
  const found = await response;
  const body = await found.text();
  expect([found.status, found.status === status ? '' : body]).toEqual([status, '']);
  return JSON.parse(body);
}
const newRevision = () => crypto.randomUUID().replaceAll('-', '');

const questions = [
  ...[{ id: 'a', type: 'email', title: 'Email', name: 'email', field: 'email', required: true }],
  ...[{ id: 'b', type: 'text', title: 'Name', name: 'name', field: 'first_name' }],
  {
    ...{ id: 'c', type: 'dropdown', title: 'Course', name: 'course' },
    options: [
      { label: 'Pottery for all', value: 'pottery' },
      { label: 'Drawing', value: 'drawing' },
    ],
  },
  { id: 'd', type: 'date', title: 'First lesson', name: 'start' },
] as FormBlock[];

async function addForm() {
  const content = {
    ...{ format: 1 as const, blocks: questions, texts: formTexts.en, after: formAfter.en },
  };
  const { id } = await db
    .insertInto('forms')
    .values({
      ...{ name: 'Request a brochure', draft: content, published: content, revision: 'a' },
      ...{ publishedRevision: 'a', publishedAt: new Date(), createdBy: null, changedBy: null },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

let visitors = 0;
async function fillIn(form: string, answers: Record<string, string>) {
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now - 60_000);
  const { token } = createVisits(testSecret).open(form);
  clock.mockRestore();
  const response = await fetch(`${vocator.publicUrl}/e/forms/${form}`, {
    ...{ method: 'POST', redirect: 'manual' },
    body: new URLSearchParams({ _token: token, ...answers }),
    headers: { 'X-Forwarded-For': `198.51.100.${++visitors}` },
  });
  expect(response.status).toBeLessThan(400);
}

const site = 'https://school.example/pottery';
const words = (opens: Content['opens']): Content => ({
  ...{ format: 3, subject: [{ type: 'text', text: 'Our courses' }], preview: [], opens },
  blocks: [
    { ...{ id: 'one', type: 'button', text: [{ type: 'text', text: 'Pottery' }], link: site } },
    {
      ...{ id: 'two', type: 'button', text: [{ type: 'text', text: 'All' }], link: `${site}/all` },
    },
  ] as Content['blocks'],
});
async function addEmail(opens: Content['opens'] = 'person') {
  const emails = '/auth/api/emails';
  const { id } = await answer(admin(emails, { json: { name: 'Your brochure' } }), 201);
  const { revision } = await answer(admin(`${emails}/${id}`));
  const to = newRevision();
  const json = { name: 'Your brochure', content: words(opens), from: [revision], to };
  await answer(admin(`${emails}/${id}`, { method: 'PUT', json }));
  await answer(admin(`${emails}/${id}/publish`, { json: { revision: to, note: '' } }), 201);
  return id as string;
}

const step = (id: string, type: string, settings: object = {}, more: object = {}) =>
  ({ id, type, settings, ...more }) as CampaignStep;
const hour = { for: 'period', amount: 1, unit: 'hours' };
const paths = (...ids: string[]) => ({ paths: ids.map((id) => ({ id, steps: [] })) });

async function save(id: string, steps: CampaignStep[], form: string) {
  const { revision } = await answer(admin(`${path}/${id}`));
  const to = newRevision();
  const content = { format: 1, start: { type: 'form', form }, steps };
  const json = { content, from: [revision], to };
  return { to, ...(await answer(admin(`${path}/${id}`, { method: 'PUT', json }))) };
}
async function make(steps: CampaignStep[]) {
  const form = await addForm();
  const json = { name: 'Brochure follow-up', start: { type: 'form', form } };
  const { id } = await answer(admin(path, { json }), 201);
  return { id: id as string, form, ...(await save(id, steps, form)) };
}
/** A campaign that is live, with someone in it. */
async function start(steps: CampaignStep[], answers: Record<string, string> = {}) {
  const { id, form, to, problems } = await make(steps);
  expect(problems).toEqual([]);
  await answer(admin(`${path}/${id}/live`, { json: { revision: to } }));
  const email = `ada${++people}@example.com`;
  await fillIn(form, { email, ...answers });
  return { id, form, email };
}
let people = 0;

const run = () =>
  vocator.app.campaigns.run(new AbortController().signal, { log: vi.fn(), error: vi.fn() });
/** Everything in this campaign happened so long ago. */
async function letTimePass(campaign: string, time: string) {
  const ago = sql`${time}::interval`;
  await sql`update campaign_run_steps set at = at - ${ago}
    where run_id in (select id from campaign_runs where campaign_id = ${campaign})`.execute(db);
  await sql`update campaign_runs set started_at = started_at - ${ago}, due_at = due_at - ${ago}
    where campaign_id = ${campaign}`.execute(db);
}
/** Someone clicks a link in the email that they got last. */
const click = async (link: string, { ago = '1 minute', automatic = false } = {}) => {
  const { id } = await db
    .selectFrom('sentEmails')
    .select('id')
    .orderBy('startedAt', 'desc')
    .limit(1)
    .executeTakeFirstOrThrow();
  await db
    .insertInto('emailClicks')
    .values({ sentId: id, number: 1, link, automatic, at: sql`now() - ${ago}::interval` })
    .execute();
};

/** An email, an hour of waiting, and a split on what someone did with the email. */
const all = async () => [
  step('email', 'email', { email: await addEmail() }),
  step('wait', 'wait', hour),
  step(
    ...(['split', 'response'] as const),
    { step: 'email', paths: [{ id: 'click', did: 'clicked' }] },
    paths('click', 'else'),
  ),
];
const results = (id: string, query = '') => answer(admin(`${path}/${id}/results?${query}`));
const listed = (id: string, query = '') => answer(admin(`${path}/${id}/people?${query}`));

test('the results say what the runs did, where they are and what the email did', async () => {
  const { id, form, email } = await start(await all());
  await run();
  await click(site);
  await click(`${site}/all`, { automatic: true });
  await letTimePass(id, '2 hours');
  await run();
  await fillIn(form, { email: 'bo@example.com' });
  await run();

  const found = await results(id);
  expect(found).toMatchObject({ runs: 2, people: 2, runsNow: 1, spam: 0, atEnd: 0 });
  expect(found.steps).toEqual({
    email: { done: 2, waiting: 0, full: 0, failed: 0, paths: {} },
    wait: { done: 1, waiting: 1, full: 0, failed: 0, paths: {} },
    split: { done: 1, waiting: 0, full: 0, failed: 0, paths: { click: 1 } },
  });
  expect(found.emails).toEqual({
    email: {
      ...{ sent: 2, notSent: 0, test: 0, followsClicks: 2, followsOpens: 2 },
      ...{ clicked: 1, opened: 0, unsubscribed: 0 },
    },
  });
  expect(found.left).toEqual([{ reason: 'end', step: 'split', runs: 1 }]);

  const here = await listed(id, 'step=wait');
  expect(here.people.map(({ contact }: Json) => contact.name)).toEqual(['bo@example.com']);
  expect(here.people[0].dueAt > here.people[0].since).toBe(true);
  expect((await listed(id)).people).toHaveLength(2);
  expect((await listed(id, 'now=true')).people).toHaveLength(1);
  expect(await listed(id, 'limit=1')).toMatchObject({ people: [{}], more: true });

  const { id: contact } = await db
    .selectFrom('contacts')
    .select('id')
    .where('email', '=', email)
    .executeTakeFirstOrThrow();
  const [way] = await answer(admin(`${path}/${id}/people/${contact}`));
  expect(way).toMatchObject({ version: 1, reason: 'end', step: null });
  expect(way.steps.map(({ step, path }: Json) => [step.id, path])).toEqual([
    ['email', undefined],
    ['split', 'click'],
  ]);
});

test('the results are about one version and one period, and a deleted contact stays in the total', async () => {
  const { id, email } = await start(await all());
  await run();
  await letTimePass(id, '10 days');
  expect(await results(id, 'days=7')).toMatchObject({ runs: 0, steps: {}, emails: {} });
  expect(await results(id, 'days=30')).toMatchObject({ runs: 1, runsNow: 1 });
  expect(await results(id, 'version=1')).toMatchObject({ runs: 1 });
  expect(await results(id, 'version=2')).toMatchObject({ runs: 0 });
  await db.deleteFrom('contacts').where('email', '=', email).execute();
  expect(await results(id)).toMatchObject({ runs: 1, people: 1, runsNow: 0, steps: {} });
  expect(await results(id, 'days=30')).toMatchObject({ runs: 0 });
});

test('a step that does not work is counted apart from who waits', async () => {
  const { id } = await start(await all());
  await db
    .updateTable('campaignRuns')
    .set({ failed: true, step: 'email', problem: 'no' })
    .where('campaignId', '=', id)
    .execute();
  expect((await results(id)).steps.email).toMatchObject({ waiting: 0, failed: 1 });
  const { people } = await listed(id, 'step=email');
  expect(people).toMatchObject([{ failed: true, dueAt: null }]);
});

test('a campaign or contact that does not exist has no results', async () => {
  const nobody = crypto.randomUUID();
  expect((await admin(`${path}/${nobody}/results`)).status).toBe(404);
  expect((await admin(`${path}/${nobody}/people`)).status).toBe(404);
  const { id } = await make([step('wait', 'wait', hour)]);
  expect((await admin(`${path}/${id}/people/${nobody}`)).status).toBe(404);
});

test('nobody learns the value of a sensitive field from where someone is', async () => {
  const field = { name: 'diet', title: 'Diet', type: 'text', sensitive: true };
  await answer(admin('/auth/api/contact-fields', { json: field }), 201);
  const rules = { match: 'all', rules: [{ on: 'contact:diet', is: 'is', value: 'no nuts' }] };
  const { id, email } = await start([
    step(
      'split',
      'split',
      { paths: [{ id: 'nuts', name: 'Nuts', rules }] },
      {
        paths: [
          { id: 'nuts', steps: [step('a', 'wait', hour)] },
          { id: 'else', steps: [step('b', 'wait', hour)] },
        ],
      },
    ),
  ]);
  await run();
  expect((await listed(id, 'step=b')).people).toMatchObject([{ contact: { name: email } }]);
  const marketer = await vocator.logInWithRole({ 'contacts.view': 'all', 'campaigns.view': 'all' });
  const seen = async (query: string) =>
    (await answer(marketer(`${path}/${id}/people?${query}`))).people;
  expect(await seen('step=b')).toMatchObject([{ contact: null, hidden: true, step: null }]);
  expect(await seen('')).toMatchObject([{ contact: { name: email }, hidden: true, step: null }]);
  const nobody = await vocator.logInWithRole({ 'campaigns.view': 'all' });
  expect((await nobody(`${path}/${id}/people`)).status).toBe(403);
});

test('an email that test mode held back is counted apart', async () => {
  await setTestMode(admin, []);
  const { id } = await start([step('email', 'email', { email: await addEmail() })]);
  await run();
  const { emails } = await results(id);
  await setTestMode(admin, undefined, { pause: false });
  expect(emails.email).toMatchObject({ sent: 0, notSent: 0, test: 1 });
});
