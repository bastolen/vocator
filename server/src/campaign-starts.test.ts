import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import type { CampaignContent, CampaignStart, CampaignStep } from './campaign-content.ts';
import type { Rule } from './rules.ts';
import { updateAll } from './segment-updates.ts';
import { sure } from './sure.ts';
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
  await db.deleteFrom('campaigns').execute();
  await db.deleteFrom('segments').execute();
  await db.deleteFrom('contacts').execute();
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

let count = 0;
const addContact = async (json: object = {}): Promise<string> =>
  (
    await answer(
      admin('/auth/api/contacts', { json: { email: `eve${++count}@example.com`, ...json } }),
      201,
    )
  ).id;
const addSegment = async (name: string, ...rules: Rule[]): Promise<string> =>
  (
    await answer(
      admin('/auth/api/segments', {
        json: { name, ...(rules.length && { rules: { match: 'all', rules } }) },
      }),
      201,
    )
  ).id;
const choose = (segment: string, contact: string, choice: 'in' | 'out' | null) =>
  answer(admin(`/auth/api/segments/${segment}/by-hand`, { json: { contactId: contact, choice } }));
const update = () => Array.fromAsync(updateAll(db, new Map(), 'UTC'));

const hour = { for: 'period', amount: 1, unit: 'hours' };
const wait = { id: 'wait', type: 'wait', settings: hour } as CampaignStep;

async function save(id: string, start: object, steps = [wait]) {
  const { revision, draft } = await answer(admin(`${path}/${id}`));
  const to = newRevision();
  const content = { format: 1, start: { type: draft.start.type, ...start }, steps };
  await answer(admin(`${path}/${id}`, { method: 'PUT', json: { content, from: [revision], to } }));
  return to;
}
const goLive = async (id: string, revision: string, more = {}) =>
  answer(admin(`${path}/${id}/live`, { json: { revision, ...more } }));
async function make(start: CampaignStart, steps?: CampaignStep[]) {
  const json = { name: 'Welcome', start: { type: start.type } };
  const { id } = await answer(admin(path, { json }), 201);
  return { id: id as string, revision: await save(id, start, steps) };
}
/** A campaign that is live, and starts with this segment. */
async function start(segment: string, options: object = {}, steps?: CampaignStep[]) {
  const { id, revision } = await make({ type: 'segment', segment, ...options }, steps);
  await goLive(id, revision);
  return id;
}
const act = (id: string, what: string, json: object = {}) =>
  answer(admin(`${path}/${id}/${what}`, { json }));
const add = async (id: string, contact: string) => (await act(id, 'people', { contact })).result;
const run = () =>
  vocator.app.campaigns.run(new AbortController().signal, { log: () => {}, error: () => {} });
const runs = async (campaign: string) =>
  db
    .selectFrom('campaignRuns')
    .select(['contactId', 'step', 'reason'])
    .where('campaignId', '=', campaign)
    .orderBy('startedAt')
    .execute();
const who = async (campaign: string) => (await runs(campaign)).map(({ contactId }) => contactId);
const events = async (contact: string, from = admin) =>
  (await answer(from(`/auth/api/contacts/${contact}/events`))).events as {
    kind: string;
    userName: string | null;
    details: Record<string, unknown>;
  }[];
const started = async (contact: string, from = admin) =>
  (await events(contact, from)).filter(({ kind }) => kind === 'campaign.started');

test('joining a segment starts the campaign, by its rules and by hand', async () => {
  const segment = await addSegment('From Utrecht', {
    on: 'contact:city',
    is: 'is',
    value: 'Utrecht',
  });
  const id = await start(segment);
  const [byRules, byHand, other] = [
    await addContact({ fields: { city: 'Utrecht' } }),
    await addContact(),
    await addContact(),
  ];
  await update();
  await choose(segment, byHand, 'in');
  // Only the command starts something, so an update never waits for a campaign.
  expect(await runs(id)).toEqual([]);
  await run();
  expect(await who(id)).toEqual([byRules, byHand]);
  expect(await started(byRules)).toMatchObject([
    {
      userName: null,
      details: { campaign: { id }, joined: { id: segment, name: 'From Utrecht' } },
    },
  ]);
  expect(await started(other)).toEqual([]);
  // Nobody starts again by staying in it.
  await update();
  await run();
  expect(await runs(id)).toHaveLength(2);
});

