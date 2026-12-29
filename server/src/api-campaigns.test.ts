import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import type { CampaignStart, CampaignStep } from './campaign-content.ts';
import { valuesIn } from './campaign-events.ts';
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
const mails: { text?: string; html?: string; to: string }[] = [];
let shop: TestApp;
let reader: TestApp;
const path = '/auth/api/campaigns';

beforeAll(async () => {
  vocator = await startVocator({ db, sendMail: async (mail) => void mails.push(mail) });
  admin = await vocator.logInAsAdmin();
  const at = { db, publicUrl: vocator.publicUrl };
  const contacts = ['contacts.view', 'contacts.edit'];
  shop = await makeTestApp(at, 'Webshop', [
    ...contacts,
    ...['campaigns.view', 'campaigns.start', 'campaigns.run'],
  ]);
  reader = await makeTestApp(at, 'Reports', [...contacts, 'campaigns.view']);
});
afterAll(async () => {
  vocator.stop();
  await drop();
});
beforeEach(async () => {
  for (const table of ['campaigns', 'contacts', 'activity'] as const) {
    await db.deleteFrom(table).execute();
  }
});

async function answer(response: Promise<Response>): Promise<Json> {
  const got = await response;
  const json = await got.json();
  expect(got.status, JSON.stringify(json)).toBeLessThan(300);
  return json;
}
async function ok(sent: ReturnType<TestApp>): Promise<Json> {
  const { status, json } = await sent;
  expect(status, JSON.stringify(json)).toBeLessThan(300);
  return json as Json;
}
async function refusal(sent: ReturnType<TestApp>) {
  const { status, json } = await sent;
  return [status, json.code, ...(json.errors ?? []).map(({ field }: Json) => field)];
}

const wait: CampaignStep = {
  ...{ id: 'wait', type: 'wait' },
  settings: { for: 'period', amount: 1, unit: 'days' },
};
async function make(steps: CampaignStep[], more: Partial<CampaignStart> = {}) {
  const start = { type: 'event', ...more };
  const { id } = await answer(admin(path, { json: { name: 'After an order', start } }));
  const { revision } = await answer(admin(`${path}/${id}`));
  const to = crypto.randomUUID().replaceAll('-', '');
  const json = { content: { format: 1, start, steps }, from: [revision], to };
  const { problems } = await answer(admin(`${path}/${id}`, { method: 'PUT', json }));
  return { id: id as string, to, problems };
}
async function live(steps: CampaignStep[] = [wait], more: Partial<CampaignStart> = {}) {
  const { id, to } = await make(steps, more);
  await answer(admin(`${path}/${id}/live`, { json: { revision: to } }));
  return id;
}
const eva = { email: 'eva@example.com' };
const start = (
  id: string,
  data?: object,
  contact: object = eva,
  headers?: Record<string, string>,
) => shop('POST', `/campaigns/${id}/runs`, { contact, ...(data && { data }) }, headers);
const runs = () => db.selectFrom('campaignRuns').selectAll().orderBy('startedAt').execute();

test('finds every value in the data, also inside others', () => {
  const data = {
    order: { number: '7001', 'total price': 49.95, empty: '' },
    products: [{ name: 'Clay' }, { name: 'Glaze' }],
    ...{ gift: false, nothing: null, 'a.b': 'dot' },
  };
  expect(valuesIn(data)).toEqual({
    ...{ 'order.number': '7001', 'order.total_price': 49.95, 'products.count': 2 },
    ...{ 'products.1.name': 'Clay', 'products.2.name': 'Glaze', gift: false, a_b: 'dot' },
  });
});

