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

const tell = () =>
  blocks.map((block) => {
    const words = textOf(block as Leaf).map((part) =>
      part.type === 'text' ? part.text : part.field,
    );
    return `${block.type}(${words.join('|')})`;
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
const options = () => [...document.querySelectorAll('[role=option]')].map((one) => one.textContent);

test('Tab goes from block to block, and Enter and Escape go in and out', async () => {
  await open(heading('a', 'One'), text('b', 'Two'), { id: 'c', type: 'image' }, text('d', 'Three'));
  go('a');
  for (const next of ['b', 'c', 'd']) {
    await userEvent.tab();
    expect(where()).toBe(next);
  }
  await userEvent.tab();
  expect(where()).toBeUndefined();
  await userEvent.tab({ shift: true });
  expect(where()).toBe('d');

  go('b');
  await press('{Enter}');
  expect(where()).toBe('b text');
  await press('!');
  await vi.waitFor(() => expect(tell()[1]).toBe('text(Two!)'));
  await press('{Escape}');
  expect(where()).toBe('b');
  await press('{Enter}');
  await userEvent.tab();
  expect(where()).toBe('c');
});

test('Tab stops at every text of a block while someone is in it', async () => {
  const details: Block = { id: 'a', type: 'details', summary: [], lines: [line('Two')] };
  await open(details, text('b', 'Three'));
  go('a');
  await press('{Enter}');
  const first = document.activeElement;
  await userEvent.tab();
  expect(where()).toBe('a text');
  expect(document.activeElement).not.toBe(first);
  await userEvent.tab();
  expect(where()).toBe('b');
});

test('Alt+F10 goes to the toolbar, and Escape back to where someone was', async () => {
  await open(text('a', 'One'), text('b', 'Two'));
  for (const from of ['a', 'a text']) {
    go('a');
    if (from !== 'a') {
      await press('{Enter}');
    }
    await press('{Alt>}{F10}{/Alt}');
    expect(sure(document.activeElement).closest('[role=toolbar]')).toBeTruthy();
    await press('{Escape}');
    expect(where()).toBe(from);
  }
  await press('{Alt>}{F10}{/Alt}');
  await userEvent.tab();
  expect(where()).toBe('b');
});

test('a selected block says what the keys do', async () => {
  await open(text('a', 'One'), { id: 'b', type: 'line' });
  const hint = (id: string) =>
    sure(sure(document.querySelector(`[data-block="${id}"]`)).getAttribute('aria-describedby'))
      .split(' ')
      .map((id) => sure(document.getElementById(id)).textContent)
      .join(' ');
  expect(hint('a')).toBe('Press Enter to type. Press Alt+F10 for the toolbar.');
  expect(hint('b')).toBe('Press Alt+F10 for the toolbar.');
});

test('Enter in a heading goes on as a text', async () => {
  await open(heading('a', 'One two'));
  go('a');
  await press('{Enter}{ArrowLeft}{ArrowLeft}{ArrowLeft}{Enter}');
  await vi.waitFor(() => expect(tell()).toEqual(['heading(One )', 'text(two)']));
  await press('X');
  await vi.waitFor(() => expect(tell()).toEqual(['heading(One )', 'text(Xtwo)']));
  go('a');
  await press('{Enter}{Shift>}{Enter}{/Shift}more');
  await vi.waitFor(() => expect(tell()[0]).toBe('heading(One \nmore)'));
});

test('Backspace takes away an empty block, but never the last one', async () => {
  await open(text('a', 'One'), text('b', ''));
  go('b');
  await press('{Enter}{Backspace}');
  await vi.waitFor(() => expect(tell()).toEqual(['text(One)']));
  expect(where()).toBe('a text');
  await press('{Backspace}{Backspace}{Backspace}');
  await vi.waitFor(() => expect(tell()).toEqual(['text()']));
  await press('{Backspace}');
  expect(tell()).toEqual(['text()']);
  expect(where()).toBe('a text');
});

test('/ adds a block in the place of an empty paragraph', async () => {
  await open(text('a', 'One', '', 'Two'));
  go('a');
  await press('{Enter}{ArrowUp}/');
  await vi.waitFor(() => expect(options().length).toBeGreaterThan(10));
  await press('quo');
  await vi.waitFor(() => expect(options()).toEqual(['Quote', 'Pull quote']));
  await press('{Enter}');
  await vi.waitFor(() => expect(tell()).toEqual(['text(One)', 'quote()', 'text(Two)']));
  await press('Three');
  await vi.waitFor(() => expect(tell()[1]).toBe('quote(Three)'));
});

test('Escape closes the list of / and keeps what someone typed', async () => {
  await open(text('a', ''));
  go('a');
  await press('{Enter}/te');
  await vi.waitFor(() => expect(options()[0]).toBe('Text'));
  await press('{Escape}');
  await vi.waitFor(() => expect(options()).toEqual([]));
  await press('x');
  await vi.waitFor(() => expect(tell()).toEqual(['text(/tex)']));
  expect(options()).toEqual([]);
  expect(where()).toBe('a text');
});

test('in a column, / only has what fits there', async () => {
  const columns: Block = {
    ...{ id: 'a', type: 'columns' },
    columns: [
      { width: 1, blocks: [{ id: 'b', type: 'text', lines: [line('')] }] },
      { width: 1, blocks: [] },
    ],
  };
  await open(columns);
  go('b');
  await press('{Enter}/');
  await vi.waitFor(() => expect(options()).toContain('Image'));
  expect(options()).not.toContain('Columns');
  expect(options()).not.toContain('Group');
});

test('the keys for the search go there, and Escape goes back', async () => {
  await open(text('a', 'One'));
  go('a');
  await press('{Control>}/{/Control}');
  expect(sure(document.activeElement).matches('[data-search]')).toBe(true);
  await press('{Escape}');
  expect(where()).toBe('a');
});

test('a word or a line back also takes away an empty block, once for every press', async () => {
  for (const key of ['Alt', 'Meta', 'Control', 'Shift']) {
    await open(text('a', 'One'), text('b', ''));
    go('b');
    await press(`{Enter}{${key}>}{Backspace}{/${key}}`);
    await vi.waitFor(() => expect(tell(), key).toEqual(['text(One)']));
    expect(where(), key).toBe('a text');
    stop();
  }
  await open(text('a', 'One'), text('b', ''));
  go('b');
  await press('{Enter}');
  const held = { key: 'Backspace', altKey: true, repeat: true, bubbles: true, cancelable: true };
  sure(document.activeElement).dispatchEvent(new KeyboardEvent('keydown', held));
  await new Promise((done) => setTimeout(done, 50));
  expect(tell()).toEqual(['text(One)', 'text()']);
});

test('Delete takes away an empty block, and goes on in the text after it', async () => {
  for (const keys of ['{Delete}', '{Alt>}{Delete}{/Alt}', '{Control>}{Delete}{/Control}']) {
    await open(text('a', 'One'), text('b', ''), text('c', 'Two'));
    go('b');
    await press(`{Enter}${keys}`);
    await vi.waitFor(() => expect(tell(), keys).toEqual(['text(One)', 'text(Two)']));
    await press('X');
    await vi.waitFor(() => expect(tell(), keys).toEqual(['text(One)', 'text(XTwo)']));
    stop();
  }
});

test('every kind of text goes away when it is empty, a list first becomes a text', async () => {
  const empties: Block[] = [
    heading('b', ''),
    { id: 'b', type: 'quote', lines: [line('')] },
    { id: 'b', type: 'button', text: [], link: '' },
    { id: 'b', type: 'preformatted', text: [] },
    { id: 'b', type: 'list', items: [line('')] },
  ];
  for (const empty of empties) {
    for (const key of ['Backspace', 'Delete']) {
      await open(text('a', 'One'), empty);
      go('b');
      await press(`{Enter}{Alt>}{${key}}{/Alt}`);
      if (empty.type === 'list') {
        await vi.waitFor(() => expect(tell(), key).toEqual(['text(One)', 'text()']));
        await press(`{Alt>}{${key}}{/Alt}`);
      }
      await vi.waitFor(() => expect(tell(), `${empty.type} ${key}`).toEqual(['text(One)']));
      stop();
    }
  }
});

test('Backspace with another key also deletes a selected block', async () => {
  await open(text('a', 'One'), text('b', 'Two'));
  go('b');
  await press('{Alt>}{Backspace}{/Alt}');
  await vi.waitFor(() => expect(tell()).toEqual(['text(One)']));
});
