import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import '../style.css';
import { ContactsPage } from './contacts-page.tsx';

const everything = ['contacts.view', 'contacts.edit', 'contacts.delete'];
const about = {
  ...{ owners: [{ id: 'lotte', name: 'Lotte' }], tags: ['Student'], fields: [] },
  ...{ maySeeSensitive: true, columns: null, hasAnonymous: false },
};
const contacts = ['Anna', 'Ben'].map((firstName) => ({
  ...{ id: firstName, firstName, lastName: null, email: null, phone: null, externalId: '1' },
  ...{ known: true, tags: [], fields: {} },
}));
const change = { id: 'one', kind: 'tags', total: 120, done: 120, changed: 120, ended: true };

let stop = () => {};
afterEach(() => stop());

/** Opens the list and keeps what it asks the server. Someone may change `mine` of the contacts. */
async function open({
  may = everything,
  mine = 120,
  width = 1280,
  answer = change as object,
} = {}) {
  await page.viewport(width, 800);
  const asked: { path: string; body: Record<string, unknown> }[] = [];
  let status = answer;
  vi.spyOn(window, 'fetch').mockImplementation(async (url, options) => {
    const path = String(url).replace(/^.*\/contacts/, '');
    if (path === '/about') {
      return Response.json(about);
    }
    if (path === '/bulk' && !options?.body) {
      return Response.json([]);
    }
    if (path === '/bulk/one') {
      return Response.json(status);
    }
    if (path === '/auth/api/campaigns') {
      return Response.json([
        { id: 'welcome', name: 'Welcome', status: 'live' },
        { id: 'spring', name: 'Spring', status: 'draft' },
      ]);
    }
    const body = JSON.parse(options?.body as string);
    if (path === '/search') {
      return Response.json({ contacts, total: body.query ? 2 : 120, pageSize: 2 });
    }
    if (path === '/bulk/count') {
      return Response.json({ total: Math.min(mine, body.target.ids?.length ?? 120) });
    }
    asked.push({ path, body });
    if (path === '/bulk/one/stop') {
      status = { ...status, ended: true, problem: 'stopped' };
    }
    return Response.json(status);
  });
  const user = { may: (key: string) => may.includes(key) } as unknown as CurrentUser;
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <MemoryRouter initialEntries={['/contacts']}>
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
  return asked;
}

const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true });
const box = (name: string | RegExp) => page.getByRole('checkbox', { name });
const bar = (name: string) => page.getByRole('region', { name, exact: true });

test('gives a tag to the contacts that someone ticked', async () => {
  const asked = await open();
  await box(/Anna/).click();
  await expect.element(bar('1 contact selected')).toBeVisible();
  await button('Tags').click();
  await expect.element(page.getByText('This is for 1 contact.')).toBeVisible();
  await button('Change 1 contact').click();
  await expect.element(page.getByText('Add or remove at least one tag.')).toBeVisible();
  // The keyboard is in the field that needs something.
  await userEvent.keyboard('New{Enter}');
  await button('Change 1 contact').click();
  await expect
    .poll(() => asked)
    .toEqual([
      {
        path: '/bulk',
        body: { target: { ids: ['Anna'] }, change: { kind: 'tags', add: ['New'], remove: [] } },
      },
    ]);
  await expect.element(bar('1 contact selected')).not.toBeInTheDocument();
});

test('selects everyone in the list, and another search starts again', async () => {
  const asked = await open({ mine: 100 });
  await box(/Anna/).click();
  await box(/Ben/).click();
  await button('Select all 120 contacts').click();
  await expect.element(bar('All 120 contacts selected')).toBeVisible();
  await button('Owner').last().click();
  await expect.element(page.getByText(/not let you do this with 20 contacts/)).toBeVisible();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /New owner/ })
    .click();
  await page.getByRole('option', { name: /Lotte/ }).click();
  await button('Change 100 contacts').click();
  await expect
    .poll(() => asked[0]?.body)
    .toEqual({
      target: { query: '', anonymous: false },
      change: { kind: 'owner', ownerId: 'lotte' },
    });
  await box(/Anna/).click();
  await page.getByRole('searchbox').fill('an');
  await expect.element(bar('1 contact selected')).not.toBeInTheDocument();
});

