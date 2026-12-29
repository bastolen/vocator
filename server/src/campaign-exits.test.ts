import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import type { CampaignStep } from './campaign-content.ts';
import type { RuleGroup } from './rules.ts';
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
  await db.deleteFrom('contactFields').where('name', '=', 'debt').execute();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const path = '/auth/api/campaigns';
async function answer(response: Promise<Response>, status = 200) {
  const found = await response;
  const body = await found.text();
  expect([found.status, found.status === status ? '' : body]).toEqual([status, '']);
  return JSON.parse(body);
}
let count = 0;
const addContact = async (fields: object = {}): Promise<string> =>
  (
    await answer(
      admin('/auth/api/contacts', { json: { email: `finn${++count}@example.com`, fields } }),
      201,
    )
  ).id;
const change = (contact: string, fields: object) =>
  answer(admin(`/auth/api/contacts/${contact}`, { method: 'PATCH', json: { fields } }));

const wait = {
  ...{ id: 'wait', type: 'wait' },
  settings: { for: 'period', amount: 1, unit: 'hours' },
} as CampaignStep;
const cityIs = (value: string) => ({ on: 'contact:city', is: 'is' as const, value });
const fromUtrecht: RuleGroup = { match: 'all', rules: [cityIs('Utrecht')] };

async function save(id: string, exits?: RuleGroup, more: object = {}) {
  const { revision, draft } = await answer(admin(`${path}/${id}`));
  const to = crypto.randomUUID().replaceAll('-', '');
  const content = { ...draft, exits, ...more };
  const { problems } = await answer(
    admin(`${path}/${id}`, { method: 'PUT', json: { content, from: [revision], to } }),
  );
  return { problems, revision: to };
}
async function make(exits?: RuleGroup, more: object = {}) {
  const segment = await answer(
    admin('/auth/api/segments', { json: { name: `Members ${++count}` } }),
    201,
  );
  const json = { name: 'Welcome', start: { type: 'segment' } };
  const { id } = await answer(admin(path, { json }), 201);
  const start = { type: 'segment', segment: segment.id };
  return { id: id as string, ...(await save(id, exits, { start, steps: [wait], ...more })) };
}
const goLive = (id: string, revision: string) =>
  answer(admin(`${path}/${id}/live`, { json: { revision } }));
async function start(exits?: RuleGroup, more?: object) {
  const { id, revision } = await make(exits, more);
  await goLive(id, revision);
  return id;
}
const act = (id: string, what: string, json: object = {}) =>
  answer(admin(`${path}/${id}/${what}`, { json }));
const add = (id: string, contact: string) => act(id, 'people', { contact });
const errors: string[] = [];
const run = () =>
  vocator.app.campaigns.run(new AbortController().signal, {
    log: () => {},
    error: (line: string) => void errors.push(line),
  });
const reasons = async (campaign: string) =>
  Object.fromEntries(
    (
      await db
        .selectFrom('campaignRuns')
        .select(['contactId', 'reason'])
        .where('campaignId', '=', campaign)
        .execute()
    ).map(({ contactId, reason }) => [contactId, reason]),
  );
const shown = async (contact: string, from = admin) =>
  (await answer(from(`/auth/api/contacts/${contact}/events`))).events.find(
    ({ kind }: { kind: string }) => kind === 'campaign.started',
  ).run;

test('whoever fits the rules leaves, also in the middle of a wait', async () => {
  const id = await start(fromUtrecht);
  const [leaves, stays] = [await addContact(), await addContact({ city: 'Delft' })];
  await add(id, leaves);
  await add(id, stays);
  await run();
  expect(await reasons(id)).toEqual({ [leaves]: null, [stays]: null });
  await change(leaves, { city: 'Utrecht' });
  await run();
  expect(await reasons(id)).toEqual({ [leaves]: 'exit', [stays]: null });
  expect(await shown(leaves)).toMatchObject({ reason: 'exit', exit: fromUtrecht });
  // Changing back does not bring them back.
  await change(leaves, { city: 'Delft' });
  await run();
  expect(await reasons(id)).toEqual({ [leaves]: 'exit', [stays]: null });
});

test('whoever fits them at the start does no step', async () => {
  const id = await start(fromUtrecht);
  const contact = await addContact({ city: 'Utrecht' });
  await add(id, contact);
  await run();
  expect(await shown(contact)).toMatchObject({ reason: 'exit', steps: [] });
});

test('the timeline says which rule it was when one is enough', async () => {
  const id = await start({ match: 'any', rules: [cityIs('Utrecht'), cityIs('Delft')] });
  const contact = await addContact({ city: 'Delft' });
  await add(id, contact);
  await run();
  expect(await shown(contact)).toMatchObject({ exit: { match: 'all', rules: [cityIs('Delft')] } });
});

