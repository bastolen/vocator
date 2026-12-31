import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import type { Database } from '@vocator/plugin-kit/server';

import type { CampaignStep } from './campaign-content.ts';
import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import {
  createTestDatabase,
  makeTestApp,
  startVocator,
  type Send,
  type TestApp,
} from './testing.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
let shop: TestApp;
const path = '/auth/api/campaigns';

beforeAll(async () => {
  vocator = await startVocator({ db });
  admin = await vocator.logInAsAdmin();
  shop = await makeTestApp({ db, publicUrl: vocator.publicUrl }, 'Webshop', [
    ...['contacts.view', 'contacts.edit', 'campaigns.view', 'campaigns.start'],
  ]);
});
afterAll(async () => {
  vocator.stop();
  await drop();
});
beforeEach(async () => {
  for (const table of ['campaigns', 'contacts', 'contactFields'] as const) {
    await db.deleteFrom(table).execute();
  }
});

async function answer(response: Promise<Response>): Promise<Json> {
  const got = await response;
  const json = await got.json();
  expect(got.status, JSON.stringify(json)).toBeLessThan(300);
  return json;
}

const step = (id: string, type: string, settings: object, more: object = {}) =>
  ({ id, type, settings, ...more }) as CampaignStep;
const wait = (id: string, amount: number, unit = 'days') =>
  step(id, 'wait', { for: 'period', amount, unit });
const tag = (id: string, more: object = {}) =>
  step(id, 'tags', { add: ['Student'], remove: [] }, more);
const paths = (...all: [string, CampaignStep[]][]) => ({
  paths: all.map(([id, steps]) => ({ id, steps })),
});

const eva = { email: 'eva@example.com' };
/** Puts a campaign live and starts it for Eva. Gives the ids of both. */
async function start(name: string, steps: CampaignStep[], contact: object = eva) {
  const { id } = await answer(admin(path, { json: { name, start: { type: 'event' } } }));
  const { revision } = await answer(admin(`${path}/${id}`));
  const to = crypto.randomUUID().replaceAll('-', '');
  const content = { format: 1, start: { type: 'event' }, steps };
  const json = { content, from: [revision], to };
  const { problems } = await answer(admin(`${path}/${id}`, { method: 'PUT', json }));
  expect(problems).toEqual([]);
  await answer(admin(`${path}/${id}/live`, { json: { revision: to } }));
  const started = await shop('POST', `/campaigns/${id}/runs`, { contact });
  expect(started.json).toMatchObject({ status: 'started' });
  return { id: id as string, contact: (started.json as Json).contact as string };
}
const planned = (contact: string, send = admin): Promise<Json[]> =>
  answer(send(`/auth/api/contacts/${contact}/planned`)) as Promise<Json[]>;
const change = (campaign: string, set: Partial<Record<keyof Database['campaignRuns'], unknown>>) =>
  db
    .updateTable('campaignRuns')
    .set(set as object)
    .where('campaignId', '=', campaign)
    .execute();
const work = () =>
  vocator.app.campaigns.run(new AbortController().signal, { log() {}, error() {} });

const day = 24 * 60 * 60_000;
/** In how many days something is. A clock that changes can make an hour of difference. */
const daysAhead = (at: string) => Math.round((Date.parse(at) - Date.now()) / day);

test('shows the step after a wait, with the soonest first', async () => {
  const { contact } = await start('Later', [
    wait('wait', 5),
    tag('five', { name: 'Mark as student' }),
  ]);
  await start('Soon', [
    ...[wait('one', 1), wait('two', 1)],
    tag('then', { when: { type: 'after', amount: 1, unit: 'days' } }),
  ]);
  // Nothing comes after this wait, so there is nothing to say.
  await start('Nothing', [wait('last', 2)]);
  const items = await planned(contact);
  expect(items).toMatchObject([
    { campaign: { name: 'Soon' }, version: 1, state: 'planned', step: { id: 'then' } },
    { campaign: { name: 'Later' }, state: 'planned', step: { name: 'Mark as student' } },
  ]);
  expect(items.map(({ at }) => daysAhead(at))).toEqual([3, 5]);
});

test('a step that ended a campaign is not planned any more', async () => {
  const { id, contact } = await start('Done', [tag('tag')]);
  expect(await planned(contact)).toHaveLength(1);
  await work();
  expect(await planned(contact)).toEqual([]);
  await change(id, { endedAt: null, reason: null, step: null });
  expect(await planned(contact)).toEqual([]);
});

test('says until when someone waits for something, also before they are there', async () => {
  const until = step(
    'until',
    'until',
    { for: 'page', is: 'is', page: '/pricing', amount: 7, unit: 'days' },
    paths(['happened', []], ['else', []]),
  );
  const { contact } = await start('Now', [until]);
  await start('Then', [wait('wait', 2), until]);
  const items = async () =>
    (await planned(contact)).map(({ campaign, state, at }) => [
      campaign.name,
      state,
      daysAhead(at),
    ]);
  const expected = [
    ['Now', 'waiting', 7],
    ['Then', 'waiting', 9],
  ];
  expect(await items()).toEqual(expected);
  await work();
  expect(await items()).toEqual(expected);
});

