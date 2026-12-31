import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page, type Locator } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider, Toasts } from '@vocator/ui-kit';

import type { BinAnswer } from '../../../server/src/bin.ts';
import '../style.css';
import { BinPage } from './bin-page.tsx';

type Item = BinAnswer['items'][number];

const item = (kind: string, id: string, name: string, more: Partial<Item> = {}) => ({
  ...{ kind, id, name, deletedAt: '2026-12-30T10:00:00.000Z', daysLeft: 29 },
  ...{ userName: 'Ada', app: null, ...more },
});
let items: ReturnType<typeof item>[];
let calls: string[];
let bodies: unknown[];
let address: string;
let stop = () => {};
afterEach(() => stop());

function Address() {
  const { pathname, search } = useLocation();
  address = pathname + search;
  return undefined;
}

async function open({ start = '/settings/bin', may = true, width = 1200 } = {}) {
  await page.viewport(width, 800);
  items = [
    item('email', 'one', 'Open day'),
    item('template', 'two', 'Newsletter', { daysLeft: 0, userName: null, app: 'Shop' }),
    item('shop:card', 'three', 'Birthday', { daysLeft: 1 }),
    ...(start.endsWith('page')
      ? [item('page', 'four', 'Course', { warning: { address: 'course' } })]
      : []),
  ];
  calls = [];
  bodies = [];
  vi.spyOn(window, 'fetch').mockImplementation(async (url, options) => {
    const { pathname, searchParams } = new URL(String(url), location.href);
    if (options?.method && options.method !== 'GET') {
      calls.push(`${options.method} ${decodeURIComponent(pathname)}`);
      if (options.body) {
        bodies.push(JSON.parse(String(options.body)));
      }
      const gone = items.find(({ id }) => pathname.includes(`/${id}`));
      items = items.filter((one) => one !== gone);
      return Response.json({ name: gone?.id === 'two' ? 'Newsletter 2' : gone?.name });
    }
    const kind = searchParams.get('kind');
    const found = items.filter((one) => !kind || one.kind === kind);
    return Response.json({
      ...{ items: found, total: found.length, pageSize: 50, daysToRestore: 30 },
      kinds: [
        { id: 'email' },
        { id: 'template' },
        { id: 'shop:card', title: 'Card', titles: { nl: 'Kaart' } },
      ],
    });
  });
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[start]}>
        <UserContext value={{ may: () => may } as unknown as CurrentUser}>
          <BinPage />
          <Address />
          <Toasts />
        </UserContext>
      </MemoryRouter>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
}
const textOf = (one: Locator) => () => one.element().textContent;
const button = (name: string) => page.getByRole('button', { name, exact: true });

test('shows what is in it, who deleted it and how long it stays', async () => {
  await open();
  const row = (name: string) => page.getByRole('row', { name: new RegExp(name) });
  await expect.poll(textOf(row('Open day'))).toMatch(/Email.*Ada.*29 days left/);
  await expect.poll(textOf(row('Newsletter'))).toMatch(/Template.*Shop.*Less than a day/);
  await expect.poll(textOf(row('Birthday'))).toMatch(/Card.*1 day left/);
  await expect.element(page.getByRole('status')).toHaveTextContent('3 items');
});

test('restores something, and says so when it got another name', async () => {
  await open();
  await button('Restore: Newsletter').click();
  await expect.element(page.getByText(/is restored/)).toBeVisible();
  await expect.element(page.getByText(/Newsletter 2/)).toBeVisible();
  expect(calls).toEqual(['POST /auth/api/bin/template/two/restore']);
  await expect.element(page.getByText('2 items')).toHaveFocus();
});

test('says first that a landing page comes back with another address', async () => {
  await open({ start: '/settings/bin?kind=page' });
  await button('Restore: Course').click();
  const dialog = page.getByRole('dialog');
  await expect.poll(textOf(dialog)).toMatch(/Another landing page has the address .*\/course/);
  expect(calls).toEqual([]);
  await dialog.getByRole('button', { name: 'Restore' }).click();
  await expect.element(page.getByText(/is restored/)).toBeVisible();
  expect(calls).toEqual(['POST /auth/api/bin/page/four/restore']);
  expect(bodies).toEqual([{ warned: true }]);
});

test('asks before it deletes something for good', async () => {
  await open({ width: 390 });
  await button('Delete for good: Open day').click();
  const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'));
  await expect.poll(textOf(dialog)).toMatch(/The draft, all versions and the results go away/);
  expect(calls).toEqual([]);
  await dialog.getByRole('button', { name: 'Delete for good' }).click();
  await expect.poll(() => calls).toEqual(['DELETE /auth/api/bin/email/one']);
  await expect.element(page.getByText('2 items')).toHaveFocus();
});

test('shows one kind, which is in the address', async () => {
  await open({ start: '/settings/bin?kind=email' });
  await expect.element(page.getByText('1 item', { exact: true })).toBeVisible();
  await expect.element(button('Restore: Open day')).toBeVisible();
  expect(button('Restore: Birthday').elements()).toHaveLength(0);
  await page.getByRole('combobox', { name: 'Kind' }).click();
  await page.getByRole('option', { name: 'Card' }).click();
  await expect.element(button('Restore: Birthday')).toBeVisible();
  expect(address).toBe('/settings/bin?kind=shop:card');
});

test('is not there for who may delete nothing', async () => {
  await open({ may: false });
  await expect.poll(() => document.querySelector('h1')).not.toBeNull();
  expect(page.getByRole('searchbox').elements()).toHaveLength(0);
});