test('whoever is in the segment already starts too, unless someone switched that off', async () => {
  const segment = await addSegment('Newsletter');
  const [first, second] = [await addContact(), await addContact()];
  await choose(segment, first, 'in');
  const { id, revision } = await make({ type: 'segment', segment });
  expect(await answer(admin(`${path}/${id}/present`))).toEqual({ people: 1 });
  await goLive(id, revision);
  const without = await make({ type: 'segment', segment, skipPresent: true });
  expect(await answer(admin(`${path}/${without.id}/present`))).toEqual({ people: 0 });
  await goLive(without.id, without.revision);
  await run();
  expect([await who(id), await who(without.id)]).toEqual([[first], []]);
  await choose(segment, second, 'in');
  await run();
  expect([await who(id), await who(without.id)]).toEqual([[first, second], [second]]);
  // A new version starts nobody again who started for the same joining.
  const next = await save(id, { segment });
  expect(await answer(admin(`${path}/${id}/present`))).toEqual({ people: 0 });
  await goLive(id, next);
  await run();
  expect(await runs(id)).toHaveLength(2);
});

test('a planned version starts with whoever is in the segment at that moment', async () => {
  const segment = await addSegment('Newsletter');
  const { id, revision } = await make({ type: 'segment', segment });
  await goLive(id, revision, { at: { date: '2099-01-01', time: '09:00' } });
  const contact = await addContact();
  await choose(segment, contact, 'in');
  await run();
  expect(await runs(id)).toEqual([]);
  await db
    .updateTable('campaigns')
    .set({ plannedFor: sql`now() - interval '1 minute'` })
    .execute();
  await run();
  expect(await who(id)).toEqual([contact]);
});

test('joining again starts it again, unless each contact goes through it once', async () => {
  const segment = await addSegment('Newsletter');
  const [many, once] = [await start(segment), await start(segment, { once: true })];
  const contact = await addContact();
  for (const choice of ['in', 'out', 'in'] as const) {
    await choose(segment, contact, choice);
    await run();
  }
  expect([(await runs(many)).length, (await runs(once)).length]).toEqual([2, 1]);
});

test('leaving the segment ends the run only when the campaign says so', async () => {
  const segment = await addSegment('From Utrecht', {
    on: 'contact:city',
    is: 'is',
    value: 'Utrecht',
  });
  const [goesOn, ends] = [await start(segment), await start(segment, { endOnLeave: true })];
  const contact = await addContact({ fields: { city: 'Utrecht' } });
  const byHand = await addContact();
  await add(ends, byHand);
  await update();
  await run();
  await answer(
    admin(`/auth/api/contacts/${contact}`, {
      method: 'PATCH',
      json: { fields: { city: 'Delft' } },
    }),
  );
  await update();
  expect(await runs(goesOn)).toMatchObject([{ reason: null }]);
  // Someone who was added by hand never was in the segment.
  expect(await runs(ends)).toMatchObject([
    { contactId: byHand, reason: null },
    { contactId: contact, reason: 'left-segment' },
  ]);
  // Who leaves before the command comes by does not even start.
  const quick = await addContact();
  await choose(segment, quick, 'in');
  await choose(segment, quick, 'out');
  await run();
  expect([await who(goesOn), await who(ends)]).toEqual([
    [contact, quick],
    [byHand, contact],
  ]);
});

test('who joins during a pause is kept, and who joined before it always starts', async () => {
  const segment = await addSegment('Newsletter');
  const id = await start(segment);
  const [before, during] = [await addContact(), await addContact()];
  await choose(segment, before, 'in');
  await act(id, 'pause');
  await choose(segment, during, 'in');
  await run();
  expect(await runs(id)).toEqual([]);
  expect((await answer(admin(`${path}/${id}`))).state.pause).toMatchObject({ kept: 1 });
  await act(id, 'continue', { waitLonger: false, startKept: false });
  await run();
  expect(await who(id)).toEqual([before]);
});

test('two contacts that become one start once', async () => {
  const segment = await addSegment('Newsletter');
  const id = await start(segment, { once: true });
  const [stays, goes] = [await addContact(), await addContact()];
  for (const contact of [stays, goes]) {
    await choose(segment, contact, 'in');
  }
  await db.updateTable('campaignKeptStarts').set({ contactId: stays }).execute();
  await run();
  expect(await who(id)).toEqual([stays]);
});

test('someone can add a contact by hand, and hears why nothing started', async () => {
  const id = await start(await addSegment('Newsletter'), { single: true });
  const contact = await addContact();
  expect(await add(id, contact)).toBe('started');
  expect(await add(id, contact)).toBe('busy');
  expect(await started(contact)).toMatchObject([
    { userName: expect.any(String), details: { campaign: { id } } },
  ]);
  expect(sure((await started(contact))[0]).details).not.toHaveProperty('joined');
  await goLive(id, await save(id, { once: true, segment: await addSegment('Other') }));
  expect(await add(id, contact)).toBe('busy');
  await db
    .updateTable('campaignRuns')
    .set({ endedAt: new Date(), reason: 'end', dueAt: null })
    .execute();
  expect(await add(id, contact)).toBe('before');
  await act(id, 'pause');
  const other = await addContact();
  expect(await add(id, other)).toBe('kept');
  await act(id, 'continue', { waitLonger: false, startKept: true });
  await run();
  expect(await who(id)).toEqual([contact, other]);
  expect(await started(other)).toMatchObject([{ userName: expect.any(String) }]);
  await act(id, 'stop', { endRuns: false });
  await expectRefused(
    admin(`${path}/${id}/people`, { json: { contact } }),
    409,
    'campaign-not-live',
  );
});

