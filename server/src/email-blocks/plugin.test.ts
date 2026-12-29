// @ts-expect-error It has no types.
import { BodyComponent } from 'mjml-core';
import { expect, test, vi } from 'vitest';

import type { EmailBlock } from '@vocator/plugin-kit/server';

import { Content, findProblems, type Block, type PluginBlock } from '../email-content.ts';
import {
  fill,
  fillHtml,
  findMistake,
  findPluginProblems,
  render,
  toMjml,
} from '../email-render.ts';
import { createPluginBlocks } from '../plugin-blocks.ts';
import { sure } from '../sure.ts';
import type { Json } from '../testing-json.ts';

const plugins = createPluginBlocks();
const media = { publicUrl: 'https://vocator.test', pictures: new Map(), plugins };

/** Adds a block of a plugin, and gives an email with it. */
function made(block: Partial<EmailBlock<Json>>, more: Partial<PluginBlock> = {}): PluginBlock {
  const key = `b${crypto.randomUUID()}`;
  plugins.add('test', key, {
    settings: { parse: (value) => value },
    draw: () => ({ tagName: 'mj-text', content: 'x' }),
    plain: () => 'x',
    ...block,
  });
  return {
    ...{ id: key, type: 'plugin', plugin: 'test', block: key, name: 'Card', pluginName: 'Test' },
    settings: {},
    ...more,
  };
}
const email = (...blocks: Block[]) =>
  Content.parse({ format: 3, subject: [], preview: [], blocks }) as Content;
async function show(content: Content) {
  const { html, plain, leftOut } = await render(content, undefined, media);
  return { page: fillHtml(html, {}), plain: fill(plain, {}), leftOut };
}
const silent = () => vi.spyOn(console, 'error').mockImplementation(() => {});

test('a plugin draws its block, and Vocator adds what someone chose', async () => {
  const block = made(
    {
      draw: ({ text }, tools) => [
        { tagName: 'mj-text', content: `<b>${tools.text(text)}</b> ${tools.look.align}` },
        { tagName: 'mj-button', attributes: { href: 'https://a.test/?a=1&b="2"' }, content: 'Go' },
      ],
      plain: ({ text }, tools) => `${tools.text(text)} ${tools.link('https://a.test')}`,
    },
    {
      settings: { text: [{ type: 'field', field: 'contact:first_name', fallback: '<friend>' }] },
      align: 'center',
      style: {
        background: '#112233',
        color: '#445566',
        padding: { top: 7, end: 8, bottom: 9, start: 8 },
      },
    },
  );
  const { page, plain } = await show(email(block));
  expect(page).toContain('<b>&#60;friend&#62;</b> center');
  expect(page).toContain('#112233');
  expect(page).toContain('color:#445566');
  // The space above is for the first element, and the space below for the last.
  expect(page).toContain('padding:7px 8px 0');
  expect(page).toContain('padding:0px 8px 9px');
  expect(page).toContain('href="https://a.test/?a=1&#38;b=&#34;2&#34;"');
  expect(plain).toBe('<friend> https://a.test');
});

test('a plugin cannot forget to make a text or an address safe', async () => {
  const block = made({
    draw: (_, tools) => [
      {
        tagName: 'mj-text',
        attributes: { 'font-family': '"><script>alert(1)</script>' },
        content: `${tools.text('<img src=x>')} ${tools.link('javascript:alert(1)')}`,
      },
      { tagName: 'mj-button', attributes: { href: 'javascript:alert(1)' }, content: 'Go' },
    ],
  });
  const { page } = await show(email(block));
  expect(page).not.toContain('<script>alert');
  expect(page).toContain('&#60;img src=x&#62; undefined');
  expect(page).not.toContain('javascript:');
});

