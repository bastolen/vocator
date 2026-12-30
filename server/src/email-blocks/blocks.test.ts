import { expect, test } from 'vitest';

import { Content, findProblems, type Block, type Part } from '../email-content.ts';
import {
  fill,
  fillHtml,
  findMistake,
  render,
  toMjml,
  type Media,
  type Pieces,
} from '../email-render.ts';
import { contrast, mix, ownLook } from '../email-style.ts';
import { iconColour } from '../social-icons.ts';
import { sure } from '../sure.ts';

const text = (text: string, look = {}): Part => ({ type: 'text', text, ...look });
const firstName: Part = { type: 'field', field: 'contact:first_name', fallback: 'friend' };
const email = (...blocks: Block[]) =>
  Content.parse({ format: 3, subject: [text('Hello')], preview: [], blocks });
const accepts = (block: object) =>
  Content.safeParse({ format: 3, subject: [], preview: [], blocks: [block] }).success;
async function show(content: Content, options?: Media) {
  const { html, plain } = await render(content, undefined, options);
  return { page: fillHtml(html, {}), plain: fill(plain, {}) };
}
/** What someone wrote in code has to give the same email. */
async function viaCode(content: Content, options?: Media) {
  const mjml = await toMjml(content, undefined, options);
  const code = Content.parse({ ...content, mjml });
  expect(await findMistake(code)).toBeUndefined();
  return (await show(code)).page;
}

const table: Block = {
  id: 't',
  type: 'table',
  headerRow: true,
  aligns: ['start', 'end'],
  rows: [
    [[text('Class')], [text('Price')]],
    [[text('Clay', { bold: true })], [text('€ 20')]],
    [[text('Glaze', { link: 'https://example.com' })], [firstName]],
    [[text('Kiln')], []],
  ],
};

test('a table has headers that a screen reader understands', async () => {
  const { page, plain } = await show(email(table));
  const [made] = sure(page.match(/<table[^>]*>\s*<thead>[^]*?<\/table>/));
  expect(made).not.toMatch(/^<table[^>]*role=/);
  expect(made.match(/<th scope="col"/g)).toHaveLength(2);
  expect(made).not.toContain('scope="row"');
  expect(made).toMatch(/<td style="[^"]*text-align:right[^"]*">€ 20<\/td>/);
  expect(made).toContain('<strong>Clay</strong>');
  expect(made).toMatch(/<a href="https:\/\/example.com"[^>]*>Glaze<\/a>/);
  expect(made).toContain('>friend</td>');
  expect(plain).toBe(
    'Class | Price\n--- | ---\nClay | € 20\nGlaze (https://example.com) | friend\nKiln |',
  );
});

test('a table can have a header column, stripes and a caption', async () => {
  const { headerRow, ...rest } = table as Extract<Block, { type: 'table' }>;
  const caption = [text('Prices for '), firstName] as never;
  const all = await show(email({ ...rest, headerRow, headerColumn: true, striped: true, caption }));
  expect(all.page.match(/<th scope="row"/g)).toHaveLength(3);
  expect(all.page.match(/<th scope="col"/g)).toHaveLength(2);
  expect(all.page).toMatch(/<caption style="[^"]*">Prices for friend<\/caption>/);
  // Outlook on Windows would put the caption at the top of the email.
  expect(all.page).toMatch(
    /<!--\[if mso\]><tr><td colspan="2" [^>]*>Prices for friend<\/td><\/tr><!\[endif\]--><!--\[if !mso\]><!--><caption/,
  );
  // Only the second row under the header.
  expect(all.page.match(/bgcolor="#f2f2f2"/g)).toHaveLength(2);
  expect(all.plain).toMatch(/^Prices for friend\nClass/);
  const { page } = await show(email(rest));
  expect(page).not.toMatch(/<th|<thead|<caption|bgcolor/);
  // An empty corner is not a header.
  const corner = { ...table, headerColumn: true, rows: [[[], [text('Price')]]] } as Block;
  expect((await show(email(corner))).page).toMatch(/<thead><tr><td /);
});

