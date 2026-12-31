import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider, Page, Toasts } from '@vocator/ui-kit';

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
        onChange={(change) => {
          setContent((content) => ({ ...content, ...change }));
          // A draft also hears it when the editor goes away.
          if (change.blocks) {
            blocks = change.blocks;
          }
        }}
        problems={[]}
        say={() => ''}
      />
      <Toasts />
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
  // News of the test before this one stays until someone closes it.
  await vi.waitFor(() => {
    const news = sure(document.querySelector('[aria-label=Notifications]'));
    for (const button of news.querySelectorAll('button')) {
      button.click();
    }
    expect(news.children).toHaveLength(0);
  });
  const count = inOrder(start).length;
  await vi.waitFor(() => expect(document.querySelectorAll('[data-block]')).toHaveLength(count));
}

/** Stands in for the server: every upload waits until the test answers it. */
class FakeRequest {
  static sent: FakeRequest[] = [];

  static answer(status: number, response: object) {
    const request = sure(FakeRequest.sent.shift());
    Object.assign(request, { status, response });
    request.onload();
  }

  status = 0;

  response: unknown;

  file?: File;

  aborted = false;

  upload = { onprogress: (_: { loaded: number; total: number }) => {} };

  onload = () => {};

  open() {}

  setRequestHeader() {}

  abort() {
    this.aborted = true;
  }

  send(file: File) {
    this.file = file;
    FakeRequest.sent.push(this);
  }
}