test('an app starts a campaign for a contact, with its data', async () => {
  const id = await live();
  const data = { order: { number: 7001, day: '2027-03-04' } };
  const first = await ok(start(id, data, { ...eva, firstName: 'Eva' }));
  expect(first).toMatchObject({ status: 'started' });
  const [run] = await runs();
  expect(run).toMatchObject({ id: first.run, contactId: first.contact });
  expect(sure(run).context.given).toMatchObject({
    values: { 'order.number': 7001, 'order.day': '2027-03-04' },
    types: { 'order.number': 'number', 'order.day': 'date' },
  });
  // The same person, who gets a run for each start.
  expect(await ok(start(id, {}))).toMatchObject({ status: 'started', contact: first.contact });
  expect(await runs()).toHaveLength(2);
  const { details } = await db
    .selectFrom('contactEvents')
    .select('details')
    .where('kind', '=', 'campaign.started')
    .executeTakeFirstOrThrow();
  expect(details).toMatchObject({ app: { name: 'Webshop' }, campaign: { id } });
});

test('the same request sent twice starts one run', async () => {
  const id = await live();
  const key = { 'Idempotency-Key': 'order-7001' };
  const [one, other] = [await ok(start(id, {}, eva, key)), await ok(start(id, {}, eva, key))];
  expect(other).toEqual(one);
  expect(await runs()).toHaveLength(1);
});

test('says why no run started, and still saves the contact', async () => {
  const draft = await make([wait]);
  expect(await ok(start(draft.id))).toMatchObject({ status: 'not-live', run: null });
  expect(await db.selectFrom('contacts').select('email').execute()).toEqual([eva]);
  const once = await live([wait], { once: true });
  await ok(start(once));
  expect(await ok(start(once))).toMatchObject({ status: 'busy', run: null });
  await ok(shop('POST', `/campaigns/${once}/pause`));
  expect(await ok(start(once, {}, { email: 'ada@example.com' }))).toMatchObject({ status: 'kept' });
});

test('a split and an email use the data, and learn from requests before it is live', async () => {
  const { id } = await make([wait]);
  await ok(start(id, { order: { total: 20, code: 'A1' } }));
  const { names, examples } = await answer(admin(`${path}/${id}/event`));
  expect(names).toHaveLength(2);
  expect(names).toEqual(
    expect.arrayContaining([
      { name: 'order.code', type: 'text' },
      { name: 'order.total', type: 'number' },
    ]),
  );
  expect(examples).toEqual({ 'order.total': '20', 'order.code': 'A1' });
  const { sources } = await answer(admin(`/auth/api/merge-sources?campaign=${id}`)).then((all) => ({
    sources: Array.isArray(all) ? all : (all.sources as Json[]),
  }));
  expect(JSON.stringify(sources)).toContain('event:order.total');
  // The example says something about a person, so it goes away with them.
  await db.deleteFrom('contacts').execute();
  expect(await answer(admin(`${path}/${id}/event`))).toMatchObject({
    ...{ examples: {}, names },
  });
});

test('a value of another type is left out, unless someone chose text', async () => {
  const id = await live();
  await ok(start(id, { number: 7001 }));
  await ok(start(id, { number: 'A-7002' }));
  const values = (await runs()).map(({ context }) => context.given?.values);
  expect(values).toEqual([{ number: 7001 }, {}]);
  const chosen = await live([wait], { types: [{ name: 'number', type: 'text' }] } as object);
  await ok(start(chosen, { number: 7001 }));
  expect((await runs()).at(-1)?.context.given?.values).toEqual({ number: '7001' });
});

test('an email fills in the data, and says something else when it is not there', async () => {
  const { id: email } = await answer(admin('/auth/api/emails', { json: { name: 'Thanks' } }));
  const { revision } = await answer(admin(`/auth/api/emails/${email}`));
  const to = crypto.randomUUID().replaceAll('-', '');
  const tag = { type: 'field', field: 'event:order.number', fallback: 'unknown' };
  const content = {
    ...{ format: 3, subject: [{ type: 'text', text: 'Thanks' }], preview: [] },
    blocks: [
      {
        id: 'a',
        type: 'button',
        text: [{ type: 'text', text: 'Order ' }, tag],
        link: 'https://shop.example',
      },
    ],
  };
  const json = { name: 'Thanks', content, from: [revision], to };
  await answer(admin(`/auth/api/emails/${email}`, { method: 'PUT', json }));
  await answer(admin(`/auth/api/emails/${email}/publish`, { json: { revision: to, note: '' } }));
  const id = await live([{ id: 'mail', type: 'email', settings: { email } }]);
  mails.length = 0;
  await ok(start(id, { order: { number: '7001' } }));
  await ok(start(id, {}, { email: 'ada@example.com' }));
  const quiet = { log: vi.fn(), error: vi.fn() };
  await vocator.app.campaigns.run(new AbortController().signal, quiet);
  const sent = mails.map(({ to, html }) => [to, html?.match(/Order (\w+)/)?.[1]]);
  expect(sent.toSorted()).toEqual([
    ['ada@example.com', 'unknown'],
    ['eva@example.com', '7001'],
  ]);
});

