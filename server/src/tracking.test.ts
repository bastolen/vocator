import { afterAll, beforeEach, expect, onTestFinished, test } from 'vitest';

import type { Block } from './email-content.ts';
import type { PageContent } from './page-content.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';
import { pathOf } from './tracking.ts';

const { db, drop } = await createTestDatabase();
afterAll(drop);

const address = '/auth/api/tracking';
const website = 'https://www.example.com';
const browser =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/143.0.0.0';

// Every test begins with website tracking off.
beforeEach(async () => {
  await db.deleteFrom('settings').where('name', 'like', 'tracking.%').execute();
  await db.deleteFrom('websitePages').execute();
  await db.deleteFrom('activity').execute();
});

const start = async (env = {}) => {
  const vocator = await startVocator({ db, env });
  onTestFinished(vocator.stop);
  const post = (body: unknown, headers = {}) =>
    fetch(`${vocator.publicUrl}/vo.js`, {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
      headers: { 'User-Agent': browser, Origin: website, ...headers },
    });
  const view = (path = '/', more = {}, headers = {}) =>
    post({ type: 'view', address: path, title: 'A page', ...more }, headers);
  return { ...vocator, post, view };
};
const read = async (send: Send) => (await send(address)).json();
const save = (send: Send, values: Record<string, string>, version = 0) =>
  send(address, {
    method: 'PUT',
    json: Object.fromEntries(
      Object.entries(values).map(([key, value]) => [key, { value, version }]),
    ),
  });
const counted = async () => {
  const pages = await db
    .selectFrom('websitePages')
    .innerJoin('websitePageViews', 'pageId', 'id')
    .select(['website', 'address', 'title', 'views'])
    .orderBy('address')
    .execute();
  return pages.map((page) => [page.website + page.address, page.title, page.views]);
};
const heading: Block = {
  ...{ id: 'heading', type: 'heading', level: 1 },
  text: [{ type: 'text', text: 'Join us' }],
};
const on = { TRACKING: 'on', TRACKING_WEBSITES: 'example.com' };

test('is off at first, and then nothing counts', async () => {
  const { logInAsAdmin, publicUrl, view } = await start();
  const admin = await logInAsAdmin();
  expect(await read(admin)).toMatchObject({
    on: { value: 'off', version: 0, inEnv: false },
    websites: { value: '' },
    mode: { value: 'count' },
    ignored: { value: '' },
    perAddress: { value: '1200' },
    script: `${publicUrl}/vo.js`,
    seen: [],
  });
  const refused = await view();
  expect([refused.status, (await refused.json()).error]).toEqual([
    403,
    'Website tracking is off in Vocator.',
  ]);
  const script = await fetch(`${publicUrl}/vo.js`);
  expect(script.headers.get('Content-Type')).toContain('javascript');
  expect(script.headers.get('Cross-Origin-Resource-Policy')).toBe('cross-origin');
  expect(await script.text()).toContain('"on":false');
});

test('counts the views of a website in the list, without what comes after a question mark', async () => {
  const { logInAsAdmin, view, publicUrl } = await start();
  const admin = await logInAsAdmin();
  expect((await save(admin, { on: 'on' })).status).toBe(200);
  // An empty list allows nobody.
  expect((await view()).status).toBe(403);
  expect((await save(admin, { websites: ' https://www.example.com/shop ' })).status).toBe(200);
  expect(await read(admin)).toMatchObject({ websites: { value: 'example.com', version: 1 } });

  const answer = await view('/courses/?email=nina@example.com#top');
  expect(answer.status).toBe(204);
  expect(answer.headers.get('Access-Control-Allow-Origin')).toBe(website);
  await view('/courses', { title: '  All\n courses ' });
  await view('/courses', { title: '' });
  await view('/', {}, { Origin: 'https://shop.example.com' });
  expect((await view('/', {}, { Origin: 'https://example.com.evil.test' })).status).toBe(403);
  expect((await view('/', {}, { Origin: 'null' })).status).toBe(403);
  expect(await counted()).toEqual([
    ['shop.example.com/', 'A page', 1],
    ['example.com/courses', 'All courses', 3],
  ]);

  const { seen } = await read(admin);
  expect(seen.map((one: { website: string }) => one.website)).toEqual([
    'shop.example.com',
    'example.com',
  ]);
  const { days, pages } = await (await admin(`${address}/views?days=7`)).json();
  expect(days).toHaveLength(7);
  expect(days.at(-1).views).toBe(4);
  expect(pages[0]).toMatchObject({ website: 'example.com', address: '/courses', views: 3 });
  expect(await (await fetch(`${publicUrl}/vo.js`)).text()).toContain('"on":true');
});

