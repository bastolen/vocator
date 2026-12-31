import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { expect, onTestFinished, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { LanguageProvider } from '@vocator/ui-kit';

import '../style.css';
import type { TestModeSettings } from '../../../server/src/test-mode-routes.ts';
import { App } from '../app.tsx';

const off: TestModeSettings = {
  ...{ isOn: false, addresses: [], sendsData: false, version: 0, inEnv: false },
  running: { campaigns: 0, broadcasts: 0 },
};
const on = { ...off, isOn: true, addresses: ['example.org'], version: 1 };

/** The whole app, which gives back what someone saves. */
async function open(
  settings: TestModeSettings,
  { admin = true, path = '/settings/email/test-mode', width = 1200 } = {},
) {
  await page.viewport(width, 900);
  const before = location.href;
  history.replaceState(null, '', `/auth${path}`);
  const saved: object[] = [];
  let now = settings;
  vi.spyOn(window, 'fetch').mockImplementation(async (url, init) => {
    const asked = String(url).replace('/auth/api', '');
    if (asked === '/session') {
      const user = {
        ...{ id: 'a', name: 'Ada Bakker', email: 'ada@example.com', role: 'Team', admin },
        permissions: {},
      };
      return Response.json({ mode: null, user, canEmail: true, testMode: now.isOn });
    }
    if (asked === '/test-mode' && init?.method === 'PUT') {
      const body = JSON.parse(String(init.body));
      saved.push(body);
      now = { ...now, isOn: body.isOn, version: now.version + 1 };
      return Response.json({});
    }
    return Response.json(asked === '/test-mode' ? now : []);
  });
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  onTestFinished(() => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
    history.replaceState(null, '', before);
  });
  root.render(
    <LanguageProvider>
      <BrowserRouter basename="/auth">
        <App />
      </BrowserRouter>
    </LanguageProvider>,
  );
  return saved;
}

const bar = page.getByRole('complementary', { name: 'Test mode' });
const dialog = page.getByRole('dialog');
const change = (name: string) => page.getByRole('button', { name: new RegExp(`${name}$`) }).first();

test('turning it on starts with your own address, and shows the bar', async () => {
  const saved = await open(off);
  await change('Test mode').click();
  await expect.element(dialog.getByRole('textbox').first()).toHaveValue('ada@example.com');
  await expect.element(bar).not.toBeInTheDocument();
  await dialog.getByRole('button', { name: 'Turn on' }).click();
  await expect.element(bar).toBeVisible();
  expect(saved).toEqual([
    { isOn: true, addresses: 'ada@example.com', sendsData: false, version: 0 },
  ]);
});

test('a wrong address is marked, and nothing is saved', async () => {
  const saved = await open(on);
  await change('Allowed addresses').click();
  await dialog.getByRole('textbox').first().fill('ada');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect.element(dialog.getByText(/^Fill in an email address or a domain/)).toBeVisible();
  expect(saved).toEqual([]);
});

test('turning it off pauses what is live first, unless someone chooses otherwise', async () => {
  const saved = await open({ ...on, running: { campaigns: 2, broadcasts: 1 } });
  await change('Test mode').click();
  await expect.element(dialog.getByText(/^Live campaigns: 2\./)).toBeVisible();
  await expect.element(dialog.getByRole('checkbox')).toBeChecked();
  await dialog.getByRole('button', { name: 'Turn off' }).click();
  await expect.element(bar).not.toBeInTheDocument();
  expect(saved).toMatchObject([{ isOn: false, addresses: 'example.org', pause: true }]);
});

test('what is in .env can only be read', async () => {
  await open({ ...on, inEnv: true });
  await expect.element(page.getByText('example.org')).toBeVisible();
  await expect.element(page.getByText('TEST_MODE', { exact: true })).toBeVisible();
  expect(change('Allowed addresses').elements()).toHaveLength(0);
});

test('everyone sees the bar on a phone too, and only an administrator gets the link', async () => {
  await open(on, { admin: false, path: '/settings/account', width: 375 });
  await expect.element(bar).toBeVisible();
  expect(bar.getByRole('link').elements()).toHaveLength(0);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
});
