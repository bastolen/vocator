import { setTimeout } from 'node:timers/promises';

import { afterAll, beforeAll, expect, test, vi } from 'vitest';

import { connect } from './database.ts';
import { ownLook } from './email-style.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';
import { writeZip } from './zip.ts';

const { url, drop } = await createTestDatabase();
const page = { headers: { Accept: 'text/html,application/xhtml+xml,*/*;q=0.8' } };
const code = crypto.randomUUID();
const mint = '#00aa77';

let vocator: Awaited<ReturnType<typeof startVocator>>;
let visitor: Send;
let withoutTheme: string;

/** Starts with a connection of its own, which then goes away under it. */
beforeAll(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const own = connect(String(url));
  vocator = await startVocator({ db: own });
  const admin = await vocator.logInAsAdmin();
  const broken = vi.spyOn(own, 'selectFrom').mockImplementation(() => {
    throw new Error('The connection to 10.0.0.5 is gone');
  });
  ({ visitor } = vocator);
  withoutTheme = await (await visitor('/courses', page)).text();
  broken.mockRestore();

  const colors = ownLook.colors.map((color) =>
    color.key === 'main' ? { ...color, value: mint } : color,
  );
  const body = writeZip({ 'theme.json': JSON.stringify({ ...ownLook, name: 'Mint', colors }) });
  const added = await admin('/auth/api/themes', {
    method: 'POST',
    body: body as BodyInit,
    headers: { 'Content-Type': 'application/zip' },
  });
  const { id } = await added.json();
  await admin('/auth/api/themes/default', { method: 'PUT', json: { id } });
  // The page is made again right after the answer.
  await setTimeout(500);
  await own.destroy();
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

test.for([
  '/',
  '/courses',
  `/e/forms/${code}`,
  `/r/${code}`,
  `/v/${code.replaceAll('-', '')}`,
  `/unsubscribe/${code}`,
])('shows a page at %s while the database is away', async (path) => {
  const response = await visitor(path, page);
  expect(response.status).toBe(500);
  expect(response.headers.get('Content-Type')).toContain('text/html');
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  const text = await response.text();
  expect(text).toContain('This page does not work right now');
  expect(text).toContain('This is not because of you. Try again in a few minutes.');
  expect(text).toMatch(/<a href=""[^>]*><span>Try again</);
  // Nothing about Vocator or about what went wrong.
  expect(text).not.toMatch(/vocator|10\.0\.0\.5|invalid/i);
});

test('has the look of the default theme, also after a change', async () => {
  expect(withoutTheme).toContain('This page does not work right now');
  expect(withoutTheme).not.toContain(mint);
  expect(await (await visitor('/courses', page)).text()).toContain(mint);
});

test('follows the language of the browser', async () => {
  const headers = { ...page.headers, 'Accept-Language': 'nl-BE,nl;q=0.9' };
  const response = await visitor('/courses', { headers });
  expect(response.headers.get('Vary')).toContain('Accept-Language');
  const text = await response.text();
  expect(text).toContain('<html lang="nl"');
  expect(text).toContain('Deze pagina werkt nu even niet');
});

test('shows it in the frame of a website, but only a form', async () => {
  const policyOf = async (path: string) =>
    (await visitor(path, page)).headers.get('Content-Security-Policy');
  expect(await policyOf(`/e/forms/${code}`)).toContain('frame-ancestors *');
  expect(await policyOf('/courses')).toContain("frame-ancestors 'none'");
});

test('shows it to who sends a form without scripts, and gives a script data', async () => {
  const body = new URLSearchParams({ email: 'ada@example.com' });
  const send = (headers: Record<string, string>) =>
    visitor(`/e/forms/${code}`, {
      ...{ method: 'POST', body },
      headers: {
        ...{ ...page.headers, ...headers },
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    });
  const shown = await send({});
  expect(shown.status).toBe(500);
  expect(await shown.text()).toContain('This page does not work right now');
  const data = await send({ 'Vocator-Form': 'send' });
  expect(data.headers.get('Content-Type')).toContain('application/json');
});

test('has no theme of a website under /auth, and keeps data for an API', async () => {
  const text = await (await visitor('/auth/login', page)).text();
  expect(text).toContain('This page does not work right now');
  expect(text).not.toContain(mint);
  for (const path of ['/api/health', '/auth/api/session']) {
    const response = await visitor(path, page);
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ code: 'server-error' });
  }
});
