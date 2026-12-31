import { afterAll, beforeAll, expect, test } from 'vitest';

import type { Permissions } from '@vocator/plugin-kit/server';

import type { Block, Leaf } from './email-content.ts';
import type { PageContent } from './page-content.ts';
import { isPerson } from './page-views.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let send: Send;

const rights: Permissions = {
  ...{ 'pages.view': 'all', 'pages.edit': 'all', 'pages.delete': 'all' },
  ...{ 'patterns.view': 'all', 'patterns.edit': 'all', 'emails.edit': 'all' },
  ...{ 'forms.view': 'all', 'forms.edit': 'all', 'forms.delete': 'all' },
};
const browser =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/143.0.0.0';

beforeAll(async () => {
  vocator = await startVocator({ db });
  send = await vocator.logInWithRole(rights);
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

const newRevision = () => crypto.randomUUID().replaceAll('-', '');

async function answer(response: Promise<Response>, status = 200) {
  const found = await response;
  const body = await found.text();
  expect([found.status, found.status === status ? '' : body]).toEqual([status, '']);
  return JSON.parse(body);
}

const place = (form?: string): Leaf => ({ id: 'form', type: 'form', ...(form && { form }) });

async function makeForm(publish = true): Promise<string> {
  const { id } = await answer(send('/auth/api/forms', { json: { name: 'Sign up' } }), 201);
  if (!publish) {
    return id;
  }
  const { revision } = await answer(send(`/auth/api/forms/${id}`));
  await answer(send(`/auth/api/forms/${id}/publish`, { json: { revision } }));
  return id;
}

async function makePage(address: string, ...blocks: Block[]) {
  const { id } = await answer(send('/auth/api/pages', { json: { name: address, address } }), 201);
  const { revision } = await answer(send(`/auth/api/pages/${id}`));
  const content: PageContent = {
    ...{ format: 1, title: 'Join us', description: '', language: 'en', blocks },
  };
  const to = newRevision();
  const json = { content, from: [revision], to };
  const { problems } = await answer(send(`/auth/api/pages/${id}`, { method: 'PUT', json }));
  return { id: id as string, revision: to, problems };
}

async function live(address: string, ...blocks: Block[]) {
  const { id, revision } = await makePage(address, ...blocks);
  await answer(send(`/auth/api/pages/${id}/publish`, { json: { revision } }));
  return id;
}

const visit = (address: string, headers = {}, method = 'GET') =>
  fetch(vocator.publicUrl + address, { method, headers: { 'User-Agent': browser, ...headers } });

const countEntries = async () => {
  const { count } = await db
    .selectFrom('formEntries')
    .select(({ fn }) => fn.countAll<string>().as('count'))
    .executeTakeFirstOrThrow();
  return Number(count);
};

test('a page with a form may load that form, and nothing else of Vocator', async () => {
  const form = await makeForm();
  await live('join', place(form));
  const response = await visit('/join');
  const html = await response.text();
  expect(html).toContain(`<script defer src="/e/form.js" data-vocator-form="${form}"></script>`);
  // For visitors without JavaScript.
  expect(html).toContain(`<noscript><iframe src="/e/forms/${form}" title="Form"`);
  const { origin } = new URL(vocator.publicUrl);
  const policy = sure(response.headers.get('Content-Security-Policy')).split('; ');
  expect(policy).toContain(`script-src ${origin}/e/form.js`);
  expect(policy).toContain(`connect-src ${origin}/e/forms/`);
  expect(policy).toContain(`frame-src ${origin}/e/forms/`);
  expect(policy).toContain("form-action 'none'");

  const text = [{ type: 'text' as const, text: 'Hi' }];
  await live('plain', { id: 'text', type: 'text', lines: [{ text }] });
  const plain = await visit('/plain');
  expect(plain.headers.get('Content-Security-Policy')).not.toContain('script-src');
  expect(await plain.text()).not.toContain('<script');
});

test('says what is wrong with the form', async () => {
  const draft = await makeForm(false);
  const problem = (problem: string) => [{ at: 'form', problem }];
  expect((await makePage('none', place())).problems).toEqual(problem('form'));
  expect((await makePage('draft', place(draft))).problems).toEqual(problem('form-draft'));
  const gone = await makePage('gone', place(crypto.randomUUID()));
  expect(gone.problems).toEqual(problem('form-gone'));
  const { status } = await send(`/auth/api/pages/${gone.id}/publish`, {
    json: { revision: gone.revision },
  });
  expect(status).toBeGreaterThanOrEqual(400);
});

test('an email cannot have a form', async () => {
  const all = await vocator.logInWithRole({ 'emails.view': 'all', 'emails.edit': 'all' });
  const { id } = await answer(all('/auth/api/emails', { json: { name: 'Mail' } }), 201);
  const { draft, revision } = await answer(all(`/auth/api/emails/${id}`));
  const content = { ...draft, blocks: [place(crypto.randomUUID())] };
  const json = { name: 'Mail', content, from: [revision], to: newRevision() };
  expect((await all(`/auth/api/emails/${id}`, { method: 'PUT', json })).status).toBe(400);
});

test('a page of Vocator gets its form, also with a list of websites', async () => {
  const form = await makeForm();
  const value = JSON.stringify({ websites: 'example.com' }) as never;
  await db.insertInto('settings').values({ name: 'form-websites', value }).execute();
  const status = async (headers: Record<string, string>) =>
    (await visit(`/e/forms/${form}/script`, headers)).status;
  // A browser sends no `Origin` to the website that it is on.
  expect(await status({ Referer: `${vocator.publicUrl}/join` })).toBe(200);
  expect(await status({ Referer: 'https://evil.test/join' })).toBe(403);
  await db.deleteFrom('settings').where('name', '=', 'form-websites').execute();
});

test('nothing is saved from the preview', async () => {
  const form = await makeForm();
  const { id } = await makePage('try', place(form));
  const preview = await send(`/auth/api/pages/${id}/preview`);
  expect(preview.headers.get('Content-Security-Policy')).toContain('allow-scripts allow-forms');
  expect(await preview.text()).toContain(`data-preview data-vocator-form="${form}"`);

  const headers = { Origin: 'null', 'Vocator-Form': 'preview' };
  const { html } = await answer(visit(`/e/forms/${form}/script`, headers));
  const hidden = [...html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)"/g)];
  const before = await countEntries();
  const post = (email: string) =>
    fetch(`${vocator.publicUrl}/e/forms/${form}`, {
      method: 'POST',
      headers: { Origin: 'null', 'Vocator-Form': 'script' },
      body: new URLSearchParams([
        ...hidden.map(([, name, value]) => [sure(name), sure(value)]),
        ...[['email', email]],
      ]),
    });
  const wrong = await post('no address');
  expect(await wrong.text()).toContain('Some answers are not right yet');
  const right = await post('ada@example.com');
  expect([right.status, await right.text()]).toEqual([
    200,
    expect.stringContaining('We received your answers'),
  ]);
  expect(await countEntries()).toBe(before);

  await fetch(`${vocator.publicUrl}/e/forms/${form}/started`, {
    ...{
      method: 'POST',
      body: new URLSearchParams(hidden.map(([, name, value]) => [sure(name), sure(value)])),
    },
  });
  expect(await answer(send(`/auth/api/forms/${form}/results`))).toMatchObject({
    seen: 0,
    started: 0,
  });
});

test('says where a form is, also when it is in a pattern', async () => {
  const form = await makeForm();
  const page = await live('uses', place(form));
  const content = { format: 3, blocks: [place(form)] };
  const { id: pattern } = await answer(
    send('/auth/api/patterns', { json: { name: 'Sign-up box', synced: true, content } }),
    201,
  );
  const through = await makePage('through', { id: 'p', type: 'pattern', pattern });
  const { uses } = await answer(send(`/auth/api/forms/${form}/uses`));
  expect(uses.map(({ kind, id }: { kind: string; id: string }) => [kind, id])).toEqual([
    ['page', through.id],
    ['page', page],
    ['pattern', pattern],
  ]);
  const only = await vocator.logInWithRole({ 'forms.view': 'all' });
  expect(await answer(only(`/auth/api/forms/${form}/uses`))).toEqual({ uses: [], hidden: 3 });
});

test('counts people who open a page, and keeps nothing about them', async () => {
  const text = [{ type: 'text' as const, text: 'Hello' }];
  const id = await live('counted', { id: 'h', type: 'heading', level: 1, text });
  const views = async () => (await answer(send(`/auth/api/pages/${id}/views?days=7`))).total;
  await visit('/counted');
  await expect.poll(views).toBe(1);
  await visit('/counted', {}, 'HEAD');
  await visit('/counted', { 'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' });
  await visit('/counted', { 'Sec-Purpose': 'prefetch;prerender' });
  await send(`/auth/api/pages/${id}/preview`);
  // The same person again.
  await visit('/counted');
  await expect.poll(views).toBe(2);

  const { days } = await answer(send(`/auth/api/pages/${id}/views?days=7`));
  expect(days).toHaveLength(7);
  expect(days.at(-1).views).toBe(2);
  expect(days[0].views).toBe(0);
  const { pages } = await answer(send('/auth/api/pages'));
  expect(pages.find((page: { id: string }) => page.id === id).views).toBe(2);
  const [row] = await db.selectFrom('pageViews').selectAll().where('pageId', '=', id).execute();
  expect(Object.keys(sure(row)).sort()).toEqual(['day', 'pageId', 'views']);

  await answer(send(`/auth/api/pages/${id}`, { method: 'DELETE' }));
  await answer(send(`/auth/api/bin/page/${id}`, { method: 'DELETE' }));
  expect(await db.selectFrom('pageViews').where('pageId', '=', id).execute()).toEqual([]);
});

test('knows robots from people', () => {
  const by = (agent?: string) =>
    isPerson({
      method: 'GET',
      get: ((name: string) => (name === 'User-Agent' ? agent : undefined)) as never,
    });
  expect(by(browser)).toBe(true);
  expect(by('Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) Safari/604.1')).toBe(true);
  // A phone with this in its name is not a robot.
  expect(by('Mozilla/5.0 (Linux; Android 14; CUBOT X70) Chrome/143.0.0.0 Mobile')).toBe(true);
  for (const robot of [undefined, 'curl/8.7.1', 'bingbot/2.0', 'WhatsApp/2.23', 'Slackbot 1.0']) {
    expect(by(robot)).toBe(false);
  }
});