test('someone types the number before they delete many contacts', async () => {
  const asked = await open();
  await box(/Anna/).click();
  await box(/Ben/).click();
  await button('Select all 120 contacts').click();
  await button('Delete').click();
  await expect.element(button('Delete 120 contacts')).toBeDisabled();
  await page.getByRole('dialog').getByRole('textbox').fill('120');
  await button('Delete 120 contacts').click();
  await expect
    .poll(() => asked)
    .toEqual([
      { path: '/bulk/delete', body: { target: { query: '', anonymous: false }, expected: 120 } },
    ]);
});

test('shows how far a large change is, and stops it', async () => {
  const asked = await open({ answer: { ...change, done: 40, changed: 40, ended: false } });
  await box(/Anna/).click();
  await button('Tags').click();
  await userEvent.keyboard('New{Enter}');
  await button('Change 1 contact').click();
  const progress = page.getByRole('progressbar', { name: 'Changing 120 contacts' });
  await expect.element(progress).toHaveAttribute('aria-valuenow', '40');
  await button('Stop: Changing 120 contacts').click();
  await expect.poll(() => asked.at(-1)?.path).toBe('/bulk/one/stop');
  await expect.element(progress).not.toBeInTheDocument();
});

test('a change that waits says which command does it', async () => {
  await open({ answer: { ...change, done: 0, changed: 0, ended: false, waiting: true } });
  await box(/Anna/).click();
  await button('Tags').click();
  await userEvent.keyboard('New{Enter}');
  await button('Change 1 contact').click();
  await expect.element(page.getByText('Waiting', { exact: true })).toBeVisible();
  await expect.element(page.getByText('pnpm bulk-change:run')).toBeVisible();
  // Nothing moves yet.
  await expect.element(page.getByRole('progressbar')).not.toBeInTheDocument();
  await expect.element(button('Stop: Changing 120 contacts')).toBeVisible();
});

test('there is nothing to tick for someone who may only look', async () => {
  await open({ may: ['contacts.view'] });
  await expect.element(box(/Anna/)).not.toBeInTheDocument();
});

test('on a phone, the boxes come after a button', async () => {
  await open({ width: 390 });
  await expect.element(box(/Anna/)).not.toBeInTheDocument();
  await button('Select').click();
  await box(/Anna/).click();
  await expect.element(bar('1 contact selected')).toBeVisible();
  await button('Cancel').click();
  await expect.element(box(/Anna/)).not.toBeInTheDocument();
});

test('someone adds the selected contacts to a campaign that is live', async () => {
  const may = [...everything, 'campaigns.view', 'campaigns.run'];
  const answer = { ...change, kind: 'campaign', total: 1, done: 1, changed: 1 };
  const asked = await open({ may, answer });
  await page.getByRole('checkbox', { name: /Anna/ }).click();
  await page.getByRole('button', { name: 'More' }).last().click();
  await page.getByRole('menuitem', { name: 'Add to campaign' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Add to campaign' }).click();
  await expect.element(dialog.getByText('Choose a campaign.')).toBeVisible();
  await dialog.getByLabelText('Campaign', { exact: true }).first().click();
  expect(page.getByRole('option', { name: 'Spring' }).elements()).toEqual([]);
  await page.getByRole('option', { name: 'Welcome' }).click();
  await dialog.getByRole('button', { name: 'Add to campaign' }).click();
  await vi.waitFor(() =>
    expect(asked.at(-1)?.body).toMatchObject({ change: { kind: 'campaign', campaign: 'welcome' } }),
  );
});

test('without the permission to run campaigns, nobody can add contacts to one', async () => {
  await open({ may: [...everything, 'campaigns.view'] });
  await page.getByRole('checkbox', { name: /Anna/ }).click();
  // Deleting is then the only one, so it needs no menu.
  const bar = page.getByRole('region', { name: '1 contact selected' });
  await expect.element(bar.getByRole('button', { name: 'Delete' })).toBeVisible();
  expect(bar.getByRole('button', { name: 'More' }).elements()).toEqual([]);
});
