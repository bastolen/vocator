import { createHash } from 'node:crypto';

import sharp from 'sharp';
import { afterAll, beforeAll, expect, test } from 'vitest';

import type { Permissions } from '@vocator/plugin-kit/server';

import { Content, type Block, type Leaf } from './email-content.ts';
import { fillHtml } from './email-render.ts';
import { ownLook, resolvePage } from './email-style.ts';
import { addressFrom, addressProblem, type PageContent } from './page-content.ts';
import { renderPage } from './page-render.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let send: Send;

const path = '/auth/api/pages';
const rights: Permissions = { 'pages.view': 'all', 'pages.edit': 'all', 'pages.delete': 'all' };

beforeAll(async () => {
  vocator = await startVocator({ db });
  send = await vocator.logInWithRole(rights);
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

const put = (json: unknown) => ({ method: 'PUT', json });
const remove = { method: 'DELETE' };
const newRevision = () => crypto.randomUUID().replaceAll('-', '');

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

const heading = (text: string): Leaf => ({
  ...{ id: 'heading', type: 'heading', level: 1 },
  text: [{ type: 'text', text }],
});
const content = (...blocks: Block[]): PageContent => ({
  ...{ format: 1, title: 'Pottery', description: 'Learn it', language: 'en', blocks },
});

const make = async (name: string, address?: string): Promise<string> =>
  (await answer(send(path, { json: { name, address } }), 201)).id;
const read = (id: string) => answer(send(`${path}/${id}`));

async function save(id: string, draft: unknown) {
  const { revision } = await read(id);
  const to = newRevision();
  return answer(send(`${path}/${id}`, put({ content: draft, from: [revision], to })));
}
async function publish(id: string) {
  const { revision } = await read(id);
  return answer(send(`${path}/${id}/publish`, { json: { revision } }));
}
/** As a visitor, who is not logged in. */
const visit = (address: string, headers = {}) =>
  fetch(vocator.publicUrl + address, { headers, redirect: 'manual' });

async function live(name: string, address: string, ...blocks: Block[]) {
  const id = await make(name, address);
  await save(id, content(...(blocks.length ? blocks : [heading(name)])));
  await publish(id);
  return id;
}

const html = (blocks: Block[], more: Partial<PageContent> = {}) =>
  fillHtml(renderPage({ ...content(...blocks), ...more }).html, {});

test('every route needs its permission', async () => {
  const id = await live('Rights', 'rights');
  const { revision, draft } = await read(id);
  const reader = await vocator.logInWithRole({ 'pages.view': 'all' });
  const editor = await vocator.logInWithRole({ 'pages.view': 'all', 'pages.edit': 'all' });
  const nobody = await vocator.logInWithRole({ 'emails.view': 'all' });
  for (const address of [path, `${path}/${id}`, `${path}/${id}/preview`]) {
    expect((await reader(address)).status).toBe(200);
    expect((await nobody(address)).status).toBe(403);
  }
  const changes: [string, object][] = [
    [path, { json: { name: 'New' } }],
    [`${path}/${id}`, put({ content: draft, from: [revision], to: newRevision() })],
    [`${path}/${id}/name`, put({ name: 'New' })],
    [`${path}/${id}/address`, put({ address: 'new' })],
    [`${path}/${id}/home`, put({ isHome: true })],
    [`${path}/${id}/copy`, { json: { name: 'New' } }],
    [`${path}/${id}/publish`, { json: { revision } }],
    [`${path}/${id}/unpublish`, { json: {} }],
    [`${path}/${id}/discard`, { json: { revision } }],
    [`${path}/${id}`, remove],
  ];
  for (const [address, options] of changes) {
    expect([address, (await reader(address, options)).status]).toEqual([address, 403]);
  }
  expect((await editor(`${path}/${id}`, remove)).status).toBe(403);
});

test('a visitor gets what is published, and nothing of the draft', async () => {
  const id = await make('Summer course');
  expect((await read(id)).address).toBe('summer-course');
  expect((await visit('/summer-course', { accept: 'text/html' })).status).toBe(404);

  await save(id, content(heading('Clay for everyone')));
  await publish(id);
  await save(id, content(heading('Not ready yet')));
  const found = await visit('/summer-course');
  expect(found.status).toBe(200);
  expect(found.headers.get('content-type')).toBe('text/html; charset=utf-8');
  expect(found.headers.get('set-cookie')).toBeNull();
  const body = await found.text();
  expect(body).toContain('<h1>Clay for everyone</h1>');
  expect(body).toContain(`<link rel="canonical" href="${vocator.publicUrl}/summer-course">`);
  expect(body).not.toContain('Not ready yet');
  // However someone types it.
  expect((await visit('/Summer-Course/')).status).toBe(200);

  const { pages } = await answer(send(path));
  expect(pages.find((page: { id: string }) => page.id === id)).toMatchObject({
    ...{ address: 'summer-course', published: true, changed: true },
  });

  await answer(send(`${path}/${id}/unpublish`, { json: {} }));
  expect((await visit('/summer-course', { accept: 'text/html' })).status).toBe(404);
  await expectRefused(send(`${path}/${id}/unpublish`, { json: {} }), 409, 'page-not-published');
  expect((await read(id)).draft.blocks[0].text[0].text).toBe('Not ready yet');
});

test('the security policy allows no scripts, and only the styles of the page', async () => {
  const text = '<script>alert(1)</script>"\'&';
  await live('Safe', 'safe', {
    ...{ id: 'text', type: 'text', style: { background: '#ff0000' } },
    lines: [{ text: [{ type: 'text', text, link: 'https://example.com/?a="&b' }] }],
  });
  const found = await visit('/safe');
  const body = await found.text();
  const styles = sure(sure(body.match(/<style>([^]*?)<\/style>/))[1]);
  const hash = createHash('sha256').update(styles).digest('base64');
  expect(sure(found.headers.get('content-security-policy')).split('; ')).toEqual([
    "default-src 'none'",
    "img-src 'self'",
    `style-src 'sha256-${hash}'`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ]);
  expect(body).not.toMatch(/<script| style=| on\w+=/);
  expect(body).toContain('&#60;script&#62;alert(1)');
});

test('an address is safe, free and not one of Vocator itself', async () => {
  const good = ['a', 'summer-2026', 'courses/pottery', 'setup', 'authors', 'e-mail'];
  expect(good.filter(addressProblem)).toEqual([]);
  const bad = ['', 'A', 'a b', '-a', 'a-', 'a--b', 'a//b', '/a', 'a/', 'a.html', 'é', '../a'];
  expect(bad.map(addressProblem)).toEqual(bad.map(() => 'address-letters'));
  const own = [
    ...['auth', 'auth/x', 'api', 'assets', 'media/x'],
    ...['r/x', 'e', 'v', 'v/x', 'unsubscribe', 'preferences', 'webhooks/x'],
  ];
  expect(own.map(addressProblem)).toEqual(own.map(() => 'address-reserved'));

  expect(addressFrom('  Café & Bar: Søndag! ')).toBe('cafe-bar-sondag');
  expect(addressFrom('API')).toBe('page-api');
  expect(addressFrom('عربي')).toBe('page');

  await make('Taken', 'taken');
  await expectRefused(send(path, { json: { name: 'x', address: 'taken' } }), 409, 'address-taken');
  await expectRefused(
    send(path, { json: { name: 'x', address: 'media/x' } }),
    400,
    'address-reserved',
  );
  await expectRefused(send(path, { json: { name: 'x', address: 'a b' } }), 400, 'address-letters');
  expect((await read(await make('Taken'))).address).toBe('taken-2');
  expect((await read(await make('Below', '/courses/below/'))).address).toBe('courses/below');
});

test('an old address goes on to the new one, until another page takes it', async () => {
  const id = await live('Move', 'before');
  const move = (address: string) => send(`${path}/${id}/address`, put({ address }));
  await answer(move('courses/after'));
  const moved = await visit('/before?from=email');
  expect([moved.status, moved.headers.get('location')]).toEqual([301, '/courses/after?from=email']);
  expect(moved.headers.get('cache-control')).toBe('no-cache');
  // Without another version, because the address is not in the stored HTML.
  expect(await (await visit('/courses/after')).text()).toContain('/courses/after">');

  // A name does not take the old address of another page, but a person can.
  expect((await read(await make('Before'))).address).toBe('before-2');
  await live('Other', 'before');
  expect(await (await visit('/before')).text()).toContain('<h1>Other</h1>');
  await expectRefused(move('before'), 409, 'address-taken');

  await answer(move('courses/again'));
  await answer(move('courses/after'));
  expect((await visit('/courses/after')).status).toBe(200);
  expect((await visit('/courses/again')).headers.get('location')).toBe('/courses/after');
  await answer(send(`${path}/${id}/unpublish`, { json: {} }));
  expect((await visit('/courses/again', { accept: 'text/html' })).status).toBe(404);
});

test('a page has to be finished before it is published', async () => {
  const id = await make('Unfinished');
  const refused = async () => {
    const { revision } = await read(id);
    await expectRefused(
      send(`${path}/${id}/publish`, { json: { revision } }),
      400,
      'page-not-finished',
    );
  };
  await refused();
  const image: Leaf = { id: 'image', type: 'image', picture: crypto.randomUUID() };
  const field: Leaf = {
    ...{ id: 'field', type: 'text' },
    lines: [{ text: [{ type: 'field', field: 'email:unsubscribe_link', fallback: '' }] }],
  };
  const { problems } = await save(id, {
    ...content(image, field),
    ...{ title: ' ', picture: crypto.randomUUID() },
  });
  expect(problems.map(({ at, problem }: { at: string; problem: string }) => [at, problem])).toEqual(
    [
      ['title', 'empty'],
      ['field', 'tag'],
      ['image', 'gone'],
      ['picture', 'gone'],
    ],
  );
  await refused();
});

test('a page refuses what it cannot show yet', async () => {
  const id = await make('Refuses');
  const { revision } = await read(id);
  const plugin = { id: 'p', type: 'plugin', plugin: 'example', block: 'example', content: {} };
  for (const wrong of [
    content(plugin as unknown as Block),
    { ...content(), language: 'xx' },
    { ...content(), style: { css: '& { background: url(https://example.com/a.png) }' } },
    { ...content(), style: { width: 5000 } },
  ]) {
    const saved = send(
      `${path}/${id}`,
      put({ content: wrong, from: [revision], to: newRevision() }),
    );
    expect((await saved).status).toBe(400);
  }
});

test('two people do not save over each other, and a draft can be thrown away', async () => {
  const id = await live('Together', 'together');
  const { revision } = await read(id);
  await save(id, content(heading('Mine')));
  await expectRefused(
    send(`${path}/${id}`, put({ content: content(), from: [revision], to: newRevision() })),
    409,
    'draft-changed',
  );
  await answer(send(`${path}/${id}/discard`, { json: { revision: (await read(id)).revision } }));
  const after = await read(id);
  expect(after.draft).toEqual(after.published);
  expect(after.revision).toBe(after.publishedRevision);
});

test('a page shows its pictures, and says so when one is gone', async () => {
  const data = await sharp({
    create: { ...{ width: 40, height: 20, channels: 3 }, background: '#335577' },
  })
    .png()
    .toBuffer();
  const uploaded = await send('/auth/api/files', {
    ...{ method: 'POST', body: new Uint8Array(data) },
    headers: { 'Content-Type': 'image/png', 'File-Name': 'Clay' },
  });
  const picture = await answer(Promise.resolve(uploaded), 201);
  const id = await make('With pictures', 'pictures');
  const image: Leaf = { id: 'image', type: 'image', picture: picture.id, alt: 'A bowl' };
  const silent: Leaf = { id: 'silent', type: 'image', picture: picture.id };
  const social: Leaf = {
    ...{ id: 'social', type: 'social', named: true },
    links: [{ network: 'x', link: 'https://x.com/clay', name: '' }],
  };
  await save(id, { ...content(image, silent, social), picture: picture.id });
  await publish(id);
  const body = await (await visit('/pictures')).text();
  expect(body).toContain(`<img src="${picture.path}" alt="A bowl" width="40" height="20"`);
  expect(body).toContain(`<img src="${picture.path}" alt="" width="40" height="20"`);
  expect(body).toMatch(/<img src="\/media\/icons\/x-[^>]* alt=""[^>]*><\/a>/);
  expect(body).toContain(`content="${vocator.publicUrl}${picture.path}"`);

  const admin = await vocator.logInAsAdmin();
  const uses = await answer(admin(`/auth/api/files/${picture.id}/uses`));
  expect(uses.pages).toEqual([{ id, name: 'With pictures', published: true, inBin: false }]);
  await answer(admin(`/auth/api/files/${picture.id}`, remove));
  expect((await read(id)).problems).toEqual([
    { at: 'image', problem: 'gone' },
    { at: 'silent', problem: 'gone' },
    { at: 'picture', problem: 'gone' },
  ]);
  // What is published stays as it is.
  expect((await visit('/pictures')).status).toBe(200);
});

test('the activity log says who did what', async () => {
  const id = await live('Logged', 'logged');
  await answer(send(`${path}/${id}/name`, put({ name: 'Logged again' })));
  await answer(send(`${path}/${id}/address`, put({ address: 'logged-again' })));
  const copy = await answer(send(`${path}/${id}/copy`, { json: { name: 'Copy' } }), 201);
  expect((await read(copy.id)).published).toBeNull();
  await answer(send(`${path}/${id}/unpublish`, { json: {} }));
  await answer(send(`${path}/${id}`, remove));
  const kinds = await db
    .selectFrom('activity')
    .select('kind')
    .where('subjectId', 'in', [id, copy.id])
    .orderBy('id')
    .execute();
  expect(kinds.map(({ kind }) => kind)).toEqual(
    ['made', 'published', 'renamed', 'moved', 'copied', 'unpublished', 'deleted'].map(
      (kind) => `page.${kind}`,
    ),
  );
});

test('the preview shows the draft in a frame that can do nothing', async () => {
  const id = await live('Preview', 'preview');
  await save(id, content(heading('Next')));
  const draft = await send(`${path}/${id}/preview`);
  expect(draft.headers.get('content-security-policy')).toContain('sandbox');
  expect(await draft.text()).toContain('<h1>Next</h1>');
  const now = await send(`${path}/${id}/preview?version=live`);
  expect(await now.text()).toContain('<h1>Preview</h1>');
});

test('the HTML has the structure that a screen reader needs', () => {
  const text = (text: string) => [{ type: 'text' as const, text }];
  const made = html([
    heading('Top'),
    {
      ...{ id: 'list', type: 'list', ordered: true, reversed: true },
      items: [{ text: text('Two') }, { text: text('One') }, { text: text('Deeper'), level: 1 }],
    },
    {
      ...{ id: 'table', type: 'table', headerRow: true, caption: text('Prices') },
      rows: [
        [text('Course'), text('Price')],
        [text('Clay'), text('20')],
      ],
    },
    {
      ...{ id: 'details', type: 'details' },
      summary: text('More'),
      lines: [{ text: text('Yes') }],
    },
    { ...{ id: 'quote', type: 'quote' }, lines: [{ text: text('Fun') }], by: 'Noor' },
  ])
    // Classes only say how it looks.
    .replace(/ class="[^"]*"/g, '');
  expect(made).toContain('<html lang="en" dir="ltr">');
  expect(made).toContain('<h1>Top</h1>');
  expect(made).toContain(
    '<ol start="2" reversed><li>Two</li><li>One<ol><li>Deeper</li></ol></li></ol>',
  );
  expect(made).toContain('<caption>Prices</caption><thead><tr><th scope="col">Course</th>');
  expect(made).toContain('<details><summary>More</summary><div><p>Yes</p></div></details>');
  expect(made).toContain('<blockquote><p>Fun</p></blockquote><figcaption>Noor</figcaption>');
  expect(html([], { language: 'ar' })).toContain('<html lang="ar" dir="rtl">');
  expect(html([], { hidden: true })).toContain('<meta name="robots" content="noindex">');
});

test('columns go under each other on a phone, and a group can fill the screen', () => {
  const column = { width: 1, blocks: [heading('In a column')] };
  const made = html([
    { id: 'columns', type: 'columns', columns: [column, column] },
    {
      ...{ id: 'group', type: 'section', blocks: [heading('Wide')] },
      style: { background: '#112233', width: 'full' },
    },
  ]);
  expect(made).toMatch(/@media \(max-width:599\.98px\)\{\.v-s\d+\{flex-direction:column;/);
  expect(made).toContain('border-image:conic-gradient(#112233 0 0) fill 0 / 0 / 0 100vw;');
  // It ends at the bottom of the page, without a line of another colour below it.
  expect(resolvePage(ownLook, content(heading('Top')))).toMatchObject({ padding: { top: 20 } });
  const full: Block = { id: 'full', type: 'section', blocks: [], style: { width: 'full' } };
  expect(resolvePage(ownLook, content(full))).toMatchObject({ padding: { top: 0, bottom: 0 } });
});

test('a cover has any blocks on it, in the colours of the cover', () => {
  const button: Extract<Leaf, { type: 'button' }> = {
    ...{ id: 'b', type: 'button', link: 'https://example.com/' },
    text: [{ type: 'text', text: 'Join' }],
  };
  const made = html([
    {
      ...{ id: 'c', type: 'cover', style: { background: '#112233' } },
      blocks: [
        {
          ...{ id: 'r', type: 'columns' },
          columns: [
            { width: 1, blocks: [heading('Only a title') as typeof button] },
            { width: 1, blocks: [button] },
          ],
        },
      ],
    },
  ]);
  expect(made).toMatch(/class="v-cover [^>]*><div><div class="v-columns/);
  const name = sure(sure(made.match(/<a href="https:\/\/example\.com\/" class="(v-s\d+)"/))[1]);
  const css = sure(made.match(new RegExp(`\\.${name}\\{([^}]*)`)))[1];
  expect(css).toContain('color:#112233');
  expect(css).toContain('background-color:#ffffff');
});

test('a table has its border around the cells, and not around itself', () => {
  const rows = [[[{ type: 'text' as const, text: 'Clay' }]]];
  const made = html([{ id: 'table', type: 'table', rows }]);
  const name = sure(sure(made.match(/class="v-table (v-s\d+)"/))[1]);
  expect(sure(made.match(new RegExp(`\\.${name}\\{([^}]*)`)))[1]).not.toContain('border');
  expect(made.match(/border:1px solid/g)).toHaveLength(1);
});

test('CSS of a theme and of a block works in a page', () => {
  const theme = { ...ownLook, css: 'h1 { color: red }' };
  const own = { ...heading('Own'), style: { css: '& { opacity: 0.5 }', classes: ['big'] } } as Leaf;
  const made = fillHtml(renderPage(content(own), theme).html, {});
  expect(made).toContain('.v-email h1 { color: red !important; }');
  expect(made).toMatch(/\.v-1\S* \{ opacity: 0\.5 !important; \}/);
  expect(made).toContain('class="v-1 v-heading big ');
});

test('one page is the home page, on the bare domain', async () => {
  const browser = { accept: 'text/html' };
  const setHome = (id: string, isHome: boolean) => send(`${path}/${id}/home`, put({ isHome }));
  const site = vocator.publicUrl.replace(/\/$/, '');
  // Without one, the bare domain goes to the app.
  expect((await visit('/', browser)).headers.get('location')).toBe('/auth');
  const one = await live('Home one', 'home-one');
  const two = await make('Home two', 'home-two');
  await answer(setHome(one, true));
  const page = await visit('/', browser);
  expect(page.status).toBe(200);
  const html = await page.text();
  expect(html).toContain('Home one');
  expect(html).toContain(`<link rel="canonical" href="${site}/">`);
  // Its own address still works, and says that the other one is the real one.
  const byAddress = await (await visit('/home-one')).text();
  expect(byAddress).toContain(`<link rel="canonical" href="${site}/">`);

  // Another one takes its place, and starts when it is published.
  await answer(setHome(two, true));
  expect([(await read(one)).isHome, (await read(two)).isHome]).toEqual([false, true]);
  expect((await visit('/', browser)).headers.get('location')).toBe('/auth');
  await save(two, content(heading('Number two')));
  await publish(two);
  expect(await (await visit('/', browser)).text()).toContain('Number two');
  await answer(setHome(two, false));
  expect((await visit('/', browser)).headers.get('location')).toBe('/auth');

  const kinds = await db
    .selectFrom('activity')
    .select('kind')
    .where('kind', 'in', ['page.home', 'page.not-home'])
    .orderBy('id')
    .execute();
  expect(kinds.map(({ kind }) => kind)).toEqual(['page.home', 'page.home', 'page.not-home']);
});

test('two people who choose a home page at the same time leave only one', async () => {
  const ids = await Promise.all(['Race one', 'Race two', 'Race three'].map((name) => make(name)));
  const all = await Promise.all(ids.map((id) => send(`${path}/${id}/home`, put({ isHome: true }))));
  expect(all.map(({ status }) => status)).toEqual([200, 200, 200]);
  const homes = await db.selectFrom('pages').select('id').where('isHome', '=', true).execute();
  expect(homes).toHaveLength(1);
  await answer(send(`${path}/${sure(homes[0]).id}/home`, put({ isHome: false })));
});

test('a visitor hears that there is no page, in their language and without a script', async () => {
  const page = await visit('/nothing/here<b>', { accept: 'text/html', 'accept-language': 'nl' });
  expect(page.status).toBe(404);
  expect(page.headers.get('content-security-policy')).toContain("default-src 'none'");
  const html = await page.text();
  expect(html).toContain('<h1>Pagina niet gevonden</h1>');
  expect(html).toContain('<html lang="nl"');
  expect(html).toContain('content="noindex"');
  expect(html).not.toContain('here');
  const english = await visit('/nothing', { accept: 'text/html', 'accept-language': 'de' });
  expect(await english.text()).toContain('<h1>Page not found</h1>');
  // The address of a draft says no more than that.
  await make('Secret plans', 'secret-plans');
  expect((await visit('/secret-plans', { accept: 'text/html' })).status).toBe(404);
  // Only who asks for a page gets one.
  const noPicture = await visit('/nothing.png', { accept: 'image/png' });
  expect(noPicture.headers.get('content-type')).toMatch(/json/);
});

test('search engines find the published pages, and not the hidden ones', async () => {
  const site = vocator.publicUrl.replace(/\/$/, '');
  const shown = await live('Shown', 'site/shown');
  const hidden = await make('Hidden', 'site/hidden');
  await save(hidden, { ...content(heading('Hidden')), hidden: true });
  await publish(hidden);
  await make('Only a draft', 'site/draft');
  const map = async () => (await visit('/sitemap.xml')).text();
  expect(await map()).toContain(`<loc>${site}/site/shown</loc><lastmod>`);
  expect(await map()).not.toMatch(/hidden|draft/);
  await answer(send(`${path}/${shown}/home`, put({ isHome: true })));
  expect(await map()).toContain(`<loc>${site}/</loc>`);
  expect(await map()).not.toContain('site/shown');
  await answer(send(`${path}/${shown}/unpublish`, { json: {} }));
  expect(await map()).not.toContain(`<loc>${site}/</loc>`);
  expect(await (await visit('/robots.txt')).text()).toContain(`Sitemap: ${site}/sitemap.xml`);
});

const menu = (more = {}): Leaf => ({
  ...{ id: 'menu', type: 'menu' },
  links: [
    { text: 'Courses', link: 'https://example.com/courses' },
    { text: 'About <us>', link: 'https://example.com/about' },
    { text: 'Not finished', link: '' },
  ],
  ...more,
});

test('a menu is a list of links, which folds on a phone without a script', () => {
  const simple = html([menu()]);
  expect(simple).toContain('<nav aria-label="Menu"><ul role="list"');
  expect(simple).toMatch(/<a href="https:\/\/example.com\/about"[^>]*>About &#60;us&#62;<\/a>/);
  expect(simple).not.toContain('Not finished');
  expect(simple).not.toContain('<details');
  const folded = html([menu({ folds: true, title: 'Meer' })]);
  expect(folded).toContain('<nav aria-label="Meer">');
  expect(folded).toMatch(/<details[^>]*><summary[^>]*>Meer<\/summary><ul/);
  // Only one of the two lists shows, so a screen reader does not say it twice.
  const shown = sure(/<ul role="list" class="(v-s\d+)"/.exec(folded))[1];
  expect(folded).toContain(`@media (max-width:599.98px){.${shown}{display:none;}}`);
  expect(html([menu({ links: [] })])).not.toContain('<nav');
});

test('a menu has to be finished, and no email can have one', async () => {
  const id = await make('With a menu');
  const problems = async (block: Leaf) => (await save(id, content(block))).problems;
  expect(await problems(menu({ links: [] }))).toEqual([{ at: 'menu', problem: 'menu' }]);
  expect(await problems(menu({ links: [{ text: ' ', link: 'https://example.com' }] }))).toEqual([
    { at: 'menu', problem: 'menu-text' },
  ]);
  expect(await problems(menu())).toEqual([{ at: 'menu-link', problem: 'link' }]);
  const email = { format: 3, subject: [], preview: [], blocks: [menu()] };
  expect(Content.safeParse(email).success).toBe(false);
  expect(Content.safeParse({ ...email, blocks: [heading('Hi')] }).success).toBe(true);
});

const patterns = '/auth/api/patterns';
const withRights: Permissions = {
  ...rights,
  ...{ 'patterns.view': 'all', 'patterns.edit': 'all', 'patterns.delete': 'all' },
  ...{ 'emails.view': 'all', 'emails.edit': 'all' },
};

test('publishing a synced pattern changes the published pages with it', async () => {
  const both = await vocator.logInWithRole(withRights);
  const links = [{ text: 'Home', link: 'https://example.com' }];
  const blocks = (text: string) => ({ format: 3, blocks: [heading(text), menu({ links })] });
  const made = both(patterns, { json: { name: 'Header', synced: true, content: blocks('Old') } });
  const { id: pattern } = await answer(made, 201);
  const page = await live('With a header', 'with-header', {
    ...{ id: 'p', type: 'pattern', pattern },
  } as Block);
  const other = await make('Only a draft of it', 'draft-header');
  await save(other, content({ id: 'p', type: 'pattern', pattern }));
  const shown = async () => (await visit('/with-header')).text();
  expect(await shown()).toContain('Old');
  expect(await shown()).toContain('<nav');

  const uses = await answer(both(`${patterns}/${pattern}/uses`));
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  expect(uses.pages.toSorted(byName)).toEqual([
    { id: other, name: 'Only a draft of it', published: false },
    { id: page, name: 'With a header', published: true },
  ]);
  const [row] = (await answer(both(patterns))).filter(({ id }: { id: string }) => id === pattern);
  expect(row).toMatchObject({ emails: 0, pages: 2, onlyPages: true, onlyEmails: false });

  const change = async (content: unknown) => {
    const { revision } = await answer(both(`${patterns}/${pattern}`));
    const to = newRevision();
    await answer(both(`${patterns}/${pattern}`, put({ content, from: [revision], to })));
    return to;
  };
  let revision = await change(blocks('New'));
  expect(await shown()).toContain('Old');
  // Who may not change pages does not do that through a pattern either.
  const { 'pages.edit': _, ...less } = withRights;
  const without = await vocator.logInWithRole(less);
  const publishIt = { json: { revision } };
  expect((await without(`${patterns}/${pattern}/publish`, publishIt)).status).toBe(403);
  const published = await answer(both(`${patterns}/${pattern}/publish`, publishIt));
  expect(published).toEqual({ emails: 0, pages: 1 });
  expect(await shown()).toContain('New');
  expect(await shown()).not.toContain('Old');

  // What a page cannot have does not come on it through a pattern.
  const field = { type: 'field', field: 'email:view_online_link', fallback: '' } as const;
  revision = await change({ format: 3, blocks: [{ ...heading('Hi'), text: [field] }] });
  const again = both(`${patterns}/${pattern}/publish`, { json: { revision } });
  await expectRefused(again, 409, 'pattern-on-pages');
  expect(await shown()).toContain('New');

  // After it is deleted, the page keeps what it had.
  await answer(both(`${patterns}/${pattern}`, remove));
  expect(await shown()).toContain('New');
  const { draft, problems } = await read(page);
  expect(draft.blocks.map(({ type }: Block) => type)).toEqual(['heading', 'menu']);
  expect(problems).toEqual([]);
});

test('a pattern with a menu does not get in an email', async () => {
  const both = await vocator.logInWithRole(withRights);
  const content = { format: 3, blocks: [heading('Plain')] };
  const { id: pattern } = await answer(
    both(patterns, { json: { name: 'Footer', synced: true, content } }),
    201,
  );
  const { id: email } = await answer(both('/auth/api/emails', { json: { name: 'Mail' } }), 201);
  const { draft, revision } = await answer(both(`/auth/api/emails/${email}`));
  const next = { ...draft, blocks: [{ id: 'p', type: 'pattern', pattern }] };
  const json = { name: 'Mail', content: next, from: [revision], to: newRevision() };
  await answer(both(`/auth/api/emails/${email}`, put(json)));
  const { revision: from } = await answer(both(`${patterns}/${pattern}`));
  const to = newRevision();
  const links = [{ text: 'Home', link: 'https://example.com' }];
  const withMenu = { format: 3, blocks: [menu({ links })] };
  await answer(both(`${patterns}/${pattern}`, put({ content: withMenu, from: [from], to })));
  const again = both(`${patterns}/${pattern}/publish`, { json: { revision: to } });
  await expectRefused(again, 409, 'pattern-in-emails');
  // The preview shows it as a page, because an email would leave it out.
  expect(await (await both(`${patterns}/${pattern}/preview`)).text()).toContain('<nav');
});

test('a link that someone fixes in an email changes on the pages with that pattern', async () => {
  const both = await vocator.logInWithRole(withRights);
  const [wrong, right] = ['https://example.com/wrong', 'https://example.com/right'];
  const text = [{ type: 'text' as const, text: 'Order' }];
  const button = { ...{ id: 'b', type: 'button', link: wrong }, text };
  const json = { name: 'Order', synced: true, content: { format: 3, blocks: [button] } };
  const { id: pattern } = await answer(both(patterns, { json }), 201);
  const block = { ...{ id: 'p', type: 'pattern', pattern } } as Block;
  const page = await live('With a button', 'with-button', block);

  const emails = '/auth/api/emails';
  const { id } = await answer(both(emails, { json: { name: 'News' } }), 201);
  const { revision } = await answer(both(`${emails}/${id}`));
  const to = newRevision();
  const draft = { ...{ format: 3, subject: text, preview: [], utm: {} }, blocks: [block] };
  await answer(
    both(`${emails}/${id}`, put({ name: 'News', content: draft, from: [revision], to })),
  );
  await answer(both(`${emails}/${id}/publish`, { json: { revision: to, note: '' } }), 201);

  const which = { now: wrong, places: ['1 Order'] };
  const found = await answer(both(`${emails}/${id}/links/patterns`, { json: which }));
  expect(found).toMatchObject([{ isLive: true, pages: [{ id: page, name: 'With a button' }] }]);
  const fix = { json: { ...which, address: right, patterns: [{ id: pattern }] } };
  const { 'pages.edit': _, ...less } = withRights;
  const without = await vocator.logInWithRole(less);
  expect((await without(`${emails}/${id}/links/fix`, fix)).status).toBe(403);
  expect(await (await visit('/with-button')).text()).toContain(wrong);
  await answer(both(`${emails}/${id}/links/fix`, fix));
  const shown = await (await visit('/with-button')).text();
  expect(shown).toContain(right);
  expect(shown).not.toContain(wrong);
});