test('refuses what is not a view', async () => {
  const { post, view } = await start(on);
  const bodies = [
    '',
    '{',
    { type: 'other' },
    { type: 'view' },
    { type: 'view', address: 'courses' },
  ];
  for (const body of bodies) {
    expect((await post(body)).status).toBe(400);
  }
  expect((await view(`/${'a'.repeat(1001)}`)).status).toBe(400);
  expect((await post('a'.repeat(30_000))).status).toBe(413);
  expect(await counted()).toEqual([]);
});

test('leaves out programs, colleagues, chosen IP addresses and what is over the limit', async () => {
  const { logInAsAdmin, view } = await start({
    ...on,
    TRACKING_IGNORED_ADDRESSES: '203.0.113.0/24',
    TRACKING_PER_ADDRESS: '10',
  });
  const from = (ip: string) => ({ 'X-Forwarded-For': ip });
  expect((await view('/bot', {}, { 'User-Agent': 'Googlebot/2.1' })).status).toBe(204);
  expect((await view('/office', {}, from('203.0.113.9'))).status).toBe(204);
  const admin = await logInAsAdmin();
  const colleague = await admin('/vo.js', {
    method: 'POST',
    body: JSON.stringify({ type: 'view', address: '/colleague' }),
    headers: { 'User-Agent': browser, Origin: website, 'Content-Type': 'text/plain' },
  });
  expect(colleague.status).toBe(204);
  expect(await counted()).toEqual([]);
  for (let count = 0; count < 12; count += 1) {
    expect((await view('/busy', {}, from('198.51.100.1'))).status).toBe(204);
  }
  await view('/busy', {}, from('198.51.100.2'));
  // A new minute can begin in between, and then two more count.
  const [[, , views] = []] = await counted();
  expect([11, 13]).toContain(views);
});

test('skips automatic views of a website that sends them itself', async () => {
  const { view } = await start({
    TRACKING: 'on',
    TRACKING_WEBSITES: 'example.com, school.test',
    TRACKING_OWN_VIEWS: 'example.com',
  });
  expect((await view('/a', { automatic: true })).status).toBe(204);
  await view('/b');
  await view('/c', { automatic: true }, { Origin: 'https://school.test' });
  expect(await counted()).toEqual([
    ['example.com/b', 'A page', 1],
    ['school.test/c', 'A page', 1],
  ]);
});

test('.env wins, and the log never has IP addresses in what changed', async () => {
  const admin = await (await start({ TRACKING_MODE: 'off' })).logInAsAdmin();
  expect(await read(admin)).toMatchObject({ mode: { value: 'off', inEnv: true } });
  const refused = await save(admin, { mode: 'count' });
  expect([refused.status, (await refused.json()).code]).toEqual([409, 'set-in-env']);
  const bad = await save(admin, { ignored: '192.0.2.300' });
  expect([bad.status, (await bad.json()).code]).toEqual([400, 'bad-address']);
  expect((await save(admin, { perAddress: '9' })).status).toBe(400);

  expect((await save(admin, { on: 'on', ignored: '192.0.2.7', perAddress: '600' })).status).toBe(
    200,
  );
  // Someone else who still sees the old ones.
  expect((await save(admin, { on: 'off' })).status).toBe(409);
  const entries = await db
    .selectFrom('activity')
    .select(['kind', 'details'])
    .where('kind', 'like', 'tracking.%')
    .orderBy('kind')
    .execute();
  expect(entries).toEqual([
    { kind: 'tracking.ignored', details: {} },
    { kind: 'tracking.on', details: {} },
    { kind: 'tracking.per-address', details: { from: '1200', to: '600' } },
  ]);
});

test('only administrators see and change the IP addresses', async () => {
  const { logInWithRole } = await start({ TRACKING_IGNORED_ADDRESSES: '192.0.2.7' });
  const viewer = await logInWithRole({ 'general.view': 'all' });
  expect(await read(viewer)).not.toHaveProperty('ignored');
  expect((await save(viewer, { on: 'on' })).status).toBe(403);
  const editor = await logInWithRole({ 'general.view': 'all', 'general.edit': 'all' });
  expect((await save(editor, { on: 'on' })).status).toBe(200);
  expect((await save(editor, { ignored: '' })).status).toBe(403);
  const nobody = await logInWithRole({});
  expect((await nobody(address)).status).toBe(403);
  expect((await nobody(`${address}/views`)).status).toBe(403);
});

