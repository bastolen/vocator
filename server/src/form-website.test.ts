import { afterAll, beforeAll, expect, onTestFinished, test } from 'vitest';

import type { Permissions } from '@vocator/plugin-kit/server';

import { contrast, ownLook, Theme } from './email-style.ts';
import { formAfter, formTexts, type FormBlock, type FormContent } from './form-content.ts';
import { ownHtmlOf } from './form-html.ts';
import { frameAncestors, isAllowed, readWebsite } from './form-place.ts';
import { lookOf, readable, vocatorLook } from './form-style.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let send: Send;

const rights: Permissions = { 'forms.view': 'all', 'forms.edit': 'all' };
beforeAll(async () => {
  vocator = await startVocator({ db });
  send = await vocator.logInWithRole(rights);
});
afterAll(async () => {
  vocator.stop();
  await drop();
});

const question = (block: object) => block as unknown as FormBlock;
const email = question({
  id: 'e',
  type: 'email',
  name: 'email',
  title: 'Your email',
  required: true,
});
const course = question({
  ...{ id: 'c', type: 'dropdown', name: 'course', title: 'Course' },
  options: [{ label: 'Pots & pans', value: 'pots' }],
});

async function publish(more: Partial<FormContent> = {}, place: { ownHtml?: boolean } = {}) {
  const content: FormContent = {
    ...{ format: 1, blocks: [email, course], texts: formTexts.en, after: formAfter.en },
    ...more,
  };
  const { id } = await db
    .insertInto('forms')
    .values({
      ...{ name: 'Internal name', draft: content, published: content, ...place },
      ...{ revision: 'a', publishedRevision: 'a', publishedAt: new Date() },
      ...{ createdBy: null, changedBy: null },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

/** The list in the settings, until the end of the test. */
async function allowOnly(...websites: string[]) {
  const value = JSON.stringify({ websites: websites.join(', ') });
  await db
    .insertInto('settings')
    .values({ name: 'form-websites', value: value as never })
    .execute();
  onTestFinished(
    async () =>
      void (await db.deleteFrom('settings').where('name', '=', 'form-websites').execute()),
  );
}

let visitors = 0;
const at = (path: string, headers: Record<string, string> = {}, init: RequestInit = {}) =>
  fetch(`${vocator.publicUrl}/e${path}`, { redirect: 'manual', ...init, headers });
const post = (id: string, answers: Record<string, string>, headers: Record<string, string> = {}) =>
  at(
    `/forms/${id}`,
    { 'X-Forwarded-For': `198.51.100.${++visitors}`, ...headers },
    { method: 'POST', body: new URLSearchParams(answers) },
  );
const entriesOf = (id: string) =>
  db.selectFrom('formEntries').selectAll().where('formId', '=', id).execute();

const theme = Theme.parse({
  ...{ format: 1, name: 'Pale', fonts: [], sizes: { s: 12, m: 16, l: 20, xl: 30 } },
  colors: Object.entries({
    ...{ main: '#ffe08a', 'on-main': '#ffffff', text: '#cccccc', muted: '#dddddd' },
    ...{ background: '#ffffff', content: '#ffffff', line: '#eeeeee' },
  }).map(([key, value]) => ({ key, name: key, value })),
  style: {},
});

test('reads a website in what someone pasted', () => {
  expect(readWebsite(' https://www.Example.com/contact?a=1 ')).toBe('example.com');
  expect(readWebsite('shop.example.com')).toBe('shop.example.com');
  expect(readWebsite('localhost:3000')).toBe('localhost:3000');
  expect(readWebsite('münchen.de')).toBe('xn--mnchen-3ya.de');
  for (const wrong of ['', 'example', 'not a site.com', '*.example.com', 'javascript:alert(1)']) {
    expect(readWebsite(wrong)).toBeUndefined();
  }
  // A name that could add something to the header of the page.
  expect(readWebsite("example.com; script-src 'unsafe-inline'")).toBeUndefined();
});

test('a website includes what is below it, and nothing that only looks like it', () => {
  const websites = ['example.com'];
  expect(isAllowed(websites, 'https://example.com')).toBe(true);
  expect(isAllowed(websites, 'https://www.example.com')).toBe(true);
  expect(isAllowed(websites, 'https://notexample.com')).toBe(false);
  expect(isAllowed(websites, 'https://example.com.evil.test')).toBe(false);
  expect(isAllowed(websites, 'null')).toBe(false);
  expect(isAllowed(websites)).toBe(false);
  expect(isAllowed([])).toBe(true);
  expect(frameAncestors([])).toBe('*');
  expect(frameAncestors(websites)).toContain('https://*.example.com');
});

test('makes the colors of a theme strong enough to read', () => {
  const look = lookOf(theme);
  expect(contrast(look.text, look.paper)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(look.muted, look.paper)).toBeGreaterThanOrEqual(4.5);
  expect(contrast(look['button-text'], look['button-paper'])).toBeGreaterThanOrEqual(4.5);
  expect(contrast(look['field-line'], look.paper)).toBeGreaterThanOrEqual(3);
  // What is good already stays as it is.
  expect(readable('#1f5c45', '#ffffff', 4.5)).toBe('#1f5c45');
  expect(lookOf(ownLook)['button-paper']).toMatch(/^#/);
});

test('a theme can say what a form looks like', () => {
  const look = lookOf({
    ...theme,
    forms: {
      box: { background: '#000000', borderRadius: 0 },
      fields: { background: '#222222', borderColor: 'main', borderRadius: 20 },
      buttons: { background: '#ff0000', borderRadius: 99 },
    },
  });
  expect(look).toMatchObject({ paper: '#000000', corner: '0px', 'field-line': '#ffe08a' });
  expect(look).toMatchObject({ 'field-corner': '20px', 'button-corner': '99px' });
  expect(contrast(look['field-text'], look['field-paper'])).toBeGreaterThanOrEqual(4.5);
});

test('the script gives the form to any website', async () => {
  const id = await publish();
  const script = await at('/form.js');
  expect(script.headers.get('Content-Type')).toContain('javascript');
  expect(script.headers.get('Cross-Origin-Resource-Policy')).toBe('cross-origin');
  const code = await script.text();
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- Only checks that it is valid.
  expect(() => new Function(code)).not.toThrow();

  const response = await at(`/forms/${id}/script?email=ada@example.com`, {
    ...{ Origin: 'https://studio.test', Referer: 'https://studio.test/join?utm_source=mail' },
  });
  expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
  expect(response.headers.get('Access-Control-Allow-Credentials')).toBeNull();
  const { html, css, ...rest } = (await response.json()) as Record<string, string>;
  expect(rest).toEqual({ look: 'theme', language: 'en', direction: 'ltr' });
  expect(html).toContain('value="ada@example.com"');
  expect(html).not.toContain('Internal name');
  expect(css).toContain(vocatorLook['button-paper']);

  const asked = await at(`/forms/${id}`, {}, { method: 'OPTIONS' });
  expect([asked.status, asked.headers.get('Access-Control-Allow-Headers')]).toEqual([
    204,
    'Vocator-Form',
  ]);
});

test('a form with the look of the website only gets its layout', async () => {
  const id = await publish({ look: 'website' });
  const { look, css } = (await (await at(`/forms/${id}/script`)).json()) as Record<string, string>;
  expect(look).toBe('website');
  expect(css).not.toContain('#');
  expect(css).not.toContain('font-family');
  // A frame cannot take over anything, so it has the theme.
  expect(await (await at(`/forms/${id}`)).text()).toContain(vocatorLook['button-paper']);
});

test('uses the theme of the form', async () => {
  const { id } = await db
    .insertInto('themes')
    .values({ name: 'Pale', theme, css: '', file: Buffer.from(''), changedBy: null })
    .returning('id')
    .executeTakeFirstOrThrow();
  const form = await publish({ theme: id });
  // Published just now, as someone would do it.
  await db
    .updateTable('forms')
    .set({ revision: 'a'.repeat(32) })
    .execute();
  const json = { revision: 'a'.repeat(32) };
  expect((await send(`/auth/api/forms/${form}/publish`, { json })).status).toBe(200);
  expect(await (await at(`/forms/${form}`)).text()).toContain('--vf-button-paper:#ffe08a');
  const { themes } = (await (await send('/auth/api/themes')).json()) as {
    themes: { id: string; forms: number }[];
  };
  expect(themes.find((theme) => theme.id === id)?.forms).toBe(1);

  // A newer file is for drafts. Visitors keep what someone published.
  const colors = theme.colors.map((color) =>
    color.key === 'main' ? { ...color, value: '#112233' } : color,
  );
  await db
    .updateTable('themes')
    .set({ theme: { ...theme, colors } })
    .execute();
  expect(await (await at(`/forms/${form}`)).text()).toContain('--vf-button-paper:#ffe08a');
  const draft = await (await send(`/auth/api/forms/${form}/preview?version=draft`)).text();
  expect(draft).toContain('--vf-button-paper:#112233');
});

test('only the websites in the settings get a form', async () => {
  const id = await publish();
  await allowOnly('example.com');
  const status = async (headers = {}) => (await at(`/forms/${id}/script`, headers)).status;
  expect(await status({ Origin: 'https://www.example.com' })).toBe(200);
  expect(await status({ Origin: new URL(vocator.publicUrl).origin })).toBe(200);
  expect(await status({ Origin: 'https://evil.test' })).toBe(403);
  expect(await status()).toBe(403);
  const policy = (await at(`/forms/${id}`)).headers.get('Content-Security-Policy');
  expect(policy).toContain("frame-ancestors 'self' https://example.com http://example.com");
});

test('takes entries from own HTML only when that is on', async () => {
  const answers = { email: 'ada@example.com' };
  const closed = await publish();
  expect((await post(closed, answers)).status).toBe(400);
  expect(await entriesOf(closed)).toEqual([]);

  const id = await publish({}, { ownHtml: true });
  const from = {
    ...{ Referer: 'https://studio.test/join?utm_source=mail', 'X-Forwarded-For': '203.0.113.9' },
  };
  expect((await post(id, answers, from)).status).toBe(200);
  // Someone who presses the button twice sends one entry.
  expect((await post(id, answers, from)).status).toBe(200);
  const entries = await entriesOf(id);
  expect(entries).toMatchObject([
    { spam: null, page: 'https://studio.test/join', utm: { utm_source: 'mail' } },
  ]);
  expect((await post(id, { email: 'grace@example.com' }, from)).status).toBe(200);
  expect(await entriesOf(id)).toHaveLength(2);

  await post(id, { ...answers, 'contact-url': 'https://spam.test' });
  expect((await entriesOf(id)).filter(({ spam }) => spam)).toHaveLength(1);
});

test('own HTML with a wrong answer goes on with the form of Vocator', async () => {
  const id = await publish({}, { ownHtml: true });
  const response = await post(id, { email: 'ada@', course: 'pots' });
  expect(response.status).toBe(422);
  const page = await response.text();
  expect(page).toContain('value="ada@"');
  expect(page).toMatch(/name="_token" value="[^"]{20,}"/);
  expect(await entriesOf(id)).toEqual([]);
});

test('own HTML is refused from another website', async () => {
  const id = await publish({}, { ownHtml: true });
  await allowOnly('example.com');
  const answers = { email: 'ada@example.com' };
  expect((await post(id, answers, { Origin: 'https://evil.test' })).status).toBe(403);
  expect((await post(id, answers, { Origin: 'null' })).status).toBe(403);
  expect(await entriesOf(id)).toEqual([]);
  expect((await post(id, answers, { Origin: 'https://example.com' })).status).toBe(200);
  // Some browsers do not say the origin, and do say the page.
  const more = { Origin: 'null', Referer: 'https://www.example.com/' };
  expect((await post(id, answers, more)).status).toBe(200);
});

test('makes HTML to start from', () => {
  const showIf = { match: 'all', rules: [{ on: 'c', is: 'any', value: ['pots'] }] };
  const html = ownHtmlOf(
    {
      ...{ format: 1, texts: formTexts.en, after: formAfter.en },
      blocks: [
        ...[email, course],
        question({ id: 's', type: 'step', showIf }),
        question({ id: 't', type: 'text', name: 'plan', title: '<b>Plan</b>', required: true }),
      ],
    },
    'https://vocator.test/e/forms/f',
    { condition: 'Conditions -- here', country: '', plugin: '', trap: 'Leave this' },
  );
  expect(html).toContain('<form method="post" action="https://vocator.test/e/forms/f">');
  expect(html).toContain('<input type="email" name="email" required>');
  expect(html).toContain('<option value="pots">Pots &amp; pans</option>');
  // Nobody has to answer a question that may not be there.
  expect(html).toContain('&lt;b&gt;Plan&lt;/b&gt;\n    <input type="text" name="plan">');
  expect(html).toContain('<!-- Conditions - here -->');
});

test('turns own HTML on for a form, and writes that down once', async () => {
  const id = await publish();
  const json = { ownHtml: true };
  const address = `/auth/api/forms/${id}/own-html`;
  expect(await (await send(address, { method: 'PUT', json })).json()).toEqual(json);
  expect((await send(address, { method: 'PUT', json })).status).toBe(200);
  const found = await db
    .selectFrom('activity')
    .select('details')
    .where('kind', '=', 'form.own-html')
    .execute();
  expect(found).toHaveLength(1);
  expect(sure(found[0]).details).toMatchObject(json);
  const other = await vocator.logInWithRole({ 'forms.view': 'all' });
  expect((await other(address, { method: 'PUT', json })).status).toBe(403);
});
