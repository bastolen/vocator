import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import type { CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider, Toasts } from '@vocator/ui-kit';

import type { SetupStep } from '../../../server/src/setup.ts';
import '../style.css';
import { SetupFlow } from './flow.tsx';

let stop = () => {};
afterEach(() => stop());

const person = { id: 'u', name: 'Noor', admin: true, permissions: {} } as unknown as CurrentUser & {
  permissions: Record<string, string>;
};
const steps = (twoStep: boolean, basics: boolean, finished: boolean): SetupStep[] => [
  { key: 'account', done: true },
  { key: 'two-step', done: twoStep },
  { key: 'basics', done: basics },
  { key: 'server', done: finished },
];

async function open({
  twoStep = true,
  width = 1280,
  basics = {},
  basicsDone = false,
  reopened = false,
  check = {},
}: {
  twoStep?: boolean;
  width?: number;
  basics?: object;
  basicsDone?: boolean;
  reopened?: boolean;
  check?: object;
} = {}) {
  await page.viewport(width, 800);
  const sent = vi.fn<(path: string, body: unknown) => void>();
  vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
    const path = new URL(String(input), location.href).pathname.replace('/auth/api', '');
    if (init?.body) {
      sent(path, JSON.parse(String(init.body)));
      return Response.json({});
    }
    if (path === '/setup/check') {
      return Response.json({
        publicUrl: location.origin,
        address: '203.0.113.24',
        sender: { address: 'hello@example.com', service: { title: 'Mailjet' } },
        scheduled: 'docker compose exec -T app vocator ',
        folder: null,
        ...check,
      });
    }
    const setting = { version: 0, inEnv: false };
    return Response.json({
      timeZone: { ...setting, value: 'UTC' },
      country: { ...setting, value: '' },
      countries: ['BE', 'NL', 'US'],
      ...basics,
    });
  });
  const leave = vi.fn();
  const reload = vi.fn();
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <MemoryRouter>
        <SetupFlow
          person={person}
          steps={steps(twoStep, basicsDone || reopened, reopened)}
          reopened={reopened}
          reload={reload}
          leave={leave}
        />
        <Toasts />
      </MemoryRouter>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
  return { sent, leave, reload };
}

test('the basics are filled in from the browser, and go on to the server check', async () => {
  const { timeZone } = new Intl.DateTimeFormat().resolvedOptions();
  const { sent, reload } = await open();
  await expect.element(page.getByRole('heading', { name: 'Basics' })).toBeVisible();
  await vi.waitFor(() => expect(document.title).toBe('Basics | Vocator'));
  await expect
    .element(page.getByRole('button', { name: /^Time zone/ }))
    .toHaveTextContent(timeZone.replaceAll('_', ' '));
  await expect.element(page.getByText(/^Taken from your browser/)).toBeVisible();
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect.element(page.getByRole('heading', { name: 'Server check' })).toHaveFocus();
  expect(reload).toHaveBeenCalledOnce();
  expect(sent.mock.calls).toEqual([
    [
      '/general',
      {
        timeZone: { value: timeZone, version: 0 },
        country: { value: expect.any(String), version: 0 },
      },
    ],
  ]);
});

test('what is in .env is only shown', async () => {
  const { sent, reload } = await open({
    basics: {
      timeZone: { value: 'America/New_York', version: 0, inEnv: true },
      country: { value: 'NL', version: 0, inEnv: true },
    },
  });
  await expect.element(page.getByText('America/New York')).toBeVisible();
  await expect.element(page.getByText('Netherlands')).toBeVisible();
  expect(page.getByRole('button', { name: /^Time zone/ }).elements()).toHaveLength(0);
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect.element(page.getByRole('heading', { name: 'Server check' })).toHaveFocus();
  expect(reload).toHaveBeenCalledOnce();
  expect(sent).not.toHaveBeenCalled();
});

test('the list says which steps are done and which one is open', async () => {
  await open({ twoStep: false });
  await expect.element(page.getByRole('heading', { name: 'Protect your account' })).toBeVisible();
  const items = page.getByRole('navigation', { name: 'Steps of the setup' }).getByRole('listitem');
  await expect.element(items.nth(0)).toHaveTextContent('Your accountDone');
  await expect.element(items.nth(1)).toHaveAttribute('aria-current', 'step');
  await expect.element(items.nth(2)).not.toHaveTextContent('Done');
});

