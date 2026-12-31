import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import type { CampaignStep, SystemSettings } from './campaign-content.ts';
import { writeAddress, writeJson } from './campaign-system.ts';
import { createVault, encryptAgain } from './secrets.ts';
import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import {
  createTestDatabase,
  makeTestApp,
  setTestMode,
  startVocator,
  testSecret,
  type Send,
  type TestApp,
} from './testing.ts';

type Text = SystemSettings['content'];

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
let shop: TestApp;
const path = '/auth/api/campaigns';

/** Another system, that writes down what it gets. */
const got: {
  method?: string;
  url?: string;
  headers: IncomingMessage['headers'];
  content: string;
}[] = [];
let status = 200;
async function take(request: IncomingMessage, response: ServerResponse) {
  let content = '';
  for await (const part of request) {
    content += part;
  }
  got.push({ method: request.method, url: request.url, headers: request.headers, content });
  response.writeHead(status).end();
}
const server = createServer((request, response) => void take(request, response));
let own: string;

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  own = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  vocator = await startVocator({ db, env: { ALLOWED_HOSTS: `${own},shop.example` } });
  admin = await vocator.logInAsAdmin();
  shop = await makeTestApp({ db, publicUrl: vocator.publicUrl }, 'Webshop', [
    ...['contacts.view', 'contacts.edit', 'campaigns.view', 'campaigns.start'],
  ]);
});
afterAll(async () => {
  vocator.stop();
  server.close();
  await drop();
});
beforeEach(async () => {
  for (const table of ['campaigns', 'contacts', 'campaignSecrets'] as const) {
    await db.deleteFrom(table).execute();
  }
  got.length = 0;
  status = 200;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

async function answer(response: Promise<Response>): Promise<Json> {
  const found = await response;
  const json = await found.json();
  expect(found.status, JSON.stringify(json)).toBeLessThan(300);
  return json;
}
const text = (words: string): Text => [{ type: 'text', text: words }];
const tag = (field: string, fallback = ''): Text => [{ type: 'field', field, fallback }];
const tell = (settings: Partial<SystemSettings> = {}): CampaignStep => ({
  ...{ id: 'tell', type: 'system' },
  settings: {
    ...{ method: 'POST', address: text(`http://${own}/orders`), headers: [], format: 'json' },
    ...{ content: text('{}'), ...settings },
  } as never,
});
async function save(steps: CampaignStep[]) {
  const json = { name: 'After an order', start: { type: 'event' } };
  const { id } = await answer(admin(path, { json }));
  const { revision } = await answer(admin(`${path}/${id}`));
  const to = crypto.randomUUID().replaceAll('-', '');
  const content = { format: 1, start: { type: 'event' }, steps };
  const { problems } = await answer(
    admin(`${path}/${id}`, { method: 'PUT', json: { content, from: [revision], to } }),
  );
  return { id: id as string, to, problems: problems.map(({ detail }: Json) => detail) };
}
const goLive = (id: string, revision: string, from = admin) =>
  from(`${path}/${id}/live`, { json: { revision } });
async function live(steps: CampaignStep[]) {
  const { id, to, problems } = await save(steps);
  expect(problems).toEqual([]);
  await answer(goLive(id, to));
  return id;
}
const start = async (id: string, data: object = {}, contact: object = {}) => {
  const { status, json } = await shop('POST', `/campaigns/${id}/runs`, {
    ...{ contact: { email: 'eva@example.com', ...contact }, data },
  });
  expect(status, JSON.stringify(json)).toBe(200);
  return json as Json;
};
const run = () =>
  vocator.app.campaigns.run(new AbortController().signal, { log: vi.fn(), error: vi.fn() });
const oneRun = () =>
  db
    .selectFrom('campaignRuns')
    .select(['id', 'reason', 'problem', 'failed'])
    .executeTakeFirstOrThrow();
const letTimePass = () =>
  db
    .updateTable('campaignRuns')
    .set({ dueAt: sql`now() - interval '1 second'` })
    .where('dueAt', 'is not', null)
    .execute();
const saveSecret = async (value: string, address = text(`http://${own}/orders`)) =>
  (await answer(admin(`${path}/secrets`, { json: { value, address } }))).id as string;

test('in JSON, every value is written in the right way', () => {
  const content: Text = [
    ...text('{"name": "Hi \\"'),
    ...tag('contact:first_name'),
    ...text('\\"", "total": '),
    ...tag('event:total'),
    ...text(', "code": '),
    ...tag('event:code'),
    ...text(', "none": '),
    ...tag('event:none'),
    ...text(', "city": "'),
    ...tag('contact:city', 'nowhere'),
    ...text('"}'),
  ];
  const values = {
    'contact:first_name': 'Eva "E"\n\\',
    'event:total': 49.95,
    'event:code': '", "x": 1',
  };
  expect(JSON.parse(writeJson(content, values))).toEqual({
    ...{ name: 'Hi "Eva "E"\n\\"', total: 49.95, code: '", "x": 1', none: null, city: 'nowhere' },
  });
});

test('a value in the address cannot change where the request goes', () => {
  const address = [...text('https://shop.example/contacts/'), ...tag('contact:external_id')];
  const write = (value: string) => writeAddress(address, { 'contact:external_id': value });
  expect(write('a/b?c=d#e@f')).toBe('https://shop.example/contacts/a%2Fb%3Fc%3Dd%23e%40f');
  expect(() => write('..')).toThrow('system:address');
});

test('sends the data of the start and the contact, with a number for each step', async () => {
  const id = await live([
    tell({
      address: [...text(`http://${own}/orders/`), ...tag('event:order.number')],
      headers: [{ name: 'X-Name', value: [...text('Eva '), ...tag('contact:last_name')] }],
      content: [
        ...[...text('{"email": "'), ...tag('contact:email'), ...text('", "total": ')],
        ...[...tag('event:order.total'), ...text(', "day": "'), ...tag('event:day'), ...text('"}')],
      ],
    }),
  ]);
  await start(
    id,
    { order: { number: 'A 1', total: 49.95 }, day: '2027-03-04' },
    { lastName: 'Bos\r\nX: 1' },
  );
  expect(await run()).toBe(true);
  const { id: runId, reason } = await oneRun();
  expect(reason).toBe('end');
  expect(got).toMatchObject([{ method: 'POST', url: '/orders/A%201' }]);
  const { headers, content } = sure(got[0]);
  expect(JSON.parse(content)).toEqual({
    ...{ email: 'eva@example.com', total: 49.95, day: '2027-03-04' },
  });
  expect(headers).toMatchObject({
    ...{ 'content-type': 'application/json', 'idempotency-key': `${runId}:tell` },
    'user-agent': 'Vocator',
  });
  expect(headers['x-name']).toMatch(/^Eva Bos +X: 1$/);
  expect(headers).not.toHaveProperty('x');
  const steps = await db.selectFrom('campaignRunSteps').select('details').execute();
  expect(steps).toEqual([{ details: { told: 'sent' } }]);
});

test('a GET has no content, and another kind of content gets its own header', async () => {
  const type = [{ name: 'content-type', value: text('text/xml') }];
  const id = await live([
    tell({ method: 'GET', content: text('not JSON') }),
    { ...tell({ format: 'text', headers: type, content: text('<a/>') }), id: 'xml' },
  ]);
  await start(id);
  await run();
  expect(got.map(({ method, content }) => [method, content])).toEqual([
    ['GET', ''],
    ['POST', '<a/>'],
  ]);
  expect(sure(got[0]).headers).not.toHaveProperty('content-type');
  expect(sure(got[1]).headers['content-type']).toBe('text/xml');
});

test('tries again when the system has a problem, with the same number', async () => {
  const id = await live([tell()]);
  await start(id);
  status = 503;
  await run();
  expect(await oneRun()).toMatchObject({
    failed: false,
    problem: 'system:status:503',
    reason: null,
  });
  status = 204;
  await letTimePass();
  await run();
  expect(await oneRun()).toMatchObject({ failed: false, reason: 'end' });
  const [first, second] = got.map(({ headers }) => headers['idempotency-key']);
  expect(second).toBe(first);
});

test('stays at the step when the system refuses it', async () => {
  const id = await live([tell()]);
  await start(id);
  status = 401;
  await run();
  expect(await oneRun()).toMatchObject({ failed: true, problem: 'system:status:401' });
});

test('a secret value is stored encrypted, comes back nowhere, and only goes to its own address', async () => {
  const secret = await saveSecret('Bearer very-secret');
  const headers = [{ name: 'Authorization', value: [], secret }];
  const id = await live([tell({ headers })]);
  await start(id);
  await run();
  expect(sure(got[0]).headers.authorization).toBe('Bearer very-secret');
  expect(JSON.stringify(await answer(admin(`${path}/${id}`)))).not.toContain('very-secret');
  const [stored] = await db.selectFrom('campaignSecrets').selectAll().execute();
  expect(JSON.stringify(stored)).not.toContain('very-secret');

  const { problems } = await save([tell({ headers, address: text(`http://${own}/mine`) })]);
  expect(problems).toEqual([expect.stringContaining('it was for another address')]);

  // With a new SECRET, it works without the old one after a restart.
  const vault = createVault(`2:${'n'.repeat(32)},1:${testSecret}`);
  await encryptAgain(db, vault);
  const [renewed] = await db.selectFrom('campaignSecrets').select('value').execute();
  expect(await createVault(`2:${'n'.repeat(32)}`).decrypt(sure(renewed).value)).toBe(
    'Bearer very-secret',
  );
});

test('a secret value that no campaign has any more goes away', async () => {
  const kept = await saveSecret('kept');
  await save([tell({ headers: [{ name: 'X-Key', value: [], secret: kept }] })]);
  await saveSecret('unused');
  await db
    .updateTable('campaignSecrets')
    .set({ createdAt: new Date(0) })
    .execute();
  const fresh = await saveSecret('new');
  const ids = (await db.selectFrom('campaignSecrets').select('id').execute()).map(({ id }) => id);
  expect(ids.toSorted()).toEqual([kept, fresh].toSorted());
});

test('says what is missing or not possible', async () => {
  const of = async (settings: Partial<SystemSettings>) => (await save([tell(settings)])).problems;
  const header = (name: string, value = text('a')) => ({ headers: [{ name, value }] });
  expect(await of({ address: [] })).toEqual(['Fill in the address of the system.']);
  expect(await of({ address: [...text('https://'), ...tag('event:host'), ...text('/a')] })).toEqual(
    [expect.stringContaining('the name of the system')],
  );
  expect(await of({ address: [...text('https://shop.'), ...tag('event:host')] })).toHaveLength(1);
  expect(await of({ address: text('http://shop.example') })).toEqual([
    expect.stringContaining('starts with https://'),
  ]);
  expect(await of({ address: text('https://other.example/a') })).toEqual([
    expect.stringContaining('not in the list of allowed hosts'),
  ]);
  expect(await of({ content: text('{"a": }') })).toEqual(['The content is not valid JSON.']);
  expect(await of(header('a b'))).toEqual([expect.stringContaining('cannot be the name')]);
  expect(await of(header('Host'))).toEqual([expect.stringContaining('itself')]);
  expect(await of(header('X-Key', []))).toEqual([expect.stringContaining('Fill in the header')]);
});

test('whoever may put campaigns live needs nothing else for it, also with a sensitive field', async () => {
  const field = { type: 'text', title: 'Health', name: 'health', sensitive: true };
  await answer(admin('/auth/api/contact-fields', { json: field }));
  const marketer = await vocator.logInWithRole({
    ...{ 'campaigns.view': 'all', 'campaigns.edit': 'all', 'campaigns.run': 'all' },
    'contacts.view': 'all',
  });
  const { id, to } = await save([
    tell({ content: [...text('{"a": "'), ...tag('contact:health'), ...text('"}')] }),
  ]);
  await answer(goLive(id, to, marketer));
});

test('a test sends nothing, and shows what the system would get', async () => {
  const field = { type: 'text', title: 'Diet', name: 'diet', sensitive: true };
  await answer(admin('/auth/api/contact-fields', { json: field }));
  const contact = await answer(
    admin('/auth/api/contacts', { json: { email: 'ada@example.com', fields: { diet: 'vegan' } } }),
  );
  const secret = await saveSecret('hush');
  const { id, to } = await save([
    tell({
      headers: [{ name: 'X-Key', value: [], secret }],
      content: [
        ...[...text('{"email": "'), ...tag('contact:email'), ...text('", "diet": "')],
        ...[...tag('contact:diet'), ...text('"}')],
      ],
    }),
  ]);
  const now = new Date().toISOString();
  const json = { contact: contact.id, began: now, revision: to, at: 'tell', time: now };
  const { done } = await answer(admin(`${path}/${id}/test`, { json }));
  expect(done.request).toEqual({
    ...{ method: 'POST', address: `http://${own}/orders` },
    content: '{"email": "ada@example.com", "diet": "vegan"}',
  });
  const editor = await vocator.logInWithRole({
    ...{ 'campaigns.view': 'all', 'campaigns.edit': 'all', 'contacts.view': 'all' },
  });
  const { done: seen } = await answer(editor(`${path}/${id}/test`, { json }));
  expect(seen.request.content).toBe('{"email": "ada@example.com", "diet": "••••"}');
  expect(got).toEqual([]);
});

test('test mode sends nothing to another system, unless an administrator allows it', async () => {
  const id = await live([tell()]);
  await setTestMode(admin, []);
  await start(id);
  await run();
  expect(got).toEqual([]);
  expect(await oneRun()).toMatchObject({ reason: 'end', failed: false });

  await setTestMode(admin, [], { sendsData: true });
  await start(id, {}, { email: 'ben@example.com' });
  await run();
  expect(got).toHaveLength(1);
  await setTestMode(admin, undefined, { pause: false });
});
