import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { expect, onTestFinished, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import { ownLook } from '../../../server/src/email-style.ts';
import { ThemesPage } from './themes-page.tsx';

test('a theme of a plugin says so, and can only be chosen and downloaded', async () => {
  await page.viewport(1200, 1000);
  const row = {
    ...{ isDefault: false, emails: 0, pages: 0, forms: 0, templates: [] },
    ...{ changedAt: '2026-12-01T10:00:00Z', changedBy: null },
  };
  const themes = [
    { ...row, id: null, theme: ownLook, isDefault: true, changedAt: null, plugin: null },
    {
      ...{ ...row, id: 'a', theme: { ...ownLook, name: 'Harbor' } },
      plugin: { title: 'Boats', titles: {} },
    },
    { ...row, id: 'b', theme: { ...ownLook, name: 'Meadow' }, changedBy: 'Ada', plugin: null },
  ];
  vi.spyOn(window, 'fetch').mockImplementation(async () => Response.json({ themes, saved: [] }));
  const element = document.body.appendChild(document.createElement('div'));
  const root = createRoot(element);
  onTestFinished(() => {
    root.unmount();
    element.remove();
    vi.restoreAllMocks();
  });
  root.render(
    <LanguageProvider>
      <UserContext value={{ id: 'u', may: () => true } as unknown as CurrentUser}>
        <MemoryRouter>
          <ThemesPage />
        </MemoryRouter>
      </UserContext>
    </LanguageProvider>,
  );
  await expect.element(page.getByText(/^From the plugin .Boats.$/)).toBeVisible();

  await userEvent.click(page.getByRole('button', { name: /Harbor/ }));
  await expect.element(page.getByRole('menuitem', { name: 'Download the file' })).toBeVisible();
  await expect
    .element(page.getByRole('menuitem', { name: 'Use for everything new' }))
    .toBeVisible();
  expect(page.getByRole('menuitem').elements()).toHaveLength(2);
  await userEvent.keyboard('{Escape}');

  await userEvent.click(page.getByRole('button', { name: /Meadow/ }));
  await expect.element(page.getByRole('menuitem', { name: 'Delete' })).toBeVisible();
});
