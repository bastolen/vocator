import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { CategoryField, UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider, Toasts } from '@vocator/ui-kit';

import { EmailsPage } from '../emails/emails-page.tsx';
import '../style.css';
import { CategoryPage } from './category-page.tsx';
import { CategoryToolsProvider } from './tools.tsx';

const ofEmails = {
  categories: [
    { id: 'autumn', name: 'Autumn' },
    { id: 'open', name: 'Open day' },
  ],
  items: { invitation: ['open'], leaves: ['autumn'] } as Record<string, string[]>,
  ...{ mayEdit: true, mayMake: true },
};
const email = { version: 1, changed: false, kind: 'marketing', changedBy: 'Noor' };
const emails = ['Invitation', 'Leaves', 'Welcome'].map((name) => ({
  ...{ ...email, name, id: name.toLowerCase(), changedAt: '2026-12-01T09:00:00.000Z' },
}));
const openDay = {
  ...{ id: 'open', name: 'Open day', description: 'In March', all: 3, mayAdd: true },
  groups: [
    {
      ...{ kind: 'emails', mayEdit: true },
      items: [{ ...emails[0], to: '/emails/invitation', about: email }],
    },
    {
      ...{ kind: 'shop:products', mayEdit: false },
      plugin: { title: 'Products', titles: {}, icon: 'money' },
      items: [{ id: 'mug', name: 'Mug', to: '/plugins/shop/mug', detail: 'Sold out' }],
    },
  ],
};
const choices = [
  { kind: 'emails', items: [{ id: 'leaves', name: 'Leaves', to: '/emails/leaves' }] },
  { kind: 'forms', items: [{ id: 'sign-up', name: 'Sign up', to: '/forms/sign-up' }] },
];

let stop = () => {};
let ofKind = ofEmails;
const sent = vi.fn<(method: string, path: string, body?: unknown) => void>();
beforeEach(() => {
  ofKind = ofEmails;
  sent.mockClear();
});
afterEach(() => stop());

async function open(screen: ReactNode, address = '/', may = (_: string) => true) {
  await page.viewport(1280, 900);
  vi.spyOn(window, 'fetch').mockImplementation(async (given, options) => {
    const path = String(given).replace('/auth/api', '');
    const { method = 'GET', body } = options ?? {};
    if (method !== 'GET' || body) {
      sent(body && method === 'GET' ? 'POST' : method, path, body && JSON.parse(body as string));
      return Response.json({ added: 2 });
    }
    const answers: Record<string, unknown> = {
      ...{ '/emails': emails, '/categories/kinds/emails': ofKind },
      ...{ '/categories/open': openDay, '/categories/open/choices': choices },
    };
    return Response.json(answers[path] ?? []);
  });
  const router = createMemoryRouter(
    [
      { path: '/categories/:id', element: screen },
      { path: '*', element: screen },
    ],
    { initialEntries: [address] },
  );
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <UserContext value={{ may } as unknown as CurrentUser}>
        <CategoryToolsProvider>
          <RouterProvider router={router} />
        </CategoryToolsProvider>
      </UserContext>
      <Toasts />
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
  return router;
}

const link = (name: string) => page.getByRole('link', { name, exact: true });

test('a list filters by category, and keeps that in the address', async () => {
  const router = await open(<EmailsPage />, '/emails');
  await expect.element(link('Welcome')).toBeVisible();
  await page.getByRole('button', { name: /Filter by category/ }).click();
  await page.getByRole('checkbox', { name: /Open day/ }).click();
  await expect.element(page.getByText('1 email', { exact: true })).toBeVisible();
  expect(router.state.location.search).toBe('?category=open');
  await page.getByRole('checkbox', { name: /No category/ }).click();
  await expect.element(page.getByText('2 emails', { exact: true })).toBeVisible();
  expect(router.state.location.search).toBe('?category=open,none');
  await expect.element(link('Welcome')).toBeVisible();
  expect(link('Leaves').elements()).toHaveLength(0);
});