test('on a phone the steps fold into one line, which the keyboard opens', async () => {
  await open({ width: 390 });
  const line = page.getByRole('button', { name: 'Step 3 of 4: Basics' });
  await expect.element(line).toHaveAttribute('aria-expanded', 'false');
  await expect.element(page.getByText('Two-step login')).not.toBeVisible();
  await line.click();
  await expect.element(page.getByText('Two-step login')).toBeVisible();
  await userEvent.keyboard('{Enter}');
  await expect.element(line).toHaveAttribute('aria-expanded', 'false');
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByText('Two-step login')).toBeVisible();
  expect(document.documentElement.scrollWidth).toBe(390);
});

test('the server check shows the lines for the crontab, and finishes the setup', async () => {
  const { sent, leave } = await open({ basicsDone: true });
  await expect.element(page.getByText(/^Vocator sees you at .*203\.0\.113\.24/)).toBeVisible();
  await expect.element(page.getByText(/^Mailjet, from .*hello@example\.com/)).toBeVisible();
  expect(page.getByText('Fine').elements()).toHaveLength(3);

  const lines = page.getByText(/^# Vocator in/);
  await expect.element(page.getByText('Fill in the folder to see the lines.')).toBeVisible();
  const folder = page.getByRole('textbox', { name: 'Folder of Vocator on your server' });
  await folder.fill("/opt/ada's");
  await expect.element(page.getByText(/^Fill in a whole path/)).toBeVisible();
  expect(lines.elements()).toHaveLength(0);
  await folder.fill('/opt/vocator');
  await expect
    .element(
      page.getByText(
        /\*\/5 \* \* \* \* cd '\/opt\/vocator' && docker compose exec -T app vocator import:run/,
      ),
    )
    .toBeVisible();
  await page.getByRole('button', { name: /^Times an hour/ }).click();
  await page.getByRole('option', { name: '6, every 10 minutes' }).click();
  await expect.element(page.getByText(/4-59\/10 \* \* \* \*/)).toBeVisible();

  await page.getByRole('button', { name: 'Check again' }).click();
  await expect.element(page.getByText('Checked again')).toBeVisible();
  await page.getByRole('button', { name: 'Finish setup' }).click();
  await vi.waitFor(() => expect(leave).toHaveBeenCalledOnce());
  expect(sent.mock.calls).toEqual([['/setup/finish', {}]]);
});

test('the server check says what needs a look, and still lets someone finish', async () => {
  await open({
    basicsDone: true,
    width: 390,
    check: {
      publicUrl: 'http://vocator.example.com',
      sender: null,
      folder: '/srv/vocator',
      scheduled: 'pnpm ',
    },
  });
  await expect.element(page.getByText(/Set PUBLIC_URL/)).toBeVisible();
  await expect.element(page.getByText('Not set up')).toBeVisible();
  await expect.element(page.getByText(/pnpm email:send/)).toBeVisible();
  await expect.element(page.getByRole('button', { name: 'Finish setup' })).toBeEnabled();
  // Only the lines themselves scroll sideways.
  expect(document.documentElement.scrollWidth).toBe(390);
});

test('who opens the setup again goes through the settings, and can choose a step', async () => {
  const setting = { version: 3, inEnv: false };
  await open({
    reopened: true,
    basics: {
      timeZone: { ...setting, value: 'Asia/Tokyo' },
      country: { ...setting, value: 'BE' },
    },
  });
  await expect
    .element(page.getByRole('button', { name: /^Time zone/ }))
    .toHaveTextContent('Asia/Tokyo');
  const list = page.getByRole('navigation', { name: 'Steps of the setup' });
  await list.getByRole('button', { name: /^Server check/ }).click();
  await expect.element(page.getByRole('heading', { name: 'Server check' })).toHaveFocus();
  await list.getByRole('button', { name: /^Basics/ }).click();
  await expect.element(page.getByRole('heading', { name: 'Basics' })).toHaveFocus();
  expect(list.getByRole('button', { name: /^Two-step login/ }).elements()).toHaveLength(0);
});