test('a table in an email from right to left', async () => {
  const block = { ...table, rows: [[[text('مرحبا')], [text('ب')]]] } as Block;
  const { page } = await show({ ...email(block), subject: [] });
  expect(page).toMatch(/text-align:right[^"]*">مرحبا/);
  expect(page).toMatch(/text-align:left[^"]*">ب/);
});

test('a table of the wrong shape is refused', () => {
  const cell = [text('a')];
  const rows = (count: number, columns: number) =>
    Array.from({ length: count }, () => Array.from({ length: columns }, () => cell));
  const make = (more: object) => ({ id: 't', type: 'table', ...more });
  expect(accepts(make({ rows: rows(100, 10) }))).toBe(true);
  expect(accepts(make({ rows: rows(101, 1) }))).toBe(false);
  expect(accepts(make({ rows: rows(1, 11) }))).toBe(false);
  expect(accepts(make({ rows: [] }))).toBe(false);
  expect(accepts(make({ rows: [[]] }))).toBe(false);
  expect(accepts(make({ rows: [[cell], [cell, cell]] }))).toBe(false);
  expect(accepts(make({ rows: rows(1, 1), aligns: ['left'] }))).toBe(false);
});

test('preformatted text keeps its spaces and lines, and long lines can break', async () => {
  const content = email({
    id: 'p',
    type: 'preformatted',
    text: [text('\n  a   b\n\tc\n\n<d> '), firstName as never, text('  \n ')] as never,
  });
  const { page, plain } = await show(content);
  expect(page).toContain(
    '&#160; a&#160;&#160; b<br>&#160;&#160;&#160; c<br><br>&#60;d&#62; friend</div>',
  );
  expect(page).toMatch(/font-family:'Courier New'/);
  expect(plain).toBe('  a   b\n\tc\n\n<d> friend');
  expect(await viaCode(content)).toContain('&#160; a&#160;&#160; b<br>');
  // This takes no time, whatever is in it.
  const started = performance.now();
  await show(
    email({ id: 'p', type: 'preformatted', text: [text(`${' '.repeat(49_000)}a`)] as never }),
  );
  expect(performance.now() - started).toBeLessThan(3000);
});

test('details fold, and show everything where the tags are taken away', async () => {
  const block: Block = {
    id: 'd',
    type: 'details',
    summary: [text('Where <is> it?')] as never,
    lines: [{ text: [text('At the '), text('studio', { bold: true })] }, { text: [firstName] }],
  };
  const { page, plain } = await show(email(block));
  expect(page).toMatch(
    /<details><summary[^>]*><strong>Where &#60;is&#62; it\?<\/strong><\/summary>/,
  );
  expect(plain).toBe('Where <is> it?\n\nAt the studio\n\nfriend');
  expect((await show(email({ ...block, open: true }))).page).toContain('<details open="open">');
  // What Gmail and Outlook leave: the summary on a line of its own, and all of the text.
  expect(page.replace(/<\/?(details|summary)\b[^>]*>/g, '')).toMatch(
    /<strong>Where &#60;is&#62; it\?<\/strong><div[^>]*><p[^>]*>At the <strong>studio/,
  );
  expect(accepts({ ...block, summary: [text('a', { link: 'https://example.com' })] })).toBe(true);
  expect(accepts({ ...block, open: false })).toBe(false);
});

const social: Block = {
  id: 's',
  type: 'social',
  links: [
    { network: 'instagram', link: 'https://instagram.com/clay', name: 'Clay "on" Instagram' },
    { network: 'email', link: 'mailto:clay@example.com', name: 'Email' },
  ],
};

test('social icons come from this Vocator only', async () => {
  const publicUrl = 'https://vocator.example.com';
  const { page, plain } = await show(Content.parse({ ...email(social), utm: { source: 'news' } }), {
    ...{ publicUrl, pictures: new Map() },
  });
  expect([...page.matchAll(/<img[^>]*\ssrc="([^"]*)"/g)].map(([, src]) => src)).toEqual([
    `${publicUrl}/media/icons/instagram-1f1f1f.png`,
    `${publicUrl}/media/icons/email-1f1f1f.png`,
  ]);
  expect(page).not.toContain('mailjet');
  expect(page).toContain('alt="Clay &#34;on&#34; Instagram"');
  expect(page).toContain('href="https://instagram.com/clay?utm_source=news"');
  expect(page).not.toMatch(/>\s*Email\s*</);
  expect(plain).toBe(
    'Clay "on" Instagram: https://instagram.com/clay?utm_source=news\nEmail: mailto:clay@example.com',
  );
  const named = await show(email({ ...social, named: true, size: 48 } as Block), {
    publicUrl,
    pictures: new Map(),
  });
  expect(named.page).toMatch(/>\s*Email\s*</);
  expect(named.page).toContain('width="48"');
  expect(await viaCode(email(social), { publicUrl, pictures: new Map() })).toContain(
    `src="${publicUrl}/media/icons/email-1f1f1f.png"`,
  );
});

test.each([undefined, true])('a social icon can go without a name: %j', async (named) => {
  const links = [{ network: 'x', link: 'https://x.com/clay', name: '' }];
  const content = email({ ...social, links, named } as Block);
  const { page, plain } = await show(content);
  expect(findProblems(content)).toEqual([]);
  expect(page).toMatch(/<img[^>]*\salt=""/);
  expect(plain).toBe('https://x.com/clay');
});

test('social icons follow the theme', async () => {
  const theme = {
    ...ownLook,
    colors: ownLook.colors.map((colour) =>
      colour.key === 'main' ? { ...colour, value: '#ffcc00' } : colour,
    ),
  };
  const { html } = await render(email(social), theme);
  expect(fillHtml(html, {})).toContain('/media/icons/email-ffcc00.png');
});

test('icons and stripes are clear on every colour', () => {
  for (let step = 0; step < 4096; step++) {
    const colour = `#${[...step.toString(16).padStart(3, '0')].map((one) => one + one).join('')}`;
    expect(contrast(iconColour(colour), colour)).toBeGreaterThanOrEqual(3);
  }
  expect(mix('#ffffff', '#000000', 0.5)).toBe('#808080');
});

test('other networks and sizes are refused', () => {
  const link = { link: '', name: '' };
  expect(accepts({ ...social, links: [{ network: 'myspace', ...link }] })).toBe(false);
  expect(accepts({ ...social, size: 23 })).toBe(false);
  expect(accepts({ ...social, gap: 41 })).toBe(false);
  expect(accepts({ ...social, links: Array(31).fill({ network: 'x', ...link }) })).toBe(false);
});

test('each block says what is missing', () => {
  const problems = (block: object) =>
    findProblems(email({ id: 'a', ...block } as Block)).map(
      ({ at, problem }) => `${at} ${problem}`,
    );
  expect(problems({ type: 'table', rows: [[[], []]] })).toEqual(['a empty']);
  expect(problems({ type: 'table', rows: [[[text('b', { link: 'x' })]]] })).toEqual(['a link']);
  expect(problems({ type: 'preformatted', text: [text(' \n')] })).toEqual(['a empty']);
  const lines = [{ text: [text('b')] }];
  expect(problems({ type: 'details', summary: [], lines })).toEqual(['a summary']);
  expect(problems({ type: 'details', summary: [], lines: [] })).toEqual(['a empty']);
  expect(problems({ type: 'details', summary: [text('b')], lines })).toEqual([]);
  expect(problems({ type: 'social', links: [] })).toEqual(['a network']);
  expect(problems({ type: 'social', links: [{ network: 'x', link: 'x.com', name: ' ' }] })).toEqual(
    ['a-link link'],
  );
});

test('nothing that someone writes becomes a tag', async () => {
  const bad = '"><script>alert(1)</script>{{contact:first_name}}';
  const { page } = await show(
    email(
      { id: 'a', type: 'table', rows: [[[text(bad)]]], caption: [text(bad)] as never },
      { id: 'b', type: 'preformatted', text: [text(bad)] as never },
      { id: 'c', type: 'details', summary: [text(bad)] as never, lines: [{ text: [text(bad)] }] },
      { id: 'd', type: 'social', named: true, links: [{ network: 'x', link: bad, name: bad }] },
    ),
  );
  expect(page).not.toMatch(/<script/);
  expect(page.replace(/"[^"]*"/g, '')).not.toMatch(/alert\(1\)[^<]*>\s*$/);
});

test('the blocks work in a column, and with CSS', async () => {
  const blocks = [table, social, { ...table, id: 'u', style: { css: '& th { color: #ff0000 }' } }];
  const { page } = await show(
    email({
      id: 'r',
      type: 'columns',
      columns: [
        { width: 1, blocks },
        { width: 1, blocks: [] },
      ],
    } as Block),
  );
  expect(page.match(/<thead>/g)).toHaveLength(2);
  expect(page).toMatch(/<th [^>]*color:\s*#ff0000/);
});

test('links in these blocks have their own place, the same in the HTML and the plain text', async () => {
  const link = 'https://example.com/a';
  const { html, plain } = await render(
    email(
      { id: 'a', type: 'table', rows: [[[text('One', { link })], [text('Two', { link })]]] },
      {
        ...{ id: 'b', type: 'details', summary: [text('More')] as never },
        lines: [{ text: [text('Three', { link: 'https://example.com/b' })] }],
      },
      social,
    ),
  );
  const linksIn = (pieces: Pieces) =>
    pieces.flatMap((piece) =>
      typeof piece === 'object' && 'address' in piece ? [[piece.number, ...piece.address]] : [],
    );
  expect(linksIn(html)).toEqual([
    [1, link],
    [2, link],
    [3, 'https://example.com/b'],
    [4, 'https://instagram.com/clay'],
  ]);
  expect(linksIn(plain)).toEqual(linksIn(html));
});