test('someone pastes an example, and splits on it', async () => {
  const { id } = await make([wait]);
  await answer(admin(`${path}/${id}/event`, { json: { data: { order: { total: 80 } } } }));
  const { revision } = await answer(admin(`${path}/${id}`));
  const to = crypto.randomUUID().replaceAll('-', '');
  const rules = { match: 'all', rules: [{ on: 'event:order.total', is: 'more', value: 50 }] };
  const split = {
    ...{ id: 'split', type: 'split', settings: { paths: [{ id: 'big', rules }] } },
    paths: [
      { id: 'big', steps: [] },
      { id: 'else', steps: [] },
    ],
  };
  const content = { format: 1, start: { type: 'event' }, steps: [split] };
  const json = { content, from: [revision], to };
  expect(await answer(admin(`${path}/${id}`, { method: 'PUT', json }))).toEqual({ problems: [] });
  await answer(admin(`${path}/${id}/live`, { json: { revision: to } }));
  await ok(start(id, { order: { total: 60 } }));
  await ok(start(id, { order: { total: 40 } }, { email: 'ada@example.com' }));
  const quiet = { log: vi.fn(), error: vi.fn() };
  await vocator.app.campaigns.run(new AbortController().signal, quiet);
  const { steps, runs: all } = await ok(shop('GET', `/campaigns/${id}/results`));
  expect(all).toBe(2);
  expect(steps).toMatchObject([
    {
      ...{ id: 'split', done: 2, email: null },
      paths: [
        { id: 'big', runs: 1 },
        { id: 'else', runs: 1 },
      ],
    },
  ]);
});

test('an app pauses, continues and ends runs, and the activity log says so', async () => {
  const id = await live();
  const { contact } = await ok(start(id));
  expect(await ok(shop('GET', `/campaigns/${id}`))).toMatchObject({
    ...{ status: 'live', startsWith: 'event', version: 1, runsNow: 1 },
  });
  expect(await ok(shop('POST', `/campaigns/${id}/pause`))).toMatchObject({ status: 'paused' });
  expect(await ok(shop('POST', `/campaigns/${id}/continue`, {}))).toMatchObject({ status: 'live' });
  expect((await shop('DELETE', `/campaigns/${id}/contacts/${contact}/runs`)).status).toBe(204);
  expect(await runs()).toMatchObject([{ reason: 'app' }]);
  const log = await db.selectFrom('activity').select(['kind', 'details']).execute();
  expect(log).toContainEqual({ kind: 'campaign.paused', details: { app: 'Webshop' } });
});

test('refuses what an app may not do, or what is not there', async () => {
  const id = await live();
  expect(await refusal(reader('POST', `/campaigns/${id}/runs`, { contact: eva }))).toEqual([
    ...[403, 'not-allowed'],
  ]);
  expect(await refusal(reader('POST', `/campaigns/${id}/pause`))).toEqual([403, 'not-allowed']);
  const other = crypto.randomUUID();
  expect(await refusal(start(other))).toEqual([404, 'no-campaign']);
  expect(await refusal(start(id, {}, { firstName: 'Eva' }))).toEqual([
    ...[400, 'contact-not-known', 'contact'],
  ]);
  expect(await refusal(shop('GET', `/campaigns/${id}/results?version=9`))).toEqual([
    ...[404, 'no-campaign-version'],
  ]);
  const json = { name: 'Welcome', start: { type: 'segment' } };
  const { id: segment } = await answer(admin(path, { json }));
  expect(await refusal(start(segment, { a: 1 }))).toEqual([422, 'campaign-no-data']);
});
