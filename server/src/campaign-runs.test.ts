import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import type { Email } from '@vocator/emails';

import { runBackground } from './background-commands.ts';
import type { CampaignContent, CampaignStep } from './campaign-content.ts';
import type { Content } from './email-content.ts';
import { formAfter, formTexts, type FormBlock } from './form-content.ts';
import { createVisits } from './form-visits.ts';
import type { Failure } from './mail.ts';
import type { Rule } from './rules.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, testSecret, type Send } from './testing.ts';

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
async function expectRefused(response: Promise<Response>, status: number, code: string) {
  const answered = await response;
  expect([answered.status, (await answered.json()).code]).toEqual([status, code]);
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

const words: Content = {
  format: 3,
  subject: [
    { type: 'text', text: 'About ' },
    { type: 'field', field: 'entry:course', fallback: 'our courses' },
  ],
  preview: [],
  blocks: [
    {
      ...{ id: 'text', type: 'text' },
      lines: [
        {
          text: [
            { type: 'text', text: 'It starts on ' },
            { type: 'field', field: 'entry:start', fallback: 'a day that you choose' },
          ],
        },
      ],
    },
  ],
};
async function addEmail(kind = 'service') {
  const emails = '/auth/api/emails';
  const { id } = await answer(admin(emails, { json: { name: 'Your brochure', kind } }), 201);
  const { revision } = await answer(admin(`${emails}/${id}`));
  const to = newRevision();
  const json = { name: 'Your brochure', content: words, from: [revision], to };
  await answer(admin(`${emails}/${id}`, { method: 'PUT', json }));
  expect((await admin(`${emails}/${id}/publish`, { json: { revision: to, note: '' } })).ok).toBe(
    true,
  );
  return id as string;
}

const step = (id: string, type: string, settings: object = {}, more: object = {}) =>
  ({ id, type, settings, ...more }) as CampaignStep;
const hour = { for: 'period', amount: 1, unit: 'hours' };

async function save(id: string, steps: CampaignStep[], start: object, more: object = {}) {
  const { revision } = await answer(admin(`${path}/${id}`));
  const to = newRevision();
  const content = { format: 1, start: { type: 'form', ...start }, steps, ...more };
  await answer(admin(`${path}/${id}`, { method: 'PUT', json: { content, from: [revision], to } }));
  return to;
}
const goLive = (id: string, revision: string, more = {}, from = admin) =>
  from(`${path}/${id}/live`, { json: { revision, ...more } });

/** A campaign that is live. */
async function start(
  steps: CampaignStep[],
  options: Partial<CampaignContent['start'] & { type: 'form' }> = {},
  more: object = {},
) {
  const form = options.form ?? (await addForm());
  const json = { name: 'Brochure follow-up', start: { type: 'form', form } };
  const { id } = await answer(admin(path, { json }), 201);
  const revision = await save(id, steps, { form, ...options }, more);
  await answer(goLive(id, revision));
  return { id: id as string, form };
}

const log = { log: vi.fn(), error: vi.fn() };
const run = () => vocator.app.campaigns.run(new AbortController().signal, log);
/** As if everything that waits has waited long enough. */
const letTimePass = () =>
  db
    .updateTable('campaignRuns')
    .set({ dueAt: sql`now() - interval '1 second'` })
    .where('dueAt', 'is not', null)
    .execute();
const runs = (campaign: string) =>
  db
    .selectFrom('campaignRuns')
    .select(['id', 'contactId', 'step', 'reason', 'failed', 'problem', 'tries', 'dueAt'])
    .where('campaignId', '=', campaign)
    .orderBy('startedAt')
    .execute();
const did = async (campaign: string) =>
  (
    await db
      .selectFrom('campaignRunSteps')
      .innerJoin('campaignRuns', 'campaignRuns.id', 'runId')
      .select(['campaignRunSteps.step', 'path'])
      .where('campaignId', '=', campaign)
      .orderBy('startedAt')
      .orderBy('at')
      .execute()
  ).map(({ step, path }) => (path ? `${step}>${path}` : step));
let people = 0;
const newPerson = () => `ada${++people}@example.com`;

test('a form starts the campaign, and the command does the steps', async () => {
  const email = await addEmail();
  const { id, form } = await start([step('wait', 'wait', hour), step('email', 'email', { email })]);
  const to = newPerson();
  await fillIn(form, { email: to, course: 'pottery', start: '2027-03-01' });
  const [begun] = await runs(id);
  // The visitor did not wait for a step.
  expect(begun).toMatchObject({ step: 'wait', reason: null });
  expect(sure(sure(begun).dueAt).getTime()).toBeGreaterThan(Date.now() + 59 * 60_000);
  expect(await run()).toBe(true);
  expect(mails).toEqual([]);
  await letTimePass();
  await run();
  expect(mails).toMatchObject([{ to, subject: 'About Pottery for all' }]);
  expect(sure(mails[0]).text).toContain('It starts on 1 March 2027');
  expect(await runs(id)).toMatchObject([{ step: null, reason: 'end' }]);
  expect(await did(id)).toEqual(['wait', 'email']);
  // Everything is done once.
  await run();
  expect(mails).toHaveLength(1);
});

test('does every step at once, also when the clock of the database is behind', async () => {
  const email = await addEmail();
  const { id, form } = await start([
    ...[step('one', 'email', { email }), step('two', 'email', { email })],
  ]);
  await fillIn(form, { email: newPerson() });
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 5000 });
  await run().finally(() => vi.useRealTimers());
  expect(await did(id)).toEqual(['one', 'two']);
});

