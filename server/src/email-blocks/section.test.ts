import { expect, test } from 'vitest';

import { Content, findProblems, leavesOf, stylesOf, type Block } from '../email-content.ts';
import { fill, fillHtml, findMistake, render, toMjml } from '../email-render.ts';
import { ownLook, type EmailStyle } from '../email-style.ts';
import { sure } from '../sure.ts';

const text = (id: string, words: string): Block => ({
  ...{ id, type: 'text' },
  lines: [{ text: [{ type: 'text', text: words }] }],
});
const row = (id: string, ...blocks: Block[]) => ({
  ...{ id, type: 'columns' },
  columns: blocks.map((block) => ({ width: 1, blocks: [block] })),
});
const group = (id: string, blocks: object[], style?: object) => ({
  ...{ id, type: 'section', blocks },
  ...(style && { style }),
});
const email = (blocks: object[], style?: EmailStyle) =>
  Content.parse({
    ...{ format: 3, subject: [{ type: 'text', text: 'Hello' }], preview: [] },
    ...{ blocks, style },
  });
const page = async (content: Content) => fillHtml((await render(content)).html, {});
const box = { top: 10, end: 20, bottom: 30, start: 40 };
const style = {
  ...{ background: '#eeeeee', color: '#aa0000', borderRadius: 8, padding: box },
  border: { width: 2, style: 'solid', color: 'line' },
};
const full = [
  text('a', 'Before'),
  group('g', [text('b', 'Inside'), row('r', text('c', 'Left'), text('d', 'Right'))], style),
  text('e', 'After'),
];

test('a group holds blocks and columns, but no group', () => {
  const accepts = (block: object) =>
    Content.safeParse({ format: 3, subject: [], preview: [], blocks: [block] }).success;
  expect(accepts(group('g', []))).toBe(true);
  expect(accepts(sure(full[1]))).toBe(true);
  expect(accepts(group('g', [group('h', [])]))).toBe(false);
  expect(accepts(row('r', group('g', []) as never, text('a', 'x')))).toBe(false);
  expect(accepts({ id: 'g', type: 'section' })).toBe(false);
  const lines = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ id: `l${index}`, type: 'line' }));
  expect(accepts(group('g', lines(500)))).toBe(true);
  expect(accepts(group('g', lines(501)))).toBe(false);
  expect(accepts(group('g', [], { background: 'red;' }))).toBe(false);
});

test('everything in a group counts', () => {
  const { blocks } = email(full);
  expect(leavesOf(blocks).map(({ id }) => id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  expect(stylesOf(blocks)).toContainEqual(style);
  expect(findProblems(email(full))).toEqual([]);
  expect(findProblems(email([group('g', [])]))).toEqual([{ at: 'g', problem: 'empty' }]);
  const unfinished = [text('a', ''), row('r', text('b', 'x'), text('c', ' '))];
  expect(findProblems(email([group('g', unfinished)]))).toEqual([
    { at: 'a', problem: 'empty' },
    { at: 'c', problem: 'empty' },
  ]);
});

test('a group is one box, also in the box around everything', async () => {
  for (const around of [undefined, { padding: box, borderRadius: 4 }]) {
    const html = await page(email(full, around));
    expect(html.match(/border:2px solid #d9d9d9/g)).toHaveLength(1);
    expect(html).toMatch(/border-radius:8px;[^"]*padding:10px 20px 30px 40px/);
    // For Outlook on Windows too.
    expect(html).toContain('bgcolor="#eeeeee"');
    expect(html).toContain('mj-column-per-50');
    for (const [words, color] of [
      ['Before', '#1f1f1f'],
      ['Inside', '#aa0000'],
      ['Right', '#aa0000'],
      ['After', '#1f1f1f'],
    ]) {
      expect(html).toMatch(new RegExp(`color:${color};"\\s*><p [^>]*>${words}</p>`));
    }
    // Every table that opens also closes, also those that only Outlook sees.
    const count = (tag: string) => sure(html.match(new RegExp(`<${tag}\\b`, 'g'))).length;
    for (const tag of ['table', 'tr', 'td', 'div']) {
      expect(count(tag), tag).toBe(count(`/${tag}`));
    }
  }
  expect(fill((await render(email(full))).plain, {})).toBe(
    'Before\n\nInside\n\nLeft\n\nRight\n\nAfter',
  );
});

test('two groups after each other stay two, and an empty one is left out', async () => {
  const border = { border: { width: 3, style: 'solid', color: '#123456' } };
  const two = await page(
    email([group('g', [text('a', 'x')], border), group('h', [text('b', 'y')], border)]),
  );
  expect(two.match(/border:3px/g)).toHaveLength(2);
  const empty = await page(email([group('g', [], border), text('a', 'x')]));
  expect(empty).not.toContain('border:3px');
});

test('a group reads from right to left', async () => {
  const html = await page({ ...email([group('g', [text('a', 'مرحبا')], style)]), subject: [] });
  expect(html).toMatch(/direction:rtl;[^"]*padding:10px 40px 30px 20px/);
});

test('a group goes on as MJML with the same result', async () => {
  const content = email(full);
  const code = { ...content, mjml: await toMjml(content) };
  expect(await findMistake(code)).toBeUndefined();
  const letters = (html: string) =>
    html.replace(/&#(\d+);|\s+/g, (_, n) => (n ? String.fromCharCode(n) : ''));
  expect(letters(await page(code))).toBe(letters(await page(content)));
});

test('CSS of a theme and of the group gets to the box', async () => {
  const theme = { ...ownLook, css: '.soft { background: #fafafa; padding: 7px }' };
  const own = { classes: ['soft'], css: '& { border: 5px solid #654321 }' };
  const { html } = await render(email([group('g', [text('a', 'x')], own)]), theme);
  const made = fillHtml(html, {});
  expect(made.match(/padding: 7px/g)).toHaveLength(1);
  expect(made.match(/border: 5px solid #654321/g)).toHaveLength(1);
  expect(made).toContain('background: #fafafa');
});

test('links and quotes in a group count along with the others', async () => {
  const link = (id: string, type: string, address: string, more = {}) => ({
    ...{ id, type, ...more },
    lines: [{ text: [{ type: 'text', text: id, link: address }] }],
  });
  const go = (id: string, link: string) => ({
    ...{ id, type: 'button', link },
    text: [{ type: 'text', text: id }],
  });
  const same = 'https://example.com/same';
  const { html, plain } = await render(
    email([
      link('a', 'text', same),
      group('g', [
        link('b', 'quote', 'https://example.com/b', { by: 'Noor' }),
        row('r', go('c', same) as never, link('d', 'quote', same, { look: 'pull' }) as never),
        go('e', 'https://example.com/e'),
      ]),
      link('f', 'text', same),
    ]),
  );
  const linksOf = (pieces: typeof html) =>
    pieces.flatMap((piece) =>
      typeof piece === 'object' && 'number' in piece ? [[piece.number, ...piece.address]] : [],
    );
  const expected = [same, 'https://example.com/b', same, same, 'https://example.com/e', same];
  expect(linksOf(html)).toEqual(expected.map((address, index) => [index + 1, address]));
  expect(linksOf(plain)).toEqual(linksOf(html));
  expect(fill(plain, {})).toContain('Noor');
});