test('says why a step does not just happen', async () => {
  const { id, contact } = await start('Course', [tag('tag')]);
  const one = async () => sure((await planned(contact))[0]);
  const later = new Date(Date.now() + 2 * day);
  await change(id, { fullUntil: later });
  expect(await one()).toMatchObject({ state: 'full', paused: false, at: later.toISOString() });
  const since = new Date(Date.now() - day);
  const failingSince = since.toISOString();
  await change(id, { fullUntil: null, failingSince: since, dueAt: later });
  expect(await one()).toMatchObject({ state: 'retry', failingSince, at: later.toISOString() });
  await db.updateTable('campaigns').set({ pausedAt: new Date() }).execute();
  expect(await one()).toMatchObject({ state: 'paused', paused: true, at: null });
  await change(id, { failed: true });
  const failed = { failingSince, paused: true, at: null, step: { id: 'tag' } };
  expect(await one()).toMatchObject({ state: 'failed', ...failed });
  const { json } = await shop('GET', `/contacts/${contact}/planned`);
  expect((json as Json).data).toMatchObject([{ status: 'failed', ...failed }]);
  await db.updateTable('campaigns').set({ pausedAt: null }).execute();
  expect(await one()).toMatchObject({ state: 'failed', paused: false });
});

test('nobody learns the value of a sensitive field from what is planned', async () => {
  const field = { title: 'Diet', type: 'text', sensitive: true };
  await answer(admin('/auth/api/contact-fields', { json: { ...field, name: 'diet' } }));
  const birth = { ...field, name: 'checkup', title: 'Check-up', type: 'date' };
  await answer(admin('/auth/api/contact-fields', { json: birth }));
  const rules = { match: 'all', rules: [{ on: 'contact:diet', is: 'is', value: 'no nuts' }] };
  const { contact } = await start('Split', [
    step(
      'split',
      'split',
      { paths: [{ id: 'nuts', name: 'Nuts', rules }] },
      paths(['nuts', [wait('a', 1), tag('b')]], ['else', [wait('c', 1), tag('d')]]),
    ),
  ]);
  await work();
  await start('Until', [
    step(
      'until',
      'until',
      { for: 'contact', rules, amount: 7, unit: 'days' },
      paths(['happened', []], ['else', []]),
    ),
  ]);
  const inTenDays = new Date(Date.now() + 10 * day).toISOString().slice(0, 10);
  await db
    .updateTable('contacts')
    .set({ fields: JSON.stringify({ checkup: inTenDays }) as never })
    .execute();
  const onDate = { for: 'field', field: 'contact:checkup', days: 0, side: 'after', time: '09:00' };
  await start('Date', [step('wait', 'wait', onDate), tag('after')]);

  const byName = (items: Json[]) =>
    Object.fromEntries(items.map(({ campaign, ...item }) => [campaign.name, item]));
  const all = byName(await planned(contact));
  expect(all).toMatchObject({
    ...{ Split: { step: { id: 'd' } }, Until: { state: 'waiting' } },
    Date: { step: { id: 'after' }, at: expect.any(String) },
  });
  const marketer = await vocator.logInWithRole({ 'contacts.view': 'all', 'campaigns.view': 'all' });
  const seen = byName(await planned(contact, marketer));
  expect(seen).toMatchObject({
    Split: { state: 'hidden', step: null, at: null },
    Until: { state: 'hidden', step: null, at: null },
    Date: { state: 'planned', step: { id: 'after' }, at: null, timeHidden: true },
  });
  await db.updateTable('campaigns').set({ pausedAt: new Date() }).execute();
  expect(byName(await planned(contact, marketer))).toMatchObject({
    Split: { state: 'hidden', paused: true },
  });
  await db.updateTable('campaigns').set({ pausedAt: null }).execute();
  const { json } = await shop('GET', `/contacts/${contact}/planned`);
  expect((json as Json).data.map(({ status, at }: Json) => [status, at])).toEqual(
    expect.arrayContaining([
      ['hidden', null],
      ['hidden', null],
      ['planned', null],
    ]),
  );
});

test('only for who may see the contact and campaigns', async () => {
  const { contact } = await start('Course', [wait('wait', 1), tag('tag')]);
  const url = `/auth/api/contacts/${contact}/planned`;
  // Plugins can have something planned too, so this person gets an empty list and no error.
  const seller = await vocator.logInWithRole({ 'contacts.view': 'all' });
  expect(await planned(contact, seller)).toEqual([]);
  const own = await vocator.logInWithRole({ 'contacts.view': 'own', 'campaigns.view': 'all' });
  expect((await own(url)).status).toBe(404);
  const reader = await makeTestApp({ db, publicUrl: vocator.publicUrl }, 'Reader', [
    'contacts.view',
  ]);
  expect((await reader('GET', `/contacts/${contact}/planned`)).status).toBe(403);
  const nobody = `/contacts/${crypto.randomUUID()}/planned`;
  expect((await shop('GET', nobody)).status).toBe(404);
});

