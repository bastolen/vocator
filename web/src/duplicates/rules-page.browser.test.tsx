import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import '../style.css';
import { DuplicateRulesPage } from './rules-page.tsx';

let stop = () => {};
afterEach(() => stop());

async function open(rule: object, checking: boolean) {
  const fields = [{ name: 'phone', match: 'phone', emptyIsSame: false }];
  const rules = [{ id: 'one', fields, action: 'show', works: true, ...rule }];
  vi.spyOn(window, 'fetch').mockImplementation(async () =>
    Response.json({ rules, checking, fields: [] }),
  );
  const user = { may: () => true } as unknown as CurrentUser;
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <MemoryRouter>
        <UserContext value={user}>
          <DuplicateRulesPage />
        </UserContext>
      </MemoryRouter>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
  await expect.element(page.getByRole('listitem')).toBeVisible();
}

const line = page.getByRole('listitem');
const command = page.getByText('vocator duplicate:find');

test('a new rule waits for the command', async () => {
  await open({ checked: false }, false);
  await expect.element(line.getByText('Waiting')).toBeVisible();
  await expect.element(command).toBeVisible();
});

test('says so when the command compares the contacts', async () => {
  await open({ checked: false }, true);
  await expect.element(line.getByText('Checking contacts')).toBeVisible();
  await expect.element(command).not.toBeInTheDocument();
});

test('a rule that is ready, or that misses its plugin, waits for no command', async () => {
  await open({ checked: true }, false);
  await expect.element(command).not.toBeInTheDocument();
  stop();
  await open({ checked: false, works: false }, false);
  await expect.element(line.getByText('Does not work')).toBeVisible();
  await expect.element(command).not.toBeInTheDocument();
});