test('whoever stays at the end, or is in a paused campaign, leaves too', async () => {
  const id = await start(fromUtrecht, { stay: true });
  const contact = await addContact();
  await add(id, contact);
  await run();
  await db.updateTable('campaignRuns').set({ step: null, dueAt: null }).execute();
  await act(id, 'pause');
  await change(contact, { city: 'Utrecht' });
  await run();
  expect(await reasons(id)).toEqual({ [contact]: 'exit' });
});

test('a run keeps the rules of its own version', async () => {
  const id = await start();
  const [before, after] = [
    await addContact({ city: 'Utrecht' }),
    await addContact({ city: 'Utrecht' }),
  ];
  await add(id, before);
  await goLive(id, (await save(id, fromUtrecht)).revision);
  await add(id, after);
  await run();
  expect(await reasons(id)).toEqual({ [before]: null, [after]: 'exit' });
});

test('a rule can be about another campaign, and this run does not count for it', async () => {
  const other = await start();
  const { id } = await make();
  const inOne: RuleGroup = {
    match: 'all',
    rules: [{ on: 'campaign', is: 'any', value: [other, id] }],
  };
  await goLive(id, (await save(id, inOne)).revision);
  const contact = await addContact();
  await add(id, contact);
  await run();
  expect(await reasons(id)).toEqual({ [contact]: null });
  await add(other, contact);
  await run();
  expect(await reasons(id)).toEqual({ [contact]: 'exit' });
  expect(await reasons(other)).toEqual({ [contact]: null });
});

test('what the rules need cannot go away, and others see what is missing', async () => {
  const segment = await answer(admin('/auth/api/segments', { json: { name: 'Customers' } }), 201);
  const customers: RuleGroup = {
    match: 'all',
    rules: [{ on: 'segment', is: 'any', value: [segment.id] }],
  };
  const { id, revision, problems } = await make(customers);
  expect(problems).toEqual([]);
  await goLive(id, revision);
  const remove = () => admin(`/auth/api/segments/${segment.id}`, { method: 'DELETE' });
  expect((await (await remove()).json()).code).toBe('campaign-live');
  await act(id, 'stop', { endRuns: true });
  await answer(remove());
  expect((await answer(admin(`${path}/${id}`))).problems).toEqual([
    { at: 'start', problem: 'exits' },
  ]);
});

test('a rule that nothing knows now stops nobody else, and holds the next step', async () => {
  const id = await start(fromUtrecht);
  const gone = await start({ match: 'all', rules: [cityIs('Utrecht')] });
  const contact = await addContact({ city: 'Utrecht' });
  await add(id, contact);
  await add(gone, contact);
  const broken = { match: 'all', rules: [{ on: 'shop:orders', is: 'more', value: 1 }] };
  const { liveVersion } = await db
    .selectFrom('campaigns')
    .select('liveVersion')
    .where('id', '=', gone)
    .executeTakeFirstOrThrow();
  const { content } = await db
    .selectFrom('campaignVersions')
    .select('content')
    .where('id', '=', sure(liveVersion))
    .executeTakeFirstOrThrow();
  await db
    .updateTable('campaignVersions')
    .set({ content: { ...content, exits: broken } as never })
    .where('id', '=', sure(liveVersion))
    .execute();
  await db
    .updateTable('campaignRuns')
    .set({ dueAt: new Date(0) })
    .where('campaignId', '=', gone)
    .execute();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  errors.length = 0;
  expect(await run()).toBe(false);
  expect(errors.join()).toContain('shop:orders');
  expect(await reasons(id)).toEqual({ [contact]: 'exit' });
  expect(await reasons(gone)).toEqual({ [contact]: null });
  expect(await db.selectFrom('campaignRunSteps').select('step').execute()).toEqual([]);
});

test('the timeline does not give a sensitive field away', async () => {
  await answer(
    admin('/auth/api/contact-fields', {
      json: { name: 'debt', title: 'Debt', type: 'text', sensitive: true },
    }),
    201,
  );
  const id = await start({ match: 'all', rules: [{ on: 'contact:debt', is: 'filled' }] });
  const contact = await addContact({ debt: 'yes' });
  await add(id, contact);
  await run();
  const viewer = await vocator.logInWithRole({ 'contacts.view': 'all', 'campaigns.view': 'all' });
  const seen = await shown(contact, viewer);
  expect(seen).toMatchObject({ reason: 'exit', exitHidden: true });
  expect(seen).not.toHaveProperty('exit');
});