test('a landing page gets the script, and each visit counts once', async () => {
  const publish = async (path: string, more: Partial<PageContent> = {}) => {
    const content: PageContent = {
      ...{ format: 1, title: 'Join us', description: '', language: 'en', blocks: [heading] },
      ...more,
    };
    const { logInWithRole } = await start();
    const send = await logInWithRole({ 'pages.view': 'all', 'pages.edit': 'all' });
    const json = async (response: Promise<Response>) => (await response).json();
    const { id } = await json(send('/auth/api/pages', { json: { name: path, address: path } }));
    const { revision } = await json(send(`/auth/api/pages/${id}`));
    const to = crypto.randomUUID().replaceAll('-', '');
    await send(`/auth/api/pages/${id}`, { method: 'PUT', json: { content, from: [revision], to } });
    const published = await send(`/auth/api/pages/${id}/publish`, { json: { revision: to } });
    expect(published.status).toBe(200);
    return id as string;
  };
  const plain = await publish('join');
  const without = await publish('quiet', { untracked: true });
  const viewsOf = async (pageId: string) => {
    const rows = await db
      .selectFrom('pageViews')
      .select('views')
      .where('pageId', '=', pageId)
      .execute();
    return rows.reduce((sum, { views }) => sum + views, 0);
  };
  const open = (url: string, headers = {}) =>
    fetch(url, { headers: { 'User-Agent': browser, ...headers } });

  const off = await start();
  expect(await (await open(`${off.publicUrl}/join`)).text()).not.toContain('vo.js');
  await expect.poll(() => viewsOf(plain)).toBe(1);

  const counting = await start({ TRACKING: 'on', TRACKING_IGNORED_ADDRESSES: '203.0.113.9' });
  const page = await open(`${counting.publicUrl}/join`);
  expect(await page.text()).toContain('<script async src="/vo.js" data-counted></script>\n</head>');
  const policy = page.headers.get('Content-Security-Policy') ?? '';
  const rules = Object.fromEntries(
    policy.split(';').map((rule) => rule.trim().split(/ (.*)/s).slice(0, 2)),
  );
  expect(rules['script-src']).toContain('/vo.js');
  expect(rules['connect-src']).toContain('/vo.js');
  await expect.poll(() => viewsOf(plain)).toBe(2);
  await open(`${counting.publicUrl}/join`, { 'X-Forwarded-For': '203.0.113.9' });
  const quiet = await open(`${counting.publicUrl}/quiet`);
  expect(await quiet.text()).not.toContain('vo.js');
  expect(quiet.headers.get('Content-Security-Policy')).not.toContain('vo.js');
  await expect.poll(() => viewsOf(without)).toBe(1);
  expect(await viewsOf(plain)).toBe(2);

  // Nothing counts until the page itself allows it, and then the script sends the view.
  const waiting = await start({ TRACKING: 'on', TRACKING_MODE: 'off' });
  const html = await (await open(`${waiting.publicUrl}/join`)).text();
  expect(html).toContain('<script async src="/vo.js"></script>');
  const sent = await waiting.view('/join', {}, { Origin: waiting.publicUrl });
  expect(sent.status).toBe(204);
  await waiting.view('/quiet', {}, { Origin: waiting.publicUrl });
  await waiting.view('/auth/login', {}, { Origin: waiting.publicUrl });
  expect([await viewsOf(plain), await viewsOf(without)]).toEqual([3, 1]);
  expect(await counted()).toEqual([]);

  // Two people, of whom one agreed and came back.
  const own = { Origin: waiting.publicUrl };
  const [agrees, other] = [1, 2].map((digit) => String(digit).repeat(32));
  await waiting.view('/join', { visitor: agrees, agreed: true }, own);
  await waiting.view('/join', { visitor: agrees, agreed: true }, own);
  await waiting.view('/join', { visitor: other }, own);
  const admin = await waiting.logInAsAdmin();
  const views = await (await admin(`/auth/api/pages/${plain}/views?days=7`)).json();
  expect(views).toMatchObject({ total: 6, agreed: 1 });
});

test('the address of a page stays the same with and without a slash', () => {
  expect(pathOf('/')).toBe('/');
  expect(pathOf('/courses//?a=1')).toBe('/courses');
  expect(pathOf('/caf\u00e9')).toBe('/caf%C3%A9');
  expect(pathOf('https://example.com/')).toBeUndefined();
});