test('a plugin can bring an MJML component, also for code and in a column', async () => {
  class MjTestStars extends (BodyComponent as new () => { getAttribute(name: string): string }) {
    static componentName = 'mj-test-stars';

    static allowedAttributes = { count: 'integer', 'css-class': 'string' };

    render() {
      return `<tr><td class="stars">${'*'.repeat(Number(this.getAttribute('count')))}</td></tr>`;
    }
  }
  const block = made({
    components: [MjTestStars],
    draw: () => ({ tagName: 'mj-test-stars', attributes: { count: 3 } }),
  });
  const row: Block = {
    ...{ id: 'row', type: 'columns' },
    columns: [
      { width: 1, blocks: [block] },
      { width: 1, blocks: [] },
    ],
  };
  expect(await findPluginProblems(email(block), plugins)).toEqual([]);
  for (const content of [email(block), email(row)]) {
    expect((await show(content)).page).toContain('class="stars">***<');
    const code = { ...content, mjml: await toMjml(content, undefined, media) };
    expect(await findMistake(code, plugins)).toBeUndefined();
    expect((await show(code)).page).toContain('class="stars">***<');
  }
});

test.each([
  [
    'throws',
    {
      draw: () => {
        throw new Error('Oh no');
      },
    },
    'Oh no',
  ],
  [
    'does not know its settings',
    {
      settings: {
        parse: () => {
          throw new Error('Old');
        },
      },
    },
    'Old',
  ],
  ['makes something unknown', { draw: () => ({ tagName: 'mj-typo' }) }, 'mj-typo'],
  [
    'has no text version',
    {
      plain: () => {
        throw new Error('No text');
      },
    },
    'No text',
  ],
] as [string, Partial<EmailBlock<Json>>, string][])(
  'a plugin that %s only loses its own block',
  async (_name, broken, message) => {
    silent();
    const text: Block = {
      id: 't',
      type: 'text',
      lines: [{ text: [{ type: 'text', text: 'Hi' }] }],
    };
    const content = email(made(broken), text);
    const [id] = [sure(content.blocks[0]).id];
    expect(await findPluginProblems(content, plugins)).toEqual([
      { at: id, problem: 'broken', detail: expect.stringContaining(message) },
    ]);
    const { page, plain, leftOut } = await show(content);
    expect(page).toContain('Hi');
    expect(plain).toBe('Hi');
    expect(leftOut).toEqual([id]);
  },
);

test('without its plugin, a block stays and says which plugin is missing', async () => {
  const gone: Block = { ...made({}), plugin: 'gone', pluginName: 'Courses' };
  const content = email(gone);
  expect(content.blocks).toEqual([gone]);
  expect(findProblems({ ...content, subject: [{ type: 'text', text: 'Hi' }] })).toEqual([]);
  expect(await findPluginProblems(content, plugins)).toEqual([
    { at: gone.id, problem: 'plugin', detail: 'Courses' },
  ]);
  expect((await show(content)).leftOut).toEqual([gone.id]);
  // Code that someone wrote does not have these blocks.
  expect(await findPluginProblems({ ...content, mjml: '<mjml/>' }, plugins)).toEqual([]);
});

test('a plugin says what someone still has to do', async () => {
  const block = made({
    findProblems: () => [{ text: 'choose a course.', texts: { nl: 'kies een cursus.' } }],
  });
  expect(await findPluginProblems(email(block), plugins)).toEqual([
    {
      ...{ at: block.id, problem: 'own', detail: 'choose a course.' },
      details: { nl: 'kies een cursus.' },
    },
  ]);
  // It is in the preview while someone works on it.
  expect((await show(email(block))).leftOut).toEqual([]);
});

test('settings of a block are JSON, and not too long', () => {
  const check = (settings: object) =>
    Content.safeParse({
      ...{ format: 3, subject: [], preview: [] },
      blocks: [{ ...made({}), settings }],
    }).success;
  expect(check({ list: [1, null, { a: 'b' }] })).toBe(true);
  expect(check({ text: 'x'.repeat(50_001) })).toBe(false);
  expect(email({ ...made({}), settings: { text: 'a\0b' } }).blocks[0]).toMatchObject({
    settings: { text: 'ab' },
  });
});