test('someone can add many contacts at once', async () => {
  const id = await start(await addSegment('Newsletter'), { once: true });
  const ids = [await addContact(), await addContact(), await addContact()];
  await add(id, sure(ids[0]));
  const json = { target: { ids }, change: { kind: 'campaign', campaign: id } };
  expect(await answer(admin('/auth/api/contacts/bulk', { json }))).toMatchObject({
    ...{ total: 3, changed: 2, ended: true, problem: null },
  });
  expect((await who(id)).toSorted()).toEqual(ids.toSorted());
  await act(id, 'stop', { endRuns: false });
  await expectRefused(admin('/auth/api/contacts/bulk', { json }), 409, 'campaign-not-live');
});

test('a step can wait for the day that someone joined, and others see what is missing', async () => {
  const later = {
    ...{ id: 'later', type: 'wait' },
    settings: { for: 'field', field: 'segment:joined', days: 2, side: 'after', time: '09:00' },
  } as unknown as CampaignStep;
  const segment = await addSegment('Newsletter');
  const id = await start(segment, {}, [later]);
  await choose(segment, await addContact(), 'in');
  await run();
  const { dueAt } = await db.selectFrom('campaignRuns').select('dueAt').executeTakeFirstOrThrow();
  const days = (sure(dueAt).getTime() - Date.now()) / 86_400_000;
  expect(days).toBeGreaterThan(0.9);
  expect(days).toBeLessThan(2.5);

  const problems = async (start: CampaignContent['start']) =>
    (await answer(admin(`${path}/${(await make(start)).id}`))).problems;
  expect(await problems({ type: 'segment' })).toEqual([{ at: 'start', problem: 'no-segment' }]);
  expect(await problems({ type: 'segment', segment: crypto.randomUUID() })).toEqual([
    { at: 'start', problem: 'segment-gone' },
  ]);
  // It is in use.
  await expectRefused(
    admin(`/auth/api/segments/${segment}`, { method: 'DELETE' }),
    409,
    'campaign-live',
  );
  // The kind of start never changes.
  const { revision } = await answer(admin(`${path}/${id}`));
  const content = { format: 1, start: { type: 'form' }, steps: [] };
  const json = { content, from: [revision], to: newRevision() };
  await expectRefused(admin(`${path}/${id}`, { method: 'PUT', json }), 400, 'other-start');
});

test('only who may run campaigns adds people, and only contacts that they see', async () => {
  const id = await start(await addSegment('Newsletter'));
  const contact = await addContact();
  const all = { 'contacts.view': 'all', 'campaigns.view': 'all' } as const;
  const viewer = await vocator.logInWithRole(all);
  expect((await viewer(`${path}/${id}/people`, { json: { contact } })).status).toBe(403);
  const json = { target: { ids: [contact] }, change: { kind: 'campaign', campaign: id } };
  expect((await viewer('/auth/api/contacts/bulk', { json })).status).toBe(403);
  const own = await vocator.logInWithRole({
    ...all,
    'contacts.view': 'own',
    'campaigns.run': 'all',
  });
  await expectRefused(own(`${path}/${id}/people`, { json: { contact } }), 404, 'no-contact');
  expect(await runs(id)).toEqual([]);
});

test('the timeline does not give away that someone is in a sensitive segment', async () => {
  const field = { name: 'illness', title: 'Illness', type: 'text', sensitive: true };
  await answer(admin('/auth/api/contact-fields', { json: field }), 201);
  const segment = await addSegment('Is ill', { on: 'contact:illness', is: 'filled' } as Rule);
  const id = await start(segment);
  const contact = await addContact({ fields: { illness: 'Flu' } });
  await update();
  await run();
  const permissions = { 'contacts.view': 'all', 'campaigns.view': 'all', 'segments.view': 'all' };
  const colleague = await vocator.logInWithRole(permissions as never);
  expect(sure((await started(contact))[0]).details).toHaveProperty('joined');
  expect(sure((await started(contact, colleague))[0]).details).not.toHaveProperty('joined');
  // Also when nobody can look up its rules any more.
  await act(id, 'stop', { endRuns: true });
  await answer(admin(`/auth/api/segments/${segment}`, { method: 'DELETE' }));
  expect(sure((await started(contact, colleague))[0]).details).not.toHaveProperty('joined');
});
