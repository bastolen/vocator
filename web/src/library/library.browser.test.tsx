import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider, Toasts } from '@vocator/ui-kit';

import type { MediaUses } from '../../../server/src/media-uses.ts';
import type { LibraryFile } from '../pictures/use-upload.ts';
import '../style.css';
import { LibraryPage } from './library-page.tsx';

const dot = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const clay: LibraryFile = {
  ...{ id: 'clay', name: 'Clay', alt: 'A bowl', type: 'png', width: 60, height: 40, size: 2048 },
  ...{ createdAt: '2026-12-30T10:00:00.000Z', path: dot, hidden: false },
};
const prices: LibraryFile = {
  ...{ ...clay, id: 'prices', name: 'Prices', alt: '', type: 'pdf', width: null, height: null },
  ...{ path: '/media/0199f1d8-41c7-4b90-8f2e-6a5d4c3b2e19.pdf', hidden: true },
};
const none: MediaUses = {
  ...{ emails: [], drafts: [], templates: [], patterns: [], forms: [], pages: [] },
  ...{ campaigns: [], hidden: 0 },
};
const used: MediaUses = {
  ...none,
  emails: [{ id: 'news', name: 'News', live: true, sent: 3 }],
  pages: [{ id: 'open', name: 'Open day', published: true }],
  hidden: 1,
};

let files: LibraryFile[];
let uses: MediaUses;
let calls: [string, unknown][];
let asked: string[];
let stop = () => {};
afterEach(() => stop());

