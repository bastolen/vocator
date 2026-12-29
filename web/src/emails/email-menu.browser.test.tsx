import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import '../style.css';
import { EmailMenu } from './email-menu.tsx';

let removed: string[];
let stop = () => {};
afterEach(() => stop());

/** Opens the question whether to delete it. */
async function open(use: { count: number; segments: { id: string; name: string }[] }) {
  removed = [];
  vi.spyOn(window, 'fetch').mockImplementation(async (url, options) => {
    if (options?.method === 'DELETE') {
      removed.push(String(url));
      return new Response(null, { status: 204 });
    }
    return Response.json(String(url).endsWith('/segments') ? use : { count: 0, names: [] });
  });
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <MemoryRouter>
        <UserContext value={{ may: () => true } as unknown as CurrentUser}>
          <EmailMenu id="one" name="Open day" kind="marketing" onDeleted={() => {}} />
        </UserContext>
      </MemoryRouter>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
  };
  await page.getByRole('button', { name: /Open day/ }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
}

test('deletes an email that no segment uses', async () => {
  await open({ count: 0, segments: [] });
  await page.getByRole('button', { name: 'Delete email' }).click();
  await expect.poll(() => removed).toHaveLength(1);
});

test('shows the segments with a rule about it instead', async () => {
  await open({ count: 1, segments: [{ id: 's1', name: 'Visitors' }] });
  await expect.element(page.getByRole('link', { name: 'Visitors' })).toBeVisible();
  expect(page.getByRole('button', { name: 'Delete email' }).elements()).toHaveLength(0);
});

test('says that there are segments to who may not see them', async () => {
  await open({ count: 2, segments: [] });
  await expect.element(page.getByText(/Ask a colleague who may see segments/)).toBeVisible();
  expect(page.getByRole('button', { name: 'Delete email' }).elements()).toHaveLength(0);
});