beforeEach(async () => {
  await page.viewport(1280, 720);
  FakeRequest.sent = [];
  vi.stubGlobal('XMLHttpRequest', FakeRequest);
  vi.spyOn(window, 'fetch').mockImplementation(async (path) =>
    Response.json(String(path).endsWith('/pages') ? { pages: [], publicUrl: '' } : []),
  );
});
afterEach(() => {
  stop();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const tell = () =>
  blocks.map((block) => {
    const words = textOf(block as Leaf).map((part) =>
      part.type === 'text' ? part.text : part.field,
    );
    return `${block.type}(${words.join('|')})`;
  });
const go = (id: string) =>
  sure(document.querySelector<HTMLElement>(`[data-block="${id}"]`)).focus();
const press = (keys: string) => userEvent.keyboard(keys);

const png = (name = 'cup.png') => new File(['x'], name, { type: 'image/png' });
const carry = (files: File[], words?: string) => {
  const data = new DataTransfer();
  for (const file of files) {
    data.items.add(file);
  }
  if (words) {
    data.setData('text/plain', words);
  }
  return data;
};
function paste(files: File[], words?: string) {
  const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
  // Firefox makes an event without what is in it.
  Object.defineProperty(event, 'clipboardData', { value: carry(files, words) });
  sure(document.activeElement).dispatchEvent(event);
}
const box = (id: string) =>
  sure(document.querySelector(`[data-block="${id}"]`)).getBoundingClientRect();
function drag(type: string, files: File[], x: number, y: number) {
  const event = new DragEvent(type, {
    ...{ dataTransfer: carry(files), clientX: x, clientY: y, bubbles: true, cancelable: true },
  });
  sure(document.elementFromPoint(x, y)).dispatchEvent(event);
  return event;
}
const types = () => blocks.map(({ type }) => type);
const pictures = () => blocks.flatMap((block) => (block.type === 'image' ? [block.picture] : []));
const saved = (id: string) => ({ id, name: `${id}.png`, alt: '', width: 1, height: 1, path: '/x' });
const one = '00000000-0000-4000-8000-000000000001';
const two = '00000000-0000-4000-8000-000000000002';
const undo = '{Control>}z{/Control}';

test('a pasted picture gets a block after the text, and one Undo takes it away', async () => {
  await open(text('a', 'One'), text('b', 'Two'));
  go('a');
  await press('{Enter}');
  paste([png()]);
  await vi.waitFor(() => expect(types()).toEqual(['text', 'image', 'text']));
  await vi.waitFor(() => expect(document.querySelector('[role=progressbar]')).toBeTruthy());
  sure(FakeRequest.sent[0]).upload.onprogress({ loaded: 1, total: 2 });
  await vi.waitFor(() =>
    expect(sure(document.querySelector('[role=progressbar]')).ariaValueNow).toBe('50'),
  );
  FakeRequest.answer(201, saved(one));
  await vi.waitFor(() => expect(pictures()).toEqual([one]));
  expect(blocks[1]).not.toHaveProperty('alt', '');
  await vi.waitFor(() => expect(document.querySelector('[role=progressbar]')).toBeNull());
  await press(undo);
  await vi.waitFor(() => expect(types()).toEqual(['text', 'text']));
  await press('{Control>}y{/Control}');
  await vi.waitFor(() => expect(pictures()).toEqual([one]));
});

test('in an empty paragraph, a picture comes in its place', async () => {
  await open(text('a', 'One', '', 'Two'));
  go('a');
  await press('{Enter}{ArrowUp}');
  paste([png()], 'cup.png');
  await vi.waitFor(() => expect(tell()).toEqual(['text(One)', 'image()', 'text(Two)']));
});

test('copied text with a picture of itself stays text', async () => {
  await open(text('a', 'One'));
  go('a');
  await press('{Enter}');
  paste([png()], ' and more');
  await vi.waitFor(() => expect(tell()).toEqual(['text(One and more)']));
  expect(FakeRequest.sent).toEqual([]);
});

test('several dropped files land in order where the line is, and upload one by one', async () => {
  await open(text('a', 'One'), text('b', 'Two'));
  const { left, width, top } = box('b');
  const at = [left + width / 2, top + 3] as const;
  expect(drag('dragover', [png()], ...at).defaultPrevented).toBe(true);
  await vi.waitFor(() => {
    const line = sure(document.querySelector('.fixed.inset-0 > span')).getBoundingClientRect();
    expect(Math.abs(line.top - top)).toBeLessThan(4);
  });
  drag('drop', [png('1.png'), png('2.png')], ...at);
  await vi.waitFor(() => expect(types()).toEqual(['text', 'image', 'image', 'text']));
  expect(document.querySelector('.fixed.inset-0 > span')).toBeNull();
  expect(FakeRequest.sent).toHaveLength(1);
  FakeRequest.answer(201, saved(one));
  await vi.waitFor(() => expect(FakeRequest.sent).toHaveLength(1));
  FakeRequest.answer(201, saved(two));
  await vi.waitFor(() => expect(pictures()).toEqual([one, two]));
  go('a');
  await press(undo);
  await vi.waitFor(() => expect(types()).toEqual(['text', 'text']));
});

test('a file on a block that waits for a picture goes in it', async () => {
  await open(text('a', 'One'), { id: 'b', type: 'image', align: 'center' });
  const { left, width, top, height } = box('b');
  drag('drop', [png()], left + width / 2, top + height / 2);
  await vi.waitFor(() => expect(FakeRequest.sent).toHaveLength(1));
  FakeRequest.answer(201, saved(one));
  await vi.waitFor(() => expect(pictures()).toEqual([one]));
  expect(blocks[1]).toMatchObject({ id: 'b', align: 'center' });
  await press(undo);
  await vi.waitFor(() => expect(pictures()).toEqual([undefined]));
});

test('it says which files do not fit, and adds the others', async () => {
  await open(text('a', 'One'));
  const large = png('large.png');
  Object.defineProperty(large, 'size', { value: 11 * 1024 * 1024 });
  const { left, top } = box('a');
  const at = [left + 200, top + 2] as const;
  // A browser gives the files of a drop in a new list, so this one keeps its size.
  const event = new DragEvent('drop', {
    ...{ clientX: at[0], clientY: at[1], bubbles: true, cancelable: true },
  });
  const files = [png(), large, new File(['x'], 'plan.pdf', { type: 'application/pdf' })];
  Object.defineProperty(event, 'dataTransfer', { value: { types: ['Files'], files } });
  sure(document.elementFromPoint(...at)).dispatchEvent(event);
  await expect.element(page.getByText('2 files are not added')).toBeVisible();
  const why = /large\.png.*larger than 10 MB.*plan\.pdf.*not a JPEG/;
  await expect.element(page.getByText(why)).toBeVisible();
  expect(types()).toEqual(['image', 'text']);
});

test('a picture that the server refuses leaves no block and no step', async () => {
  await open(text('a', 'One'));
  go('a');
  paste([png('broken.png')]);
  await vi.waitFor(() => expect(types()).toEqual(['text', 'image']));
  FakeRequest.answer(400, { code: 'broken-picture', message: '' });
  await vi.waitFor(() => expect(types()).toEqual(['text']));
  await expect.element(page.getByText(/broken\.png.* is not added/)).toBeVisible();
  await expect.element(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
});

test('a file next to the email does not open in the place of Vocator', async () => {
  await open(text('a', 'One'));
  expect(drag('dragover', [png()], 5, 5).defaultPrevented).toBe(true);
  expect(drag('drop', [png()], 5, 5).defaultPrevented).toBe(true);
  expect(types()).toEqual(['text']);
});

test('leaving the editor stops the upload', async () => {
  await open(text('a', 'One'));
  go('a');
  paste([png()]);
  await vi.waitFor(() => expect(FakeRequest.sent).toHaveLength(1));
  const [request] = FakeRequest.sent;
  stop();
  expect(sure(request).aborted).toBe(true);
  expect(types()).toEqual(['text']);
});

test('someone builds a cover with the keyboard, from only a title to more', async () => {
  const cover: Leaf = {
    ...{ id: 'k', type: 'cover', style: { background: '#112233' } },
    blocks: [{ ...heading('h', 'Only a title'), level: 1 } as Extract<Leaf, { type: 'heading' }>],
  };
  await open(cover, text('t', 'Below it'));
  const at = (id: string) => sure(document.querySelector<HTMLElement>(`[data-block="${id}"]`));
  const inside = () => (blocks[0] as Extract<Leaf, { type: 'cover' }>).blocks;
  // The words have the colour of the cover, and nothing of it is an empty field for something else.
  expect(getComputedStyle(sure(at('h').querySelector('.tiptap'))).color).toBe('rgb(255, 255, 255)');
  expect(at('k').querySelectorAll('.tiptap')).toHaveLength(1);

  at('k').focus();
  await userEvent.keyboard('{Enter}');
  expect(document.activeElement).toBe(at('h'));
  await userEvent.keyboard('{Enter}');
  await vi.waitFor(() => expect(document.activeElement).toBe(at('h').querySelector('.tiptap')));
  await userEvent.keyboard('{End}{Enter}A text');
  await vi.waitFor(() => expect(inside().map(({ type }) => type)).toEqual(['heading', 'text']));

  // The title can go, and the rest stays.
  await userEvent.keyboard('{Escape}');
  at('h').focus();
  await userEvent.keyboard('{Delete}');
  await vi.waitFor(() => expect(inside().map(({ type }) => type)).toEqual(['text']));
  at(sure(inside()[0]).id).focus();
  await userEvent.keyboard('{Delete}');
  // An empty cover has a button to add something, but not another cover.
  await vi.waitFor(() => expect(inside()).toEqual([]));
  const add = sure(at('k').querySelector<HTMLElement>('[data-row] button'));
  add.click();
  await vi.waitFor(() => expect(document.querySelector('[role=menu]:popover-open')).toBeTruthy());
  const names = [...document.querySelectorAll('[role=menu]:popover-open [role=menuitem]')].map(
    ({ textContent }) => textContent,
  );
  expect(names).toEqual(expect.arrayContaining(['Heading', 'Columns', 'Image']));
  for (const name of ['Cover', 'Group']) {
    expect(names).not.toContain(name);
  }
});

const altField = () => page.getByRole('textbox', { name: 'Alt text (optional)' });

test('an alt text can stay empty, also behind a link', async () => {
  const link = 'https://example.com';
  await open({ id: 'a', type: 'image', picture: one, link });
  go('a');
  await expect.element(altField()).toHaveValue('');
  expect(page.getByRole('switch', { name: 'Decorative' }).query()).toBeNull();
  await altField().fill('A cup');
  await vi.waitFor(() => expect(blocks[0]).toMatchObject({ alt: 'A cup' }));
  await altField().clear();
  await vi.waitFor(() => expect(blocks[0]).toMatchObject({ alt: '' }));
});

const listed = (id: string) => ({
  ...saved(id),
  size: 1,
  type: 'png',
  createdAt: '2026-01-01T00:00:00Z',
});

test('another thumbnail does not bring back the alt text that someone took out', async () => {
  vi.mocked(window.fetch).mockImplementation(async (path) =>
    Response.json(
      /\/files\/[\da-f-]+$/.test(String(path))
        ? saved(String(path).slice(-one.length))
        : String(path).endsWith('/pages')
          ? { pages: [], publicUrl: '' }
          : String(path).includes('/files')
            ? { files: [one, two].map(listed), total: 2, publicUrl: '' }
            : [],
    ),
  );
  await open({ id: 'v', type: 'video', picture: one, alt: 'Watch the video', link: '' });
  go('v');
  await altField().clear();
  await page.getByRole('button', { name: 'Replace' }).click();
  await page.getByText(`${two}.png`).click();
  await page.getByRole('button', { name: 'Use picture' }).click();
  await vi.waitFor(() => expect(blocks[0]).toMatchObject({ picture: two, alt: '' }));
});
