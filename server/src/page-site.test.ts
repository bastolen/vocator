import { afterAll, beforeEach, expect, onTestFinished, test } from 'vitest';

import type { Block } from './email-content.ts';
import type { PageContent } from './page-content.ts';
import { readPagesAddress, tagCodeProblem } from './page-place.ts';
import { codeName } from './personal-pages.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
afterAll(drop);

const tracking = '/auth/api/tracking';
const code = "<script>vo('mode', 'off')</script>";

beforeEach(async () => {
  await db.deleteFrom('settings').where('name', 'like', 'pages.%').execute();
  await db.deleteFrom('activity').execute();
  await db.deleteFrom('pageAddresses').execute();
  await db.deleteFrom('pages').execute();
});

/** Vocator is at 127.0.0.1, and `localhost` is another domain that comes to the same place. */
async function start(env = {}) {
  const vocator = await startVocator({ db, env });
  onTestFinished(vocator.stop);
  const site = vocator.publicUrl.replace('127.0.0.1', 'localhost');
  const visit = (address: string) => fetch(address, { redirect: 'manual' });
  return { ...vocator, site, visit };
}
const put = async (send: Send, name: string, value: string, version = 0) => {
  const response = await send(`${tracking}/${name}`, { method: 'PUT', json: { value, version } });
  return [response.status, (await response.json()).code];
};
const words: Block = {
  ...{ id: 'words', type: 'text' },
  lines: [{ text: [{ type: 'field', field: 'contact:first_name', fallback: 'there' }] }],
};
async function publish(send: Send, address: string, more: Partial<PageContent> = {}) {
  const path = '/auth/api/pages';
  const { id } = await (await send(path, { json: { name: address, address } })).json();
  const { revision: from } = await (await send(`${path}/${id}`)).json();
  const revision = crypto.randomUUID().replaceAll('-', '');
  const content = { format: 1, title: 'Pottery', description: '', language: 'en', blocks: [words] };
  const json = { content: { ...content, ...more }, from: [from], to: revision };
  await send(`${path}/${id}`, { method: 'PUT', json });
  expect((await send(`${path}/${id}/publish`, { json: { revision } })).status).toBe(200);
}

test('reads an address, and refuses one where people can sign in', () => {
  const read = (typed: string) => {
    const { problem, ...found } = readPagesAddress(typed, 'https://vocator.example.com');
    return problem ?? (found as { address: string }).address;
  };
  expect(read(' https://Pages.example.com/ ')).toBe('https://pages.example.com');
  expect(read('pages.example.com')).toBe('https://pages.example.com');
  expect(read('https://vocator.example.com:8443')).toBe('same-address');
  expect(read('http://pages.example.com')).toBe('needs-https');
  for (const typed of [
    'pages',
    'https://pages.example.com/courses',
    'https://a@b.example',
    'a b.c',
  ]) {
    expect([typed, read(typed)]).toEqual([typed, 'not-address']);
  }
});

test('only takes code for the head', () => {
  expect(tagCodeProblem(code)).toBeUndefined();
  expect(tagCodeProblem('GTM-1234')).toBe('no-script');
  expect(tagCodeProblem(`${code}<noscript><iframe src="x"></iframe></noscript>`)).toBe('body-code');
  expect(tagCodeProblem(code + ' '.repeat(20_000))).toBe('too-long');
});

test('landing pages move to their own address, and nothing else is there', async () => {
  const { logInAsAdmin, publicUrl, site, visit } = await start();
  const admin = await logInAsAdmin();
  await publish(admin, 'pots');
  expect((await visit(`${publicUrl}/pots`)).status).toBe(200);
  expect(await put(admin, 'pages-address', site)).toEqual([200, undefined]);

  const old = await visit(`${publicUrl}/pots?utm_source=mail`);
  expect([old.status, old.headers.get('Location')]).toEqual([302, `${site}/pots?utm_source=mail`]);
  const found = await visit(`${site}/pots`);
  expect(found.status).toBe(200);
  expect(await found.text()).toContain(`<link rel="canonical" href="${site}/pots">`);
  expect(await (await visit(`${site}/sitemap.xml`)).text()).toContain(`<loc>${site}/pots</loc>`);
  expect((await visit(`${site}/e/form.js`)).status).toBe(200);
  expect((await visit(`${site}/vo.js`)).status).toBe(200);

  for (const path of [
    '/auth',
    '/auth/login',
    '/auth/api/session',
    '/api/v1/contacts',
    '/api/health',
  ]) {
    expect([path, (await visit(site + path)).status]).toEqual([path, 404]);
  }
  const signIn = await fetch(`${site}/auth/api/auth/sign-in/email`, { method: 'POST' });
  expect(signIn.status).toBe(404);
  // The screens stay where they were.
  expect((await visit(`${publicUrl}/auth/api/session`)).status).toBe(200);

  expect(await put(admin, 'pages-address', '', 1)).toEqual([200, undefined]);
  expect((await visit(`${publicUrl}/pots`)).status).toBe(200);
});

