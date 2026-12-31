import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import '../style.css';
import type { Json } from '../../../server/src/testing-json.ts';
import { sure } from '../sure.ts';
import { ContactsPage } from './contacts-page.tsx';

const field = { type: 'text', sensitive: false, options: [], pluginType: null };
const about = {
  ...{ owners: [], tags: [], groups: [], columns: ['phone', 'field:diet'], hasAnonymous: false },
  fields: [
    { ...field, id: '1', name: 'country', title: 'Country', type: 'choice' },
    { ...field, id: '2', name: 'diet', title: 'Diet', sensitive: true },
  ],
  maySeeSensitive: true,
};
const contacts = ['Anna', 'Ben'].map((firstName) => ({
  ...{ id: firstName, firstName, lastName: null, email: null, phone: null, externalId: '1' },
  ...{ known: true, tags: [], fields: {} },
}));

let stop = () => {};
afterEach(() => stop());

async function open({
  may = ['contacts.view', 'contacts.export'],
  file = () => new Response('the file'),
} = {}) {
  await page.viewport(1280, 800);
  const asked: Record<string, Json>[] = [];
  const saved: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: Json) {
    saved.push(this.download);
  });
  vi.spyOn(window, 'fetch').mockImplementation(async (url, options) => {
    const path = String(url).replace(/^.*\/contacts/, '');
    if (path === '/about') {
      return Response.json(about);
    }
    if (path === '/search') {
      return Response.json({ contacts, total: 120, pageSize: 2 });
    }
    if (path === '/bulk') {
      return Response.json([]);
    }
    const body = JSON.parse(options?.body as string);
    if (path === '/bulk/count') {
      return Response.json({ total: body.target.ids?.length ?? 120 });
    }
    asked.push(body);
    return file();
  });
  const user = { may: (key: string) => may.includes(key) } as unknown as CurrentUser;
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <MemoryRouter initialEntries={['/contacts?sort=name&q=an']}>
        <UserContext value={user}>
          <ContactsPage />
        </UserContext>
      </MemoryRouter>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
  await expect.element(page.getByText('Anna').first()).toBeVisible();
  return { asked, saved };
}

const button = (name: string) => page.getByRole('button', { name, exact: true });
async function openExport() {
  await button('More').click();
  await page.getByRole('menuitem', { name: 'Export' }).click();
}
const idsOf = ({ columns }: Record<string, Json>) => columns.map(({ id }: { id: string }) => id);

test('downloads the list as it is, with the columns of the list', async () => {
  const { asked, saved } = await open();
  await openExport();
  await expect.element(page.getByText('This is for 120 contacts.')).toBeVisible();
  await button('Download 120 contacts').click();
  await expect
    .poll(() => saved)
    .toEqual([expect.stringMatching(/^Contacts \d{4}-\d\d-\d\d\.csv$/)]);
  expect(asked[0]).toMatchObject({ order: { sort: 'name', down: false }, yes: 'Yes', no: 'No' });
  // A sensitive one only goes along when someone chooses it.
  expect(idsOf(sure(asked[0]))).toEqual(['vocatorId', 'firstName', 'lastName', 'email', 'phone']);
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
});

test('gives the values of options a column of their own', async () => {
  const { asked } = await open();
  await openExport();
  await button('Choose all columns').click();
  await page.getByRole('radio', { name: /^Both/ }).click();
  await button('Download 120 contacts').click();
  await expect.poll(() => asked.length).toBe(1);
  expect(sure(asked[0]).columns.slice(-3)).toEqual([
    { id: 'field:country', title: 'Country' },
    { id: 'field:country', title: 'Country (value)', value: true },
    { id: 'field:diet', title: 'Diet' },
  ]);
});

test('exports only who is ticked, and needs a column', async () => {
  const { asked } = await open();
  await page.getByRole('checkbox', { name: /Anna/ }).click();
  await page.getByRole('region', { name: '1 contact selected' }).getByText('Export').click();
  await button('Choose all columns').click();
  await button('Choose none').click();
  await button('Download 1 contact').click();
  await expect.element(page.getByText('Choose at least one column.')).toBeVisible();
  await button('Choose all columns').click();
  await button('Download 1 contact').click();
  await expect.poll(() => asked.length).toBe(1);
  expect(sure(asked[0]).target).toEqual({ ids: ['Anna'] });
});

test('saves nothing when the download breaks off', async () => {
  const broken = () =>
    new Response(new ReadableStream({ start: (stream) => stream.error(new Error('gone')) }));
  const { saved } = await open({ file: broken });
  await openExport();
  await button('Download 120 contacts').click();
  await expect.element(page.getByText(/^The download stopped before/)).toBeVisible();
  expect(saved).toEqual([]);
});

test('nobody sees it without the permission', async () => {
  await open({ may: ['contacts.view', 'contacts.edit'] });
  await button('More').click();
  await expect.element(page.getByRole('menuitem', { name: 'Import' })).toBeVisible();
  expect(page.getByRole('menuitem').elements()).toHaveLength(1);
});

test('the keyboard goes back to the menu after the export', async () => {
  await open();
  await openExport();
  await expect.element(page.getByRole('dialog')).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  await expect.element(button('More')).toHaveFocus();
});

test('without anything in it there is no menu', async () => {
  await open({ may: ['contacts.view'] });
  await expect.element(button('More')).not.toBeInTheDocument();
});

test('shows the columns below each other', async () => {
  await open();
  await openExport();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Columns/ })
    .click();
  const start = (name: string) =>
    page.getByRole('checkbox', { name, exact: true }).element().getBoundingClientRect().left;
  await expect.element(page.getByRole('checkbox', { name: 'Last name' })).toBeVisible();
  expect(start('First name')).toBe(start('Last name'));
});
