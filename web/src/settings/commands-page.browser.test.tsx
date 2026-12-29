import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import '../style.css';
import { TerminalContext } from '../terminal.ts';
import { CommandsPage } from './commands-page.tsx';

let stop = () => {};
afterEach(() => stop());

const today = new Date();
today.setHours(0, 1, 0, 0);
const startedAt = today.toISOString();
const command = (name: string, last: object | null, scheduled = true) => ({
  ...{
    name,
    scheduled,
    last: last && { startedAt, running: false, took: null, failed: false, ...last },
  },
  ...{ description: `About ${name}`, descriptions: { nl: `Over ${name}` } },
});

const terminal = {
  start: 'docker compose exec app vocator ',
  restart: 'docker compose restart app',
};

async function open(...commands: object[]) {
  vi.spyOn(window, 'fetch').mockImplementation(async () => Response.json(commands));
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <UserContext value={{ admin: true, may: () => true } as unknown as CurrentUser}>
        <TerminalContext value={terminal}>
          <MemoryRouter>
            <CommandsPage />
          </MemoryRouter>
        </TerminalContext>
      </UserContext>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
  await expect.element(page.getByRole('table').first()).toBeVisible();
}

const row = (name: string) => page.getByRole('row').filter({ hasText: name });

test('shows what each command does, when it ran and how long it took', async () => {
  await page.viewport(1200, 800);
  await open(
    command('short:run', { took: 300 }),
    command('long:run', { took: 3_905_000 }),
    command('never:run', null),
    command('hand:run', { took: 9400, failed: true }, false),
  );
  await expect.element(row('short:run').getByText('About short:run').first()).toBeVisible();
  await expect.element(row('short:run').getByText('Less than a second').first()).toBeVisible();
  await expect.element(row('long:run').getByText('1 hour, 5 minutes').first()).toBeVisible();
  await expect.element(row('never:run').getByText('Never run').first()).toBeVisible();
  await expect.element(row('hand:run').getByText('Failed').first()).toBeVisible();
  await expect.element(row('hand:run').getByText('9 seconds').first()).toBeVisible();
  const byHand = page.getByRole('table', { name: 'By hand' });
  await expect.element(byHand.getByText('hand:run', { exact: true })).toBeVisible();
  await expect.element(byHand.getByText('short:run', { exact: true })).not.toBeInTheDocument();
});

test('says since when a command runs, also on a phone', async () => {
  for (const width of [1200, 390]) {
    await page.viewport(width, 800);
    await open(command('busy:run', { running: true }));
    await expect.element(row('busy:run').getByText(/^Running since .*:01/)).toBeVisible();
    stop();
  }
});

test('copies the whole command', async () => {
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  await open(command('short:run', null));
  await page
    .getByRole('button', { name: 'Copy docker compose exec app vocator short:run' })
    .click();
  expect(write).toHaveBeenCalledWith('docker compose exec app vocator short:run');
});