test('an address where this Vocator does not answer is refused', async () => {
  const { logInAsAdmin, publicUrl, site } = await start();
  const admin = await logInAsAdmin();
  expect(await put(admin, 'pages-address', 'http://localhost:1')).toEqual([409, 'pages-not-here']);
  expect((await put(admin, 'pages-address', publicUrl))[0]).toBe(400);
  // Through a proxy that passes on the wrong name, this would take the screens away.
  const { host } = new URL(site);
  const through = await admin(`${tracking}/pages-address`, {
    ...{ method: 'PUT', json: { value: site, version: 0 }, headers: { 'X-Forwarded-Host': host } },
  });
  expect((await through.json()).code).toBe('pages-in-use');
  expect(await db.selectFrom('settings').where('name', '=', 'pages.address').execute()).toEqual([]);
});

test('a tag manager waits for that address, and never loads with a personal link', async () => {
  const { logInAsAdmin, publicUrl, site, visit } = await start({ TRACKING: 'on' });
  const admin = await logInAsAdmin();
  await publish(admin, 'pots');
  await publish(admin, 'quiet', { untagged: true });
  expect(await put(admin, 'tag-manager', code)).toEqual([409, 'pages-not-apart']);
  await put(admin, 'pages-address', site);
  expect(await put(admin, 'tag-manager', code)).toEqual([200, undefined]);

  const tagged = await visit(`${site}/pots`);
  const html = await tagged.text();
  expect(html).toContain(`${code}\n</head>`);
  // What it asks waits for the script.
  expect(html.indexOf('window.vo =')).toBeLessThan(html.indexOf(code));
  expect(tagged.headers.get('Content-Security-Policy')).toContain("'unsafe-inline'");

  for (const address of ['/quiet', `/pots?${codeName}=unknown`]) {
    const page = await visit(site + address);
    expect(await page.text()).not.toContain(code);
    expect(page.headers.get('Content-Security-Policy')).not.toContain('unsafe');
  }
  const personal = await visit(`${site}/pots?${codeName}=unknown`);
  expect(personal.headers.get('Referrer-Policy')).toBe('strict-origin');

  // Without the address, the code stays but does nothing.
  await put(admin, 'pages-address', '', 1);
  expect(await (await visit(`${publicUrl}/pots`)).text()).not.toContain(code);
});

test('only administrators change it, and the activity log says so', async () => {
  const { logInAsAdmin, logInWithRole, site } = await start();
  const admin = await logInAsAdmin();
  const editor = await logInWithRole({ 'general.view': 'all', 'general.edit': 'all' });
  expect((await put(editor, 'pages-address', site))[0]).toBe(403);
  expect((await put(editor, 'tag-manager', code))[0]).toBe(403);
  await put(admin, 'pages-address', site);
  await put(admin, 'tag-manager', code);
  await put(admin, 'tag-manager', '', 1);

  const { pages } = await (await editor(tracking)).json();
  expect(pages).toMatchObject({ isApart: true, address: { value: site } });
  expect(pages.tagCode).toBeUndefined();
  const log = await db
    .selectFrom('activity')
    .select(['kind', 'details'])
    .where('kind', 'like', 'pages.%')
    .orderBy('id')
    .execute();
  expect(log.map(({ kind }) => kind)).toEqual([
    'pages.address',
    'pages.tag-manager',
    'pages.tag-manager-deleted',
  ]);
  expect(log[0]?.details).toEqual({ from: '', to: site });
});

test('both can be in .env', async () => {
  const env = { PAGES_URL: 'http://localhost:1', PAGES_TAG_MANAGER: code };
  const { logInAsAdmin, publicUrl, visit } = await start(env);
  const admin = await logInAsAdmin();
  await publish(admin, 'pots');
  expect((await visit(`${publicUrl}/pots`)).headers.get('Location')).toBe(
    'http://localhost:1/pots',
  );
  expect(await put(admin, 'pages-address', '')).toEqual([409, 'set-in-env']);
  expect(await put(admin, 'tag-manager', '')).toEqual([409, 'set-in-env']);
  await expect(startVocator({ db, env: { PAGES_URL: 'http://127.0.0.1:1' } })).rejects.toThrow(
    'PAGES_URL needs another domain than PUBLIC_URL',
  );
});