test('a category in the address that is gone does not hide the list', async () => {
  await open(<EmailsPage />, '/emails?category=gone');
  await expect.element(page.getByText('3 emails', { exact: true })).toBeVisible();
});

test('without the permission or without categories there is no filter', async () => {
  await open(<EmailsPage />, '/emails', (permission) => permission !== 'categories.view');
  await expect.element(link('Welcome')).toBeVisible();
  expect(page.getByRole('button', { name: /Filter by category/ }).elements()).toHaveLength(0);
  expect(page.getByRole('columnheader', { name: 'Categories' }).elements()).toHaveLength(0);
});

const field = () => page.getByRole('combobox', { name: 'Categories' });

test('the field saves a new name at once', async () => {
  await open(<CategoryField kind="emails" id="invitation" />);
  await field().fill('Spring');
  await userEvent.keyboard('{Enter}');
  await vi.waitFor(() =>
    expect(sent).toHaveBeenCalledWith('POST', '/categories/kinds/emails/invitation', {
      ...{ add: ['Spring'], remove: [] },
    }),
  );
  await expect.element(page.getByText('Categories saved')).toBeVisible();
});

test('who may not make categories cannot type a new name', async () => {
  ofKind = { ...ofEmails, mayMake: false };
  await open(<CategoryField kind="emails" id="invitation" />);
  await field().fill('Spring');
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByText(/There is no category .*Spring/)).toBeVisible();
  expect(sent).not.toHaveBeenCalled();
});

test('who may not edit the item only sees its categories', async () => {
  ofKind = { ...ofEmails, mayEdit: false };
  await open(<CategoryField kind="emails" id="invitation" />);
  await expect.element(page.getByText('Open day')).toBeVisible();
  expect(field().elements()).toHaveLength(0);
});

test('the page of a category shows its items by kind, and takes one out', async () => {
  const router = await open(<CategoryPage />, '/categories/open');
  await expect.element(page.getByRole('heading', { name: /Emails/ })).toBeVisible();
  await expect.element(page.getByRole('heading', { name: /Products/ })).toBeVisible();
  await expect.element(page.getByText('Sold out')).toBeVisible();
  // Only the emails say when they changed.
  expect(page.getByRole('columnheader', { name: 'Last changed' }).elements()).toHaveLength(1);
  await expect.element(page.getByText(/1 item in this category is not shown/)).toBeVisible();
  // Nobody can take out what they may not edit.
  expect(page.getByRole('button', { name: /More.*Mug/ }).elements()).toHaveLength(0);

  await page.getByRole('searchbox', { name: 'Search this category' }).fill('mug');
  await vi.waitFor(() => expect(link('Invitation').elements()).toHaveLength(0));
  expect(router.state.location.hash).toBe('#search=mug');
  await page.getByRole('searchbox', { name: 'Search this category' }).fill('');

  await page.getByRole('button', { name: /Invitation/ }).click();
  await page.getByRole('menuitem', { name: 'Remove from category' }).click();
  await vi.waitFor(() =>
    expect(sent).toHaveBeenCalledWith(
      ...(['DELETE', '/categories/open/items/emails/invitation', undefined] as const),
    ),
  );
});

test('"Add items" keeps what is chosen while someone searches', async () => {
  await open(<CategoryPage />, '/categories/open');
  await page.getByRole('button', { name: 'Add items' }).click();
  await page.getByRole('checkbox', { name: 'Leaves' }).click();
  await page.getByRole('searchbox', { name: 'Search items' }).fill('sign');
  expect(page.getByRole('checkbox', { name: 'Leaves' }).elements()).toHaveLength(0);
  await page.getByRole('checkbox', { name: 'Sign up' }).click();
  await page.getByRole('button', { name: 'Add 2 items' }).click();
  await vi.waitFor(() =>
    expect(sent).toHaveBeenCalledWith('POST', '/categories/open/items', {
      items: [
        { kind: 'emails', id: 'leaves' },
        { kind: 'forms', id: 'sign-up' },
      ],
    }),
  );
});
