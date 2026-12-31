import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import '../style.css';
import type { Json } from '../../../server/src/testing-json.ts';
import { sure } from '../sure.ts';
import { MergePage } from './merge-page.tsx';

const user = { may: () => true } as unknown as CurrentUser;
const about = { owners: [], tags: [], fields: [], maySeeSensitive: true, columns: null };
const contact = (id: string, own: object) => ({
  ...{ id, firstName: 'Joris', lastName: null, phone: null, externalId: null, ownerId: null },
  ...{ owner: null, tags: [], fields: {}, mayEdit: true, mayDelete: true, known: true },
  ...{ createdAt: '2026-01-01T00:00:00Z', activeAt: null, createdBy: null, ...own },
});
const contacts: Record<string, ReturnType<typeof contact>> = {
  one: contact('one', {
    ...{ email: 'one@example.com', phone: '1', lastName: 'Bakker', tags: ['Student'] },
    changedAt: '2026-01-01T00:00:00.000Z',
  }),
  two: contact('two', {
    ...{ email: 'two@example.com', phone: '2', tags: ['Teacher'] },
    changedAt: '2026-02-01T00:00:00.000Z',
  }),
  anonymous: contact('anonymous', {
    ...{ email: null, firstName: 'Jo', phone: '3', known: false },
    changedAt: '2026-03-01T00:00:00.000Z',
  }),
};
let stop = () => {};
afterEach(() => stop());

async function open(answer = () => Response.json({ id: 'one' }), pair = 'one/two') {
  await page.viewport(1280, 900);
  const sent: Json[] = [];
  vi.spyOn(window, 'fetch').mockImplementation(async (url, options) => {
    const last = sure(String(url).split('/').at(-1));
    if (last === 'about') {
      return Response.json(about);
    }
    if (last !== 'merge') {
      return Response.json(contacts[last]);
    }
    sent.push(JSON.parse(options?.body as string));
    return answer();
  });
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  const router = createMemoryRouter(
    [
      { path: '/contacts/merge/:one/:other', element: <MergePage /> },
      { path: '/contacts/:id', element: <p>The contact</p> },
    ],
    { initialEntries: [`/contacts/merge/${pair}`] },
  );
  root.render(
    <LanguageProvider>
      <UserContext value={user}>
        <RouterProvider router={router} />
      </UserContext>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
  return { sent, router };
}

const button = (name: string) => page.getByRole('button', { name, exact: true });
const inDialog = () => page.getByRole('dialog').getByRole('button', { name: 'Merge contacts' });

test('someone chooses per field with the keyboard, and confirms it', async () => {
  const { sent, router } = await open();
  // Who changed last is chosen already.
  const phones = page.getByRole('group', { name: 'Phone' }).getByRole('radio');
  await expect.element(phones.first()).toBeChecked();
  (phones.first().element() as HTMLElement).focus();
  await userEvent.keyboard('{ArrowRight}');
  await expect.element(phones.last()).toBeChecked();
  // Both are called Joris at first sight, but one has a last name too, so that is enough.
  await expect.element(page.getByRole('link', { name: 'Joris Bakker', exact: true })).toBeVisible();
  // Only one has a last name, so there is nothing to choose.
  await expect.element(page.getByRole('group', { name: 'Last name' })).not.toBeInTheDocument();
  await expect.element(page.getByText(/Student.*Teacher/)).toBeVisible();

  await button('Merge contacts').click();
  await expect.element(page.getByText(/This cannot be undone/)).toBeVisible();
  expect(sent).toEqual([]);
  await inDialog().click();
  await expect.poll(() => router.state.location.pathname).toBe('/contacts/one');
  expect(sent).toEqual([
    {
      contacts: ['two', 'one'].map((id) => ({
        id,
        changedAt: (contacts[id] as unknown as { changedAt: string }).changedAt,
      })),
      ...{ main: { email: 'two', phone: 'one' }, fields: {} },
    },
  ]);
});

test('all details of one contact can be chosen at once', async () => {
  const { sent } = await open();
  await page
    .getByRole('button', { name: /^Choose all details of/ })
    .last()
    .click();
  await button('Merge contacts').click();
  await inDialog().click();
  await expect.poll(() => sent[0]?.main).toEqual({ email: 'one', phone: 'one' });
});

test('when a contact changed in the meantime, someone can look again', async () => {
  const refusal = () => Response.json({ code: 'merge-changed', message: '' }, { status: 409 });
  await open(refusal);
  await button('Merge contacts').click();
  await inDialog().click();
  await expect.element(page.getByRole('alert').getByText(/Someone changed one/)).toBeVisible();
  await expect.element(button('Look again')).toBeVisible();
});

test('two people with the same name can be told apart', async () => {
  Object.assign(sure(contacts.two), { lastName: 'Bakker' });
  await open();
  await expect
    .element(page.getByRole('link', { name: 'Joris Bakker (one@example.com)' }))
    .toBeVisible();
  await button('Merge contacts').click();
  const question = page.getByRole('dialog').getByText(/two@example.com.* and .*one@example.com/);
  await expect.element(question).toBeVisible();
  Object.assign(sure(contacts.two), { lastName: null });
});

test('the details of an anonymous contact are never chosen at first', async () => {
  const { sent, router } = await open(undefined, 'one/anonymous');
  // It changed last, and still the other one goes first.
  await expect
    .element(page.getByRole('group', { name: 'Phone' }).getByRole('radio').first())
    .toBeChecked();
  await button('Merge contacts').click();
  await inDialog().click();
  await expect.poll(() => sent[0]?.main).toEqual({ firstName: 'one', phone: 'one' });
  await expect.poll(() => router.state.location.pathname).toBe('/contacts/one');
});