async function open({ start = '/library', may = [] as string[], width = 1200 } = {}) {
  await page.viewport(width, 800);
  calls = [];
  asked = [];
  vi.spyOn(window, 'fetch').mockImplementation(async (url, options) => {
    const { pathname, search, searchParams } = new URL(String(url), location.href);
    const path = pathname.replace('/auth/api', '');
    if (options?.method && options.method !== 'GET') {
      calls.push([`${options.method} ${path}`, options.body && JSON.parse(String(options.body))]);
      files = options.method === 'DELETE' ? files.filter(({ id }) => !path.endsWith(id)) : files;
      return Response.json({});
    }
    asked.push(path + search);
    if (path.endsWith('/uses')) {
      return Response.json(uses);
    }
    if (path !== '/files') {
      const file = files.find(({ id }) => path === `/files/${id}`);
      return file ? Response.json(file) : Response.json({ code: 'no-picture' }, { status: 404 });
    }
    const kind = searchParams.get('kind');
    const found = files.filter(({ type }) => !kind || (type === 'pdf') === (kind === 'pdf'));
    return Response.json({
      ...{ files: found, total: found.length, publicUrl: 'https://mail.example.com' },
    });
  });
  const router = createMemoryRouter([{ path: '*', element: <LibraryPage /> }], {
    initialEntries: [start],
  });
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  const user = { may: (permission: string) => !may.length || may.includes(permission) };
  root.render(
    <LanguageProvider>
      <UserContext value={user as unknown as CurrentUser}>
        <RouterProvider router={router} />
        <Toasts />
      </UserContext>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
  return router;
}
const choose = async (name: string, item: string) => {
  await page.getByRole('button', { name: `More for ${name}` }).click();
  await page.getByRole('menuitem', { name: item }).click();
};

test('the list, with what is chosen in the address', async () => {
  files = [clay, prices];
  uses = none;
  const router = await open();
  await expect.element(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await expect.element(page.getByText('2 files', { exact: true })).toBeVisible();
  await expect.element(page.getByText('A bowl')).toBeVisible();
  await expect.element(page.getByText('Hidden address')).toBeVisible();

  await page.getByRole('combobox', { name: 'Kind' }).click();
  await page.getByRole('option', { name: 'PDFs' }).click();
  await expect.poll(() => router.state.location.search).toBe('?kind=pdf');
  await expect.element(page.getByText('A bowl')).not.toBeInTheDocument();
  await page.getByRole('searchbox').fill('price');
  await expect.poll(() => asked.at(-1)).toContain('search=price');
  await expect.poll(() => router.state.location.hash).toBe('#search=price');
});

test('someone sees where a file is used before deleting it', async () => {
  files = [clay, prices];
  uses = used;
  await open();
  await choose('Clay', 'Delete');
  const dialog = page.getByRole('dialog');
  await expect.element(dialog.getByRole('link', { name: 'News' })).toBeVisible();
  await expect.element(dialog.getByText(/published, sent to 3 people/)).toBeVisible();
  await expect.element(dialog.getByText('And 1 more place that you may not see.')).toBeVisible();
  await expect.element(dialog.getByText(/These places then miss it/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Delete file' }).click();
  await expect.element(page.getByText('A bowl')).not.toBeInTheDocument();
  expect(calls).toEqual([['DELETE /files/clay', undefined]]);
});

test('hiding an address says first that it is no lock, and what the old one does', async () => {
  files = [clay, prices];
  uses = used;
  await open();
  await choose('Clay', 'Hide address');
  const dialog = page.getByRole('dialog');
  await expect.element(dialog.getByText(/This is not a lock/)).toBeVisible();
  await expect.element(dialog.getByText(/not in emails that people already got/)).toBeVisible();
  await expect.element(dialog.getByText(/3 emails with the old address/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Hide address' }).click();
  await expect
    .poll(() => calls)
    .toEqual([['PUT /files/clay/hidden', { hidden: true, note: 'New address of Clay' }]]);
});

test('a name is needed, and an alt text is not', async () => {
  files = [clay, prices];
  uses = none;
  await open();
  await choose('Clay', 'Edit');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Alt text (optional)' }).clear();
  await dialog.getByRole('textbox', { name: 'Name' }).clear();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect.element(dialog.getByText('Give the file a name.')).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Bowl');
  await userEvent.keyboard('{Enter}');
  await expect.poll(() => calls).toEqual([['PUT /files/clay', { name: 'Bowl', alt: '' }]]);
  // A PDF has no alt text.
  await choose('Prices', 'Edit');
  await expect.element(dialog.getByRole('textbox', { name: 'Name' })).toHaveValue('Prices');
  expect(dialog.getByRole('textbox').elements()).toHaveLength(1);
});

test('one file has an address of its own, also when it is gone', async () => {
  files = [clay, prices];
  uses = used;
  const router = await open({ start: '/library?file=prices' });
  const dialog = page.getByRole('dialog', { name: 'Prices' });
  await expect.element(dialog.getByRole('link', { name: 'Open day' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).last().click();
  await expect.poll(() => router.state.location.search).toBe('');
  stop();
  await open({ start: '/library?file=nothing' });
  await expect.element(page.getByRole('dialog', { name: 'This file is not here' })).toBeVisible();
});

test('without the permissions, someone can only look and copy', async () => {
  files = [clay];
  uses = none;
  await open({ may: ['forms.view'] });
  await page.getByRole('button', { name: 'More for Clay' }).click();
  await expect.element(page.getByRole('menuitem', { name: 'Copy address' })).toBeVisible();
  expect(page.getByRole('menuitem').elements()).toHaveLength(2);
  expect(page.getByRole('button', { name: 'Upload' }).query()).toBeNull();
});

test('an empty library, and a phone of 360 pixels', async () => {
  files = [];
  uses = none;
  await open();
  await expect.element(page.getByRole('heading', { name: 'No files yet' })).toBeVisible();
  await expect.element(page.getByRole('button', { name: 'Upload' })).toBeVisible();
  stop();
  files = [clay, prices];
  await open({ width: 360 });
  await expect.element(page.getByText('A bowl')).toBeVisible();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  const button = page.getByRole('button', { name: 'Upload' }).element().getBoundingClientRect();
  const title = page.getByRole('heading', { name: 'Library' }).element().getBoundingClientRect();
  expect(button.top).toBeLessThan(title.bottom);
});