test('five entries are five runs, unless the campaign says otherwise', async () => {
  const form = await addForm();
  const steps = [step('wait', 'wait', hour)];
  const many = await start(steps, { form });
  const single = await start(steps, { form, single: true });
  const once = await start(steps, { form, once: true });
  const email = newPerson();
  const count = async () =>
    Promise.all([many, single, once].map(async ({ id }) => (await runs(id)).length));
  await fillIn(form, { email });
  await fillIn(form, { email });
  expect(await count()).toEqual([2, 1, 1]);
  await letTimePass();
  await run();
  await fillIn(form, { email });
  expect(await count()).toEqual([3, 2, 1]);
  // Also over versions.
  await answer(goLive(once.id, await save(once.id, steps, { form, once: true })));
  await fillIn(form, { email });
  await fillIn(form, { email: newPerson() });
  expect(await count()).toEqual([5, 3, 2]);
});

test('an entry without a contact and suspected spam start nothing', async () => {
  const { id, form } = await start([step('wait', 'wait', hour)]);
  await fillIn(form, { email: newPerson(), _extra: 'x' });
  await db.deleteFrom('campaignRuns').execute();
  const entry = await db
    .insertInto('formEntries')
    .values({
      ...{
        formId: form,
        contactId: null,
        answers: { email: newPerson() },
        labels: {},
        consents: {},
      },
      ...{ fields: {}, problem: null, spam: ['links'], address: null, network: null, page: null },
      ...{ utm: {}, visit: crypto.randomUUID() },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  expect(await runs(id)).toEqual([]);
  // Someone says that it is not spam after all.
  await answer(admin(`/auth/api/forms/${form}/entries/${entry.id}/not-spam`, { json: {} }));
  expect(await runs(id)).toHaveLength(1);
});

const rules = (...rules: Rule[]) => ({ match: 'all' as const, rules });
const splitOn = (rule: Rule, yes: CampaignStep[], no: CampaignStep[], to?: string) =>
  step(
    'split',
    'split',
    { paths: [{ id: 'yes', rules: rules(rule) }] },
    {
      paths: [
        { id: 'yes', steps: yes },
        { id: 'else', steps: no, ...(to && { to }) },
      ],
    },
  );

test('a split looks at the answers of the entry and at the contact', async () => {
  const wait = (id: string) => step(id, 'wait', { ...hour, amount: 1 });
  const form = await addForm();
  const course = await start(
    [splitOn({ on: 'entry:course', is: 'any', value: ['pottery'] }, [wait('a')], [])],
    { form },
  );
  const day = await start(
    [splitOn({ on: 'entry:start', is: 'before', value: '2027-06-01' }, [wait('a')], [])],
    { form },
  );
  const name = await start(
    [
      splitOn(
        { on: 'contact:first_name', is: 'starts', value: 'a' },
        [wait('a')],
        [wait('b')],
        'a',
      ),
    ],
    { form },
  );
  await fillIn(form, { email: newPerson(), name: 'Ada', course: 'pottery', start: '2027-08-01' });
  await fillIn(form, { email: newPerson(), name: 'Bo', start: '2027-03-01' });
  // The split looks at how the contact is now.
  await db
    .updateTable('contacts')
    .set({ firstName: 'Zoe' })
    .where('firstName', '=', 'Ada')
    .execute();
  await run();
  expect(await did(course.id)).toEqual(['split>yes', 'split>else']);
  expect(await did(day.id)).toEqual(['split>else', 'split>yes']);
  expect(await did(name.id)).toEqual(['split>else', 'split>else']);
  await letTimePass();
  await run();
  await letTimePass();
  await run();
  // The other path goes on at a step of the first one.
  expect(await did(name.id)).toEqual(['split>else', 'b', 'a', 'split>else', 'b', 'a']);
});

test('chance divides people, and Leave campaign ends the run', async () => {
  const random = step(
    'random',
    'random',
    {
      paths: [
        { id: 'a', percent: 99 },
        { id: 'b', percent: 1 },
      ],
    },
    {
      paths: [
        { id: 'a', steps: [step('out', 'leave')] },
        { id: 'b', steps: [step('out-b', 'leave')] },
      ],
    },
  );
  const { id, form } = await start([random]);
  await fillIn(form, { email: newPerson() });
  await run();
  expect(await runs(id)).toMatchObject([{ step: null, reason: 'leave' }]);
  expect((await did(id))[0]).toMatch(/^random>[ab]$/);
});

test('people can stay at the end of their path', async () => {
  const { id, form } = await start([step('wait', 'wait', hour)], {}, { stay: true });
  await fillIn(form, { email: newPerson() });
  await letTimePass();
  await run();
  expect(await runs(id)).toMatchObject([{ step: null, reason: null }]);
  await answer(admin(`${path}/${id}/stop`, { json: { endRuns: true } }));
  expect(await runs(id)).toMatchObject([{ reason: 'stopped' }]);
});

test('a campaign goes live as a new version, and whoever is in it finishes the old one', async () => {
  const form = await addForm();
  const { id } = await start([step('old', 'wait', hour)], { form });
  await fillIn(form, { email: newPerson() });
  const revision = await save(id, [step('new', 'wait', hour)], { form });
  expect((await answer(admin(`${path}/${id}`))).state).toMatchObject({
    ...{ status: 'live', version: 1, changed: true },
  });
  // Nothing changes for new people until it is live.
  await fillIn(form, { email: newPerson() });
  expect(await answer(goLive(id, revision))).toEqual({ version: 2 });
  await fillIn(form, { email: newPerson() });
  expect((await runs(id)).map(({ step }) => step)).toEqual(['old', 'old', 'new']);
  const versions = `${path}/${id}/versions`;
  expect(await answer(admin(versions))).toMatchObject([
    { number: 2, isLive: true, runs: 1, runsNow: 1, people: 1 },
    { number: 1, isLive: false, runs: 2, runsNow: 2, people: 2 },
  ]);
  expect((await answer(admin(`${versions}/1`))).content.steps).toMatchObject([{ id: 'old' }]);
  await letTimePass();
  await run();
  expect(await did(id)).toEqual(['old', 'old', 'new']);
  // Or the old ones end right away.
  await fillIn(form, { email: newPerson() });
  await answer(
    goLive(id, await save(id, [step('newer', 'wait', hour)], { form }), { endOlder: true }),
  );
  expect((await runs(id)).at(-1)).toMatchObject({ reason: 'new-version' });
});

test('after a stop nobody starts, and people finish or stop', async () => {
  const { id, form } = await start([step('wait', 'wait', hour)]);
  await fillIn(form, { email: newPerson() });
  await answer(admin(`${path}/${id}/stop`, { json: { endRuns: false } }));
  await fillIn(form, { email: newPerson() });
  expect(await runs(id)).toHaveLength(1);
  expect((await answer(admin(`${path}/${id}`))).state).toMatchObject({ status: 'stopped' });
  await letTimePass();
  await run();
  expect(await runs(id)).toMatchObject([{ reason: 'end' }]);
});

test('only a finished campaign goes live, by who may do that', async () => {
  const email = await addEmail();
  const form = await addForm();
  const json = { name: 'Brochure', start: { type: 'form', form } };
  const { id } = await answer(admin(path, { json }), 201);
  await expectRefused(goLive(id, await save(id, [], { form })), 409, 'campaign-problems');
  const revision = await save(id, [step('email', 'email', { email })], { form });
  await expectRefused(goLive(id, newRevision()), 409, 'draft-changed');
  const views = { 'campaigns.view': 'all', 'emails.view': 'all' } as const;
  const editor = await vocator.logInWithRole({ ...views, 'campaigns.edit': 'all' });
  expect((await goLive(id, revision, {}, editor)).status).toBe(403);
  const runner = await vocator.logInWithRole({ ...views, 'campaigns.run': 'all' });
  expect((await goLive(id, revision, {}, runner)).status).toBe(200);
});

test('nobody can delete what a live campaign needs, or the campaign itself', async () => {
  const email = await addEmail();
  const { id, form } = await start([step('wait', 'wait', hour), step('email', 'email', { email })]);
  const remove = { method: 'DELETE' };
  await expectRefused(admin(`/auth/api/emails/${email}`, remove), 409, 'campaign-live');
  await expectRefused(admin(`/auth/api/forms/${form}`, remove), 409, 'campaign-live');
  await expectRefused(admin(`${path}/${id}`, remove), 409, 'campaign-live');
  await fillIn(form, { email: newPerson() });
  await answer(admin(`${path}/${id}/stop`, { json: { endRuns: false } }));
  // Someone still gets this email.
  await expectRefused(admin(`/auth/api/emails/${email}`, remove), 409, 'campaign-live');
  await answer(admin(`${path}/${id}/stop`, { json: { endRuns: true } }));
  expect((await admin(`/auth/api/emails/${email}`, remove)).status).toBe(200);
});

test('someone who got enough marketing emails waits for the next one', async () => {
  const limitTo = async (emails: number) => {
    const { limit } = await answer(admin('/auth/api/mail'));
    const json = { emails: String(emails), days: '7', version: limit.version };
    await answer(admin('/auth/api/mail/limit', { method: 'PUT', json }));
  };
  const service = await addEmail();
  const first = await addEmail('marketing');
  const second = await addEmail('marketing');
  // Only on the day of the week that it was yesterday, so never on the day that there is room again.
  const yesterday = ((new Date().getUTCDay() + 5) % 7) + 1;
  const when = { type: 'now', only: { days: [yesterday], from: '', to: '' } };
  await limitTo(1);
  const { id, form } = await start([
    ...[step('service', 'email', { email: service }), step('first', 'email', { email: first })],
    step('second', 'email', { email: second }),
    step('third', 'email', { email: second }, { when }),
  ]);
  await fillIn(form, { email: newPerson() });
  await run();
  expect(await did(id)).toEqual(['service', 'first']);
  const waits = async () =>
    db
      .selectFrom('campaignRuns')
      .select(['step', 'dueAt', 'fullUntil', 'failed', 'contactId'])
      .where('campaignId', '=', id)
      .executeTakeFirstOrThrow();
  const waiting = await waits();
  const inDays = (days: number) => {
    const day = new Date();
    day.setUTCHours(0, 0, 0, 0);
    return new Date(day.getTime() + days * 86_400_000);
  };
  expect(waiting).toMatchObject({ step: 'second', fullUntil: inDays(7), failed: false });
  // It looks more often, because the limit can change.
  expect(sure(waiting.dueAt).getTime()).toBeLessThan(Date.now() + 61 * 60_000);
  const { steps } = await answer(admin(`${path}/${id}/results`));
  expect(steps.second).toMatchObject({ waiting: 1, full: 1 });
  // Nothing stays behind that `email:send` could send at another moment.
  const count = async () =>
    (
      await db
        .selectFrom('sentEmails')
        .select('id')
        .where('contactId', '=', waiting.contactId)
        .execute()
    ).length;
  expect(await count()).toBe(2);
  await letTimePass();
  await run();
  expect(await waits()).toMatchObject({ step: 'second', fullUntil: inDays(7) });
  // As if the first one was a week ago. The third one also has to fit its days.
  await sql`update sent_emails set started_at = started_at - interval '7 days'`.execute(db);
  await letTimePass();
  await run();
  expect(await did(id)).toEqual(['service', 'first', 'second']);
  expect(await waits()).toMatchObject({ step: 'third', fullUntil: null });
  await limitTo(0);
  expect(await count()).toBe(3);
});

test('two campaigns at the same moment never send too many together', async () => {
  const { limit } = await answer(admin('/auth/api/mail'));
  const json = { emails: '1', days: '7', version: limit.version };
  await answer(admin('/auth/api/mail/limit', { method: 'PUT', json }));
  const form = await addForm();
  const email = await addEmail('marketing');
  const made = [
    await start([step('email', 'email', { email })], { form }),
    await start([step('email', 'email', { email })], { form }),
  ];
  await fillIn(form, { email: newPerson() });
  await run();
  expect(mails).toHaveLength(1);
  const ended = await Promise.all(made.map(async ({ id }) => sure((await runs(id))[0]).reason));
  expect(ended.toSorted()).toEqual(['end', null]);
  // Without a limit, the other one goes out the next time that it looks.
  const { limit: now } = await answer(admin('/auth/api/mail'));
  const none = { emails: '0', days: '7', version: now.version };
  await answer(admin('/auth/api/mail/limit', { method: 'PUT', json: none }));
  await letTimePass();
  await run();
  expect(mails).toHaveLength(2);
});

test('an email that has to wait holds the run, and one that is refused does not', async () => {
  const email = await addEmail();
  const { id, form } = await start([step('email', 'email', { email }), step('wait', 'wait', hour)]);
  await fillIn(form, { email: newPerson() });
  failure = { problem: 'limit', forNow: true };
  await run();
  const [waiting] = await runs(id);
  expect(waiting).toMatchObject({ step: 'email', failed: false });
  expect(sure(sure(waiting).dueAt).getTime()).toBeGreaterThan(Date.now());
  failure = undefined;
  await db
    .updateTable('sentEmails')
    .set({ tryAt: sql`now()` })
    .execute();
  await runBackground('email:send', {
    ...{ db, signal: new AbortController().signal, activityDays: 31, log },
    openApp: async () => vocator.app,
  });
  await letTimePass();
  await run();
  expect(mails).toHaveLength(1);
  expect(await runs(id)).toMatchObject([{ step: 'wait' }]);
  await fillIn(form, { email: newPerson() });
  failure = { problem: 'recipient', forNow: false };
  await run();
  expect((await runs(id)).map(({ step }) => step)).toEqual(['wait', 'wait']);
  // An address that does not work is about one person too, also the next time.
  const gone = newPerson();
  await fillIn(form, { email: gone });
  failure = { ...failure, bounce: { reason: 'no-mailbox', permanent: true } };
  await run();
  failure = undefined;
  await fillIn(form, { email: gone });
  await run();
  expect((await runs(id)).map(({ failed }) => failed)).toEqual([false, false, false, false]);
  expect(mails).toHaveLength(1);
  // This is not about one person, so someone has to look at it.
  await fillIn(form, { email: newPerson() });
  failure = { problem: 'key', forNow: false };
  expect(await run()).toBe(false);
  expect((await runs(id)).at(-1)).toMatchObject({ step: 'email', failed: true, problem: 'key' });
});

test('days and hours can be those of the contact', async () => {
  const at = { type: 'after', amount: 1, unit: 'days', time: '09:00', ownZone: true };
  const { id, form } = await start([
    step(
      'leave',
      'random',
      {
        paths: [
          { id: 'a', percent: 50 },
          { id: 'b', percent: 50 },
        ],
      },
      {
        when: at,
        paths: [
          { id: 'a', steps: [] },
          { id: 'b', steps: [] },
        ],
      },
    ),
  ]);
  const to = newPerson();
  await db
    .insertInto('contacts')
    .values({ email: to, fields: JSON.stringify({ time_zone: 'Asia/Tokyo' }) })
    .execute();
  await fillIn(form, { email: to });
  await fillIn(form, { email: newPerson() });
  const hours = (await runs(id)).map(({ dueAt }) => sure(dueAt).toISOString().slice(11, 16));
  // Tokyo is always nine hours ahead. The other one has the time zone of Vocator.
  expect(hours).toEqual(['00:00', '09:00']);
});

test('runs go along when contacts become one, and go away with the contact', async () => {
  const { id, form } = await start([step('wait', 'wait', hour)]);
  await fillIn(form, { email: newPerson() });
  const { contactId } = sure((await runs(id))[0]);
  const other = await db
    .insertInto('contacts')
    .values({ email: newPerson() })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db.transaction().execute(async (transaction) => {
    await transaction
      .updateTable('campaignRuns')
      .set({ contactId: other.id })
      .where('contactId', '=', contactId)
      .execute();
  });
  await db.deleteFrom('contacts').where('id', '=', other.id).execute();
  expect(await runs(id)).toEqual([]);
  // Only how many there were stays.
  expect((await answer(admin(`${path}/${id}`))).state.counts).toMatchObject({
    runs: 1,
    runsNow: 0,
  });
});

test('the timeline has one item for a run, and hides what a sensitive field gives away', async () => {
  const field = { name: 'diet', title: 'Diet', type: 'text', sensitive: true };
  await answer(admin('/auth/api/contact-fields', { json: field }), 201);
  const nuts = splitOn({ on: 'contact:diet', is: 'is', value: 'no nuts' }, [], []);
  const { id, form } = await start([step('wait', 'wait', hour), { ...nuts, name: 'Nuts?' }]);
  await fillIn(form, { email: newPerson() });
  await letTimePass();
  await run();
  const { contactId } = sure((await runs(id))[0]);
  const read = async (send: Send) => {
    const { events, counts } = await answer(send(`/auth/api/contacts/${contactId}/events`));
    expect(counts.campaigns).toBe(1);
    return events.find(({ kind }: { kind: string }) => kind === 'campaign.started');
  };
  const all = await read(admin);
  expect(all.details).toMatchObject({
    campaign: { id, name: 'Brochure follow-up' },
    form: { name: 'Request a brochure' },
  });
  // Waiting is not in it.
  expect(all.run).toMatchObject({ campaign: id, version: 1, reason: 'end' });
  expect(all.run.steps).toMatchObject([{ step: { name: 'Nuts?' }, path: 'else' }]);
  const marketer = await vocator.logInWithRole({ 'contacts.view': 'all', 'campaigns.view': 'all' });
  const [hidden] = (await read(marketer)).run.steps;
  expect(hidden).toMatchObject({ hidden: true, step: { settings: {} } });
  expect(hidden.path).toBeUndefined();
  const visitor = await read(await vocator.logInWithRole({ 'contacts.view': 'all' }));
  expect(visitor.run).toBeUndefined();
  expect(visitor.details.campaign).toEqual({ name: 'Brochure follow-up' });
});

test('when two contacts become one, the run goes on for the one that stays', async () => {
  const { id, form } = await start([
    step('wait', 'wait', hour),
    step('mail', 'email', { email: await addEmail() }),
  ]);
  const email = newPerson();
  await fillIn(form, { email });
  const [started] = await runs(id);
  const kept = `kept-${email}`;
  const { id: other } = await answer(admin('/auth/api/contacts', { json: { email: kept } }), 201);
  const contacts = await db
    .selectFrom('contacts')
    .select(['id', 'changedAt'])
    .where('id', 'in', [sure(started).contactId, other])
    .execute();
  const json = { contacts, main: { email: other } };
  const { id: contactId } = await answer(admin('/auth/api/contacts/merge', { json }));
  await letTimePass();
  await run();
  expect(await runs(id)).toMatchObject([{ contactId, reason: 'end' }]);
  expect(mails).toMatchObject([{ to: kept }]);
});

test('a split compares an answer with the contact, and looks at other campaigns', async () => {
  const form = await addForm();
  const wait = (id: string) => step(id, 'wait', hour);
  const other = await start([wait('w')]);
  const splits = (rule: Rule) => start([splitOn(rule, [wait('yes')], [wait('no')])], { form });
  const same = await splits({ on: 'entry:name', is: 'same', value: 'contact:first_name' });
  const differs = await splits({ on: 'entry:name', is: 'differs', value: 'contact:first_name' });
  const isIn = await splits({ on: 'campaign', is: 'any', value: [other.id] });
  const isNot = await splits({ on: 'campaign', is: 'none', value: [other.id] });
  const through = await splits({ on: 'campaign-done', is: 'any', value: [other.id] });
  const at = async (...campaigns: { id: string }[]) =>
    (await Promise.all(campaigns.map(async ({ id }) => sure((await runs(id)).at(-1)).step))).join(
      ' ',
    );

  const [ada, bo] = [newPerson(), newPerson()];
  await fillIn(other.form, { email: ada });
  await fillIn(form, { email: ada, name: 'Ada' });
  await db.updateTable('contacts').set({ firstName: 'ADA ' }).where('email', '=', ada).execute();
  await run();
  expect(await at(same, differs, isIn, isNot, through)).toBe('yes no yes no no');

  await letTimePass();
  await run();
  await db.updateTable('contacts').set({ firstName: 'Eva' }).where('email', '=', ada).execute();
  await fillIn(form, { email: ada });
  await run();
  // An answer that is not there is not the same as anything.
  expect(await at(same, differs, isIn, isNot, through)).toBe('no yes no yes yes');
  await fillIn(form, { email: bo });
  await run();
  expect(await at(isIn, isNot, through)).toBe('no yes no');

  // The rules of a live campaign need the other one.
  await answer(admin(`${path}/${other.id}/stop`, { json: { endRuns: true } }));
  await expectRefused(admin(`${path}/${other.id}`, { method: 'DELETE' }), 409, 'campaign-live');
  const { names } = await answer(admin(`${path}/uses?type=campaign&id=${other.id}`));
  expect(names).toHaveLength(3);
});

test('a campaign that looks at itself does not count the run that asks', async () => {
  const { id, form } = await start([step('wait', 'wait', hour)]);
  const { revision, draft } = await answer(admin(`${path}/${id}`));
  const to = newRevision();
  const again = splitOn(
    { on: 'campaign', is: 'any', value: [id] },
    [step('yes', 'wait', hour)],
    [],
  );
  const content = { ...draft, steps: [again] };
  await answer(admin(`${path}/${id}`, { method: 'PUT', json: { content, from: [revision], to } }));
  await answer(admin(`${path}/${id}/live`, { json: { revision: to, endOlder: true } }));
  const email = newPerson();
  await fillIn(form, { email });
  await run();
  expect(await runs(id)).toMatchObject([{ step: null, reason: 'end' }]);
});

const act = (id: string, what: string, json: object = {}) =>
  answer(admin(`${path}/${id}/${what}`, { json }));
const stateOf = async (id: string) => (await answer(admin(`${path}/${id}`))).state;
/** As if the pause began this many minutes earlier. */
const pausedFor = (id: string, minutes: number) =>
  db
    .updateTable('campaigns')
    .set({ pausedAt: sql`now() - ${minutes} * interval '1 minute'` })
    .where('id', '=', id)
    .execute();
const logged = async (id: string) =>
  (
    await db
      .selectFrom('activity')
      .select('kind')
      .where('subjectId', '=', id)
      .orderBy('at')
      .orderBy('id')
      .execute()
  ).map(({ kind }) => kind);

test('nothing happens during a pause, and what comes in is kept', async () => {
  const { id, form } = await start([step('wait', 'wait', hour), step('last', 'wait', hour)]);
  await fillIn(form, { email: newPerson() });
  await act(id, 'pause');
  await act(id, 'pause');
  await pausedFor(id, 90);
  await letTimePass();
  await fillIn(form, { email: newPerson() });
  await run();
  expect(await runs(id)).toMatchObject([{ step: 'wait' }]);
  expect(await stateOf(id)).toMatchObject({
    status: 'paused',
    pause: { by: expect.any(String), reason: null, waited: 1, kept: 1 },
  });
  await act(id, 'continue', { waitLonger: false, startKept: true });
  await run();
  expect(await runs(id)).toMatchObject([{ step: 'last' }, { step: 'wait' }]);
  expect(await stateOf(id)).toMatchObject({ status: 'live', pause: null });
  expect((await logged(id)).slice(-2)).toEqual(['campaign.paused', 'campaign.continued']);
});

test('waits can last longer by the time of the pause, and kept entries can be left out', async () => {
  const { id, form } = await start([step('wait', 'wait', hour)]);
  await fillIn(form, { email: newPerson() });
  const [before] = await runs(id);
  await act(id, 'pause');
  await pausedFor(id, 90);
  await fillIn(form, { email: newPerson() });
  await act(id, 'continue', { waitLonger: true, startKept: false });
  await run();
  const after = await runs(id);
  expect(after).toHaveLength(1);
  const longer = sure(sure(after[0]).dueAt).getTime() - sure(sure(before).dueAt).getTime();
  expect(Math.round(longer / 60_000)).toBe(90);
  // Nothing starts later either.
  expect(await db.selectFrom('campaignKeptStarts').selectAll().execute()).toEqual([]);
});

test('trying again during a pause does not count as a wait', async () => {
  const { id, form } = await start([step('email', 'email', { email: await addEmail() })]);
  await fillIn(form, { email: newPerson() });
  failure = { problem: 'key', forNow: false };
  await run();
  failure = undefined;
  await act(id, 'pause');
  await pausedFor(id, 90);
  await act(id, 'failed', { what: 'again', which: { version: 1, step: 'email' } });
  expect((await stateOf(id)).pause).toMatchObject({ waited: 0 });
  await act(id, 'continue', { waitLonger: true, startKept: true });
  await run();
  expect(mails).toHaveLength(1);
  expect(await runs(id)).toMatchObject([{ reason: 'end' }]);
});

test('stopping a campaign that is paused ends the pause', async () => {
  const { id, form } = await start([step('wait', 'wait', hour)]);
  await fillIn(form, { email: newPerson() });
  await act(id, 'pause');
  await fillIn(form, { email: newPerson() });
  await act(id, 'stop', { endRuns: false });
  await letTimePass();
  await run();
  expect(await stateOf(id)).toMatchObject({ status: 'stopped', pause: null });
  expect(await runs(id)).toMatchObject([{ reason: 'end' }]);
  await expectRefused(admin(`${path}/${id}/pause`, { json: {} }), 409, 'campaign-not-live');
});

test('someone tries a failed step again, skips it or ends the run', async () => {
  const email = await addEmail();
  const { id, form } = await start([step('email', 'email', { email }), step('wait', 'wait', hour)]);
  const to = [newPerson(), newPerson(), newPerson()];
  for (const email of to) {
    await fillIn(form, { email });
  }
  failure = { problem: 'key', forNow: false };
  await run();
  const [group] = await answer(admin(`${path}/${id}/failed`));
  expect(group).toMatchObject({ version: 1, runs: 3, step: { id: 'email', type: 'email' } });
  expect(group.people).toHaveLength(3);
  expect(group.people[0]).toMatchObject({ problem: 'key', contact: { name: expect.any(String) } });
  failure = undefined;

  const [first, second] = await runs(id);
  await act(id, 'failed', { what: 'skip', which: { run: sure(first).id } });
  await act(id, 'failed', { what: 'end', which: { run: sure(second).id } });
  const which = { version: 1, step: 'email' };
  expect(await act(id, 'failed', { what: 'again', which })).toEqual({ runs: 1 });
  await run();
  expect(await runs(id)).toMatchObject([
    { step: 'wait', failed: false },
    { reason: 'failed' },
    { step: 'wait', failed: false },
  ]);
  // Only the one that was tried again got the email.
  expect(mails.map(({ to }) => to)).toEqual([to[2]]);
  expect(await act(id, 'failed', { what: 'again', which })).toEqual({ runs: 0 });
  expect((await logged(id)).slice(-3)).toEqual([
    'campaign.failed-skipped',
    'campaign.failed-ended',
    'campaign.failed-again',
  ]);
  const { events } = await answer(admin(`/auth/api/contacts/${sure(first).contactId}/events`));
  const started = events.find(({ kind }: { kind: string }) => kind === 'campaign.started');
  expect(started.run.steps).toMatchObject([{ step: { id: 'email' }, skipped: true }]);
});

test('who may not see contacts does not see who failed or why', async () => {
  const { id, form } = await start([step('email', 'email', { email: await addEmail() })]);
  await fillIn(form, { email: newPerson() });
  failure = { problem: 'key', forNow: false };
  await run();
  const viewer = await vocator.logInWithRole({ 'campaigns.view': 'all' });
  const [group] = await answer(viewer(`${path}/${id}/failed`));
  expect(group.people).toMatchObject([{ contact: null, problem: null }]);
  const json = { what: 'end', which: { version: 1, step: 'email' } };
  expect((await viewer(`${path}/${id}/failed`, { json })).status).toBe(403);
  expect((await viewer(`${path}/${id}/pause`, { json: {} })).status).toBe(403);
});

test('a campaign pauses by itself when a step fails for many', async () => {
  const { id, form } = await start([step('email', 'email', { email: await addEmail() })]);
  for (let count = 0; count < 22; count++) {
    await fillIn(form, { email: newPerson() });
  }
  failure = { problem: 'key', forNow: false };
  await run();
  // The last two are still waiting.
  expect((await runs(id)).filter(({ failed }) => failed)).toHaveLength(20);
  const { status, pause } = await stateOf(id);
  expect({ status, pause }).toMatchObject({
    status: 'paused',
    pause: { by: null, reason: { version: 1, step: 'email', failed: 20 } },
  });
  // That email could not go out either, so the next time tries again.
  failure = undefined;
  await run();
  await run();
  expect(mails).toMatchObject([{ subject: 'The campaign Brochure follow-up is paused' }]);
  expect(sure(mails[0]).text).toContain(`/auth/campaigns/${id}`);
  expect(await logged(id)).toContain('campaign.paused-itself');
  // Old failures do not pause it again.
  await act(id, 'continue', { waitLonger: false, startKept: true });
  failure = { problem: 'key', forNow: false };
  await run();
  expect(await stateOf(id)).toMatchObject({ status: 'live', counts: { failed: 22 } });
});

test('a step that works for most people does not pause the campaign', async () => {
  const { id, form } = await start([step('email', 'email', { email: await addEmail() })]);
  for (let count = 0; count < 21; count++) {
    await fillIn(form, { email: newPerson() });
  }
  await run();
  for (let count = 0; count < 21; count++) {
    await fillIn(form, { email: newPerson() });
  }
  failure = { problem: 'key', forNow: false };
  await run();
  expect(await stateOf(id)).toMatchObject({ status: 'live', counts: { failed: 21 } });
});

test('a version goes live at the planned time, and stops at its end', async () => {
  const wait = [step('wait', 'wait', hour)];
  const { id, form } = await start(wait);
  await fillIn(form, { email: newPerson() });
  const revision = await save(id, [step('new', 'wait', hour)], { form });
  const past = { date: '2020-01-01', time: '09:00' };
  const at = { date: '2090-01-01', time: '09:00' };
  const until = { date: '2090-02-01', time: '09:00' };
  await expectRefused(goLive(id, revision, { at: past }), 400, 'plan-past');
  await expectRefused(goLive(id, revision, { at, until: at }), 400, 'end-early');
  await answer(goLive(id, revision, { at }));
  // Another moment takes the place of the first.
  expect(await answer(goLive(id, revision, { at, until, endOlder: true }))).toEqual({ version: 2 });
  expect(await stateOf(id)).toMatchObject({
    ...{ status: 'live', version: 1, next: 2 },
    plan: { version: 2, at: '2090-01-01T09:00:00.000Z' },
  });
  await db
    .updateTable('campaigns')
    .set({ plannedFor: sql`now()` })
    .where('id', '=', id)
    .execute();
  // Also before the command ran.
  await fillIn(form, { email: newPerson() });
  expect(await runs(id)).toMatchObject([{ step: 'wait' }, { step: 'new' }]);
  await run();
  expect(await runs(id)).toMatchObject([{ reason: 'new-version' }, { step: 'new', reason: null }]);
  expect(await stateOf(id)).toMatchObject({ status: 'live', version: 2, plan: null });

  await db
    .updateTable('campaignVersions')
    .set({ endsAt: sql`now()` })
    .where('number', '=', 2)
    .execute();
  await fillIn(form, { email: newPerson() });
  await run();
  // Whoever is in it finishes.
  expect(await runs(id)).toMatchObject([{}, { step: 'new', reason: null }]);
  expect(await stateOf(id)).toMatchObject({ status: 'stopped' });
  expect((await logged(id)).slice(-2)).toEqual(['campaign.live-planned', 'campaign.ended']);
});

test('someone cancels a plan', async () => {
  const { id } = await answer(
    admin(path, { json: { name: 'Later', start: { type: 'form', form: await addForm() } } }),
    201,
  );
  const { form } = (await answer(admin(`${path}/${id}`))).draft.start;
  const revision = await save(id, [step('wait', 'wait', hour)], { form });
  await answer(goLive(id, revision, { at: { date: '2090-01-01', time: '09:00' } }));
  expect(await stateOf(id)).toMatchObject({ status: 'planned' });
  // Nobody can delete what it will need.
  expect((await admin(`/auth/api/forms/${form}`, { method: 'DELETE' })).status).toBe(409);
  await fillIn(form, { email: newPerson() });
  expect(await runs(id)).toEqual([]);
  await answer(admin(`${path}/${id}/plan`, { method: 'DELETE' }));
  expect(await stateOf(id)).toMatchObject({ status: 'draft', plan: null, version: null });
  await run();
  expect(await stateOf(id)).toMatchObject({ status: 'draft' });
});
