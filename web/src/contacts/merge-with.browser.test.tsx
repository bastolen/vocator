import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { LanguageProvider } from '@vocator/ui-kit';

import '../style.css';
import { MergeWith } from './merge-with.tsx';

let stop = () => {};
afterEach(() => stop());

test('someone chooses who an anonymous contact is, and then sees both', async () => {
  const tom = { id: 'tom', firstName: 'Tom', lastName: 'Bos', email: 'tom@example.com' };
  vi.spyOn(window, 'fetch').mockImplementation(async () =>
    Response.json({ contacts: [tom], total: 1, pageSize: 50 }),
  );
  const router = createMemoryRouter([
    {
      path: '/',
      element: <MergeWith contact={{ id: 'anonymous' }} name="Robin" onClose={() => {}} />,
    },
    { path: '/contacts/merge/:one/:other', element: <p>Both contacts</p> },
  ]);
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <RouterProvider router={router} />
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
  const next = page.getByRole('button', { name: 'Next' });
  await expect.element(next).toBeDisabled();
  await page.getByRole('button', { name: /^Contact/ }).click();
  await page.getByRole('option', { name: /Tom Bos/ }).click();
  await next.click();
  await expect.element(page.getByText('Both contacts')).toBeVisible();
  expect(router.state.location.pathname).toBe('/contacts/merge/tom/anonymous');
});