test('an app gets the same, with the name of an email', async () => {
  const { id: email } = await answer(admin('/auth/api/emails', { json: { name: 'Welcome' } }));
  const { id, contact } = await start('Course', [wait('wait', 1), tag('tag', { name: 'Student' })]);
  const read = async () => (await shop('GET', `/contacts/${contact}/planned`)).json as Json;
  const { data } = await read();
  expect(data).toEqual([
    {
      ...{ run: expect.any(String), campaign: { id, name: 'Course' }, status: 'planned' },
      ...{ type: 'campaign', broadcast: null, paused: false, failingSince: null },
      at: expect.any(String),
      step: { id: 'tag', type: 'tags', name: 'Student', email: null },
    },
  ]);
  const content = {
    ...{ format: 1, start: { type: 'event' } },
    steps: [step('email', 'email', { email })],
  };
  await db
    .updateTable('campaignVersions')
    .set({ content: JSON.stringify(content) as never })
    .execute();
  await change(id, { step: 'email' });
  expect((await read()).data).toMatchObject([
    { step: { type: 'email', name: null, email: { id: email, name: 'Welcome' } } },
  ]);
});

test('a colleague takes someone out of a campaign, and the timeline says who did it', async () => {
  const steps = [wait('wait', 1), tag('tag')];
  const { id, contact } = await start('Course', steps);
  const other = await start('Newsletter', steps);
  // In the campaign for the second time.
  const { versionId } = await db
    .selectFrom('campaignRuns')
    .select('versionId')
    .where('campaignId', '=', id)
    .executeTakeFirstOrThrow();
  const again = { campaignId: id, versionId, contactId: contact, context: {}, once: null };
  await db
    .insertInto('campaignRuns')
    .values({ ...again, step: 'wait' })
    .execute();
  await start('Course for Ada', steps, { email: 'ada@example.com' });
  const url = `${path}/${id}/people/${contact}`;
  const takeOut = async () => answer(admin(url, { method: 'DELETE' }));

  expect(await planned(contact)).toHaveLength(3);
  expect(await takeOut()).toEqual({ wasIn: true });
  expect(await planned(contact)).toMatchObject([{ campaign: { id: other.id } }]);
  const reasons = await db.selectFrom('campaignRuns').select(['campaignId', 'reason']).execute();
  expect(reasons.filter(({ reason }) => reason)).toEqual([
    { campaignId: id, reason: 'taken-out' },
    { campaignId: id, reason: 'taken-out' },
  ]);

  // It is in the timeline once, and not again when they were out already.
  expect(await takeOut()).toEqual({ wasIn: false });
  const { events } = await answer(admin(`/auth/api/contacts/${contact}/events?only=campaigns`));
  expect(events.filter(({ kind }: Json) => kind === 'campaign.taken-out')).toMatchObject([
    { userName: expect.any(String), details: { campaign: { id, name: 'Course' } } },
  ]);
});

test('takes someone out of a paused campaign, also when their start was only kept', async () => {
  const { id, contact } = await start('Course', [tag('tag')]);
  await work();
  await answer(admin(`${path}/${id}/pause`, { method: 'POST' }));
  expect(await answer(admin(`${path}/${id}/people`, { json: { contact } }))).toEqual({
    result: 'kept',
  });
  const url = `${path}/${id}/people/${contact}`;
  expect(await answer(admin(url, { method: 'DELETE' }))).toEqual({ wasIn: true });
  expect(await db.selectFrom('campaignKeptStarts').select('id').execute()).toEqual([]);
});

test('only who may run campaigns and see the contact takes someone out', async () => {
  const { id, contact } = await start('Course', [wait('wait', 1), tag('tag')]);
  const url = `${path}/${id}/people/${contact}`;
  const takeOut = async (send: Send, to = url) => (await send(to, { method: 'DELETE' })).status;
  const all = { 'campaigns.view': 'all', 'campaigns.run': 'all' } as const;
  const viewer = { 'contacts.view': 'all', 'campaigns.view': 'all' } as const;
  expect(await takeOut(await vocator.logInWithRole(viewer))).toBe(403);
  expect(await takeOut(await vocator.logInWithRole({ ...all, 'contacts.view': 'own' }))).toBe(404);
  expect(await planned(contact)).toHaveLength(1);
  const gone = `${path}/${crypto.randomUUID()}/people/${contact}`;
  expect(await takeOut(admin, gone)).toBe(404);
  expect(await takeOut(await vocator.logInWithRole({ ...all, ...viewer }))).toBe(200);
  expect(await planned(contact)).toEqual([]);
});
