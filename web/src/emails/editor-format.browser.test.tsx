import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider, Page } from '@vocator/ui-kit';

import { textOf, type Block, type Content, type Leaf } from '../../../server/src/email-content.ts';
import '../style.css';
import { sure } from '../sure.ts';
import { inOrder } from './blocks.ts';
import { Editor } from './editor.tsx';

const user = { may: () => true } as unknown as CurrentUser;
let blocks: Block[] = [];
let stop = () => {};

function Screen() {
  const [content, setContent] = useState({
    format: 3,
    subject: [],
    preview: [],
    blocks,
  } as Content);
  blocks = content.blocks;
  return (
    <Page compact title="An email">
      <Editor
        content={content}
        onChange={(change) => setContent((content) => ({ ...content, ...change }))}
        problems={[]}
        say={() => ''}
      />
    </Page>
  );
}

const line = (text: string) => ({ text: text ? [{ type: 'text' as const, text }] : [] });
const heading = (id: string, text: string): Leaf => ({ id, type: 'heading', ...line(text) });
const text = (id: string, ...lines: string[]): Leaf => ({
  id,
  type: 'text',
  lines: lines.map(line),
});

async function open(...start: Block[]) {
  blocks = start;
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <MemoryRouter>
        <UserContext value={user}>
          <Screen />
        </UserContext>
      </MemoryRouter>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
  };
  const count = inOrder(start).length;
  await vi.waitFor(() => expect(document.querySelectorAll('[data-block]')).toHaveLength(count));
}

beforeEach(async () => {
  await page.viewport(1280, 720);
  vi.spyOn(window, 'fetch').mockImplementation(async (path) =>
    Response.json(String(path).endsWith('/pages') ? { pages: [], publicUrl: '' } : []),
  );
});
afterEach(() => {
  stop();
  vi.restoreAllMocks();
});
/** The block with the focus, with `text` when someone is typing in it. */
const where = () => {
  const { activeElement: at } = document;
  const id = at?.closest<HTMLElement>('[data-block]')?.dataset.block;
  return (
    id &&
    (sure(at).matches('.tiptap') ? `${id} text` : sure(at).matches('[data-block]') ? id : `${id} …`)
  );
};
const go = (id: string) =>
  sure(document.querySelector<HTMLElement>(`[data-block="${id}"]`)).focus();
const press = (keys: string) => userEvent.keyboard(keys);

const parts = () => blocks.flatMap((block) => textOf(block as Leaf));
const mod = /Mac/.test(navigator.userAgent) ? 'Meta' : 'Control';
const findButton = (name: string) =>
  document.querySelector<HTMLElement>(`[data-block="a"] [role=toolbar] [aria-label="${name}"]`);
const button = (name: string) => sure(findButton(name));
const drawn = (selector: string) =>
  document.querySelector<HTMLElement>(`[data-block="a"] .tiptap ${selector}`);
const word = '{Shift>}{ArrowLeft}{ArrowLeft}{ArrowLeft}{/Shift}';

test('the keys and the buttons put a line under and through words', async () => {
  await open(text('a', 'One two'));
  go('a');
  await press(`{Enter}${word}{${mod}>}u{/${mod}}`);
  const one = { type: 'text', text: 'One ' };
  await vi.waitFor(() => expect(parts()).toEqual([one, { ...one, text: 'two', underline: true }]));
  expect(button('Underline').ariaPressed).toBe('true');
  await press(`{${mod}>}{Shift>}s{/Shift}{/${mod}}`);
  await vi.waitFor(() => expect(parts()[1]).toMatchObject({ underline: true, strike: true }));
  await userEvent.click(button('Underline'));
  await userEvent.click(button('Strikethrough'));
  await vi.waitFor(() => expect(parts()).toEqual([{ ...one, text: 'One two' }]));
});

test('words get a color of the theme, or their own, and lose it again', async () => {
  await open(text('a', 'One two'));
  go('a');
  await press(`{Enter}${word}`);
  await userEvent.click(button('Text color'));
  const panel = page.getByRole('dialog', { name: 'Text color' });
  const choice = sure(
    document.querySelector<HTMLInputElement>('[role=dialog]:popover-open [type=radio]'),
  );
  await userEvent.click(sure(choice.closest('label')));
  await vi.waitFor(() =>
    expect(parts()[1]).toMatchObject({ text: 'two', color: expect.any(String) }),
  );
  const { color } = parts()[1] as { color: string };
  expect(color).not.toMatch(/^#/);
  // It is drawn in the color that the theme gives to that name.
  const canvas = sure(document.querySelector('[data-canvas]'));
  const value = getComputedStyle(canvas).getPropertyValue(`--v-color-${color}`);
  const same = document.body.appendChild(document.createElement('i'));
  same.style.color = value;
  expect(getComputedStyle(sure(drawn('[data-color]'))).color).toBe(getComputedStyle(same).color);
  same.remove();

  await userEvent.fill(panel.getByRole('textbox', { name: 'Hex code' }), '#fefefe');
  await vi.waitFor(() => expect(parts()[1]).toMatchObject({ text: 'two', color: '#fefefe' }));
  await expect.element(panel.getByText(/hard to read/i)).toBeVisible();
  await press('{Escape}');
  await vi.waitFor(() => expect(where()).toBe('a text'));

  await userEvent.click(button('Text color'));
  await userEvent.click(panel.getByRole('button', { name: 'Remove color' }));
  await vi.waitFor(() => expect(parts()).toEqual([{ type: 'text', text: 'One two' }]));
});

test('what someone types after choosing a color has it', async () => {
  await open(text('a', 'One'));
  go('a');
  await press('{Enter}');
  await userEvent.click(button('Text color'));
  await userEvent.fill(page.getByRole('textbox', { name: 'Hex code' }), '#8e1b4f');
  await press('{Escape}');
  await vi.waitFor(() => expect(where()).toBe('a text'));
  await press('two');
  await vi.waitFor(() => expect(parts()[1]).toMatchObject({ text: 'two', color: '#8e1b4f' }));
});

test('Cmd+K or Ctrl+K adds a link and changes it', async () => {
  await open(text('a', 'One two'));
  go('a');
  const key = `{${mod}>}k{/${mod}}`;
  await press(`{Enter}${word}${key}`);
  await vi.waitFor(() =>
    expect(sure(document.activeElement).closest('[role=dialog]')).toBeTruthy(),
  );
  expect(sure(document.activeElement).matches('[contenteditable]')).toBe(true);
  await press('example.com{Enter}');
  await vi.waitFor(() =>
    expect(parts()[1]).toEqual({ type: 'text', text: 'two', link: 'https://example.com' }),
  );
  await vi.waitFor(() => expect(where()).toBe('a text'));
  await press(key);
  await vi.waitFor(() =>
    expect(sure(getSelection()).toString().trim()).toBe('https://example.com'),
  );
  await press('{Escape}');
  expect(where()).toBe('a text');
});

test('a heading keeps no formatting of its own', async () => {
  await open(heading('a', 'One'));
  go('a');
  await press(`{Enter}{${mod}>}a{/${mod}}{${mod}>}u{/${mod}}!`);
  await vi.waitFor(() => expect(parts()).toEqual([{ type: 'text', text: '!' }]));
  expect(findButton('Text color')).toBeNull();
});
