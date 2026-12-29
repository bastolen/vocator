import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import '../style.css';
import { ContactForm } from './contact-form.tsx';

const user = { may: () => true } as unknown as CurrentUser;
const vat = {
  ...{ id: 'vat', name: 'vat', title: 'VAT number', groupId: 'b', type: 'text', options: [] },
  ...{ description: '', required: true, isUnique: false, sensitive: false, searchable: false },
};
const about = {
  ...{ owners: [], tags: [], fields: [vat], maySeeSensitive: true, columns: null },
  groups: [
    { id: 'a', title: '', fields: ['first_name', 'last_name', 'email', 'phone', 'external_id'] },
    { id: 'b', title: 'Billing', fields: ['vat'] },
    { id: 'c', title: 'Empty', fields: [] },
  ],
};
let stop = () => {};
afterEach(() => stop());

async function open() {
  await page.viewport(1100, 800);
  vi.spyOn(window, 'fetch').mockImplementation(async () => Response.json(about));
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  const form = <ContactForm back="/contacts" onClose={() => {}} onSaved={() => {}} />;
  root.render(
    <LanguageProvider>
      <UserContext value={user}>
        <RouterProvider router={createMemoryRouter([{ path: '*', element: form }])} />
      </UserContext>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
}

test('a group without fields has no tab', async () => {
  await open();
  await expect.element(page.getByRole('tab', { name: 'Billing' })).toBeVisible();
  expect(page.getByRole('tab').elements()).toHaveLength(2);
});

test('saving opens the tab with something to change, and keeps what is filled in', async () => {
  await open();
  await page.getByLabelText('Email').fill('sanne@example.com');
  await page.getByRole('button', { name: 'Add contact' }).click();
  const billing = page.getByRole('tab', { name: /Billing/ });
  await expect.element(billing).toHaveAttribute('aria-selected', 'true');
  await expect.element(billing).toMatchTextContent(/One thing needs a change/);
  await expect.element(page.getByRole('textbox', { name: /VAT number/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Details' }).click();
  await expect.element(page.getByLabelText('Email')).toHaveValue('sanne@example.com');
});
