import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { expect, onTestFinished, test, vi } from 'vitest';
import { page, type Locator } from 'vitest/browser';

import { LanguageProvider } from '@vocator/ui-kit';

import '../style.css';
import { App } from '../app.tsx';
import { movedSettings } from './settings-pages.tsx';

const general = { value: '', version: 0, inEnv: false };
const answers: Record<string, unknown> = {
  '/plugins': [],
  '/users': [{ id: 'a' }, { id: 'b' }],
  '/users/roles': [],
  '/users/requests': [],
  '/commands': [],
  '/server': {
    ...{ version: '1.2.3', startedAt: '2026-01-05T10:00:00Z' },
    commands: { all: 4, never: ['email:send'], failed: ['segment:update'] },
    database: { version: '18.1', size: 1_840_000_000 },
    applyEnv: 'docker compose up --detach',
    env: [
      { name: 'SECRET', secret: true, value: null, page: null },
      { name: 'PLUGIN_KEY', secret: true, value: null, page: null },
      { name: 'MAIL_OPENS', secret: false, value: 'totals', page: 'email/defaults' },
      { name: 'TIME_ZONE', secret: false, value: 'Asia/Tokyo', page: 'general' },
    ],
  },
  '/general': {
    ...{ timeZone: { ...general, value: 'UTC' }, country: general, formWebsites: general },
    ...{ allowedHosts: general, unsubscribeLine: general, countries: [] },
    showDot: { ...general, value: 'true' },
  },
};

const shop = {
  ...{ id: 'webshop', packageName: 'webshop', title: 'Webshop', titles: {}, version: '1.0.0' },
  ...{ permissions: ['webshop.settings'], blocks: [], fieldTypes: [], style: null },
  menu: { category: 'plugins', items: [] },
  ...{ activity: [], questions: [], campaignSteps: [], campaignStarts: [], spamChecks: [] },
  ...{ contactEvents: [], contactActions: [], formActions: [], exportFormats: [], themes: [] },
  ...{ mergeSources: [], comparisons: [], rules: [], importSources: [], description: '' },
  quickActions: [],
  screen: `data:text/javascript,${encodeURIComponent(
    "export const parts = { shop: { Part: () => 'The shop' }, taxes: { Part: () => 'All taxes' } }",
  )}`,
  parts: [
    { place: 'settings.page', key: 'shop', title: 'Shop', titles: {} },
    { place: 'settings.page', key: 'taxes', title: 'Taxes', titles: {} },
  ].map((part, index) => ({ ...part, ...(index && { permission: 'webshop.settings' }) })),
};

/** The whole app, at an address that people may still have in a bookmark. */
async function open(
  path: string,
  { width = 1200, admin = true, permissions = [] as string[] } = {},
) {
  await page.viewport(width, 900);
  const before = location.href;
  history.replaceState(null, '', `/auth${path}`);
  vi.spyOn(window, 'fetch').mockImplementation(async (url) => {
    const asked = String(url).replace('/auth/api', '');
    if (asked === '/session') {
      const user = {
        ...{ id: 'a', name: 'Noor Bakker', email: 'noor@a.example', role: 'Team', admin },
        permissions: Object.fromEntries(permissions.map((key) => [key, 'all'])),
      };
      return Response.json({ mode: null, user, settingUp: null, canEmail: true });
    }
    return asked in answers
      ? Response.json(answers[asked])
      : Response.json({ error: 'Not here' }, { status: 500 });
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
}

const menu = page.getByRole('navigation', { name: 'Settings' });
const tabs = page.getByRole('navigation', { name: /^Parts of/ });
const content = () => document.querySelector('main')?.textContent;
const currentIn = (nav: Locator) =>
  nav.elements().flatMap((element) => [...element.querySelectorAll('a[aria-current=page]')]);
const address = () => (location.pathname + location.search + location.hash).replace('/auth', '');

test.each(Object.entries(movedSettings))('the old address of %s goes to %s', async (from, to) => {
  await open(`/settings/${from}?request=1#here`);
  await expect.poll(address).toBe(`/settings/${to}?request=1#here`);
  await expect.element(page.getByText('This page does not exist')).not.toBeInTheDocument();
  await expect.poll(() => currentIn(menu)).toHaveLength(1);
  await expect.poll(() => currentIn(tabs)).toHaveLength(1);
});

test('the old address of one role goes to that role', async () => {
  await open('/settings/roles/one');
  await expect.poll(address).toBe('/settings/users/roles/one');
});

test('an administrator has 12 pages, and the tabs of a page are links', async () => {
  await open('/settings/server');
  await expect.element(page.getByText('2 of 4')).toBeVisible();
  await expect.element(menu.getByRole('link', { name: 'Server' })).toBeVisible();
  expect(menu.getByRole('link').elements()).toHaveLength(12);
  await expect.poll(() => document.title).toBe('Status | Server | Vocator');
  await tabs.getByRole('link', { name: 'Network' }).click();
  await expect.poll(address).toBe('/settings/server/network');
  // A screen reader hears where it is now.
  await expect
    .element(page.getByRole('status').filter({ hasText: /^Network \| Server$/ }))
    .toBeInTheDocument();
  await expect
    .element(menu.getByRole('link', { name: 'Server' }))
    .toHaveAttribute('aria-current', 'page');
});

test('the Server page says what needs a look, and shows no secret', async () => {
  await open('/settings/server');
  await expect.element(page.getByText('segment:update failed. And 1 more.')).toBeVisible();
  await expect.element(page.getByText('1.8 GB')).toBeVisible();
  await expect.element(page.getByText('docker compose up --detach')).toBeVisible();
  const row = (name: string) => page.getByRole('row').filter({ hasText: name });
  await expect.element(row('SECRET').getByText('Set, but never shown')).toBeVisible();
  await expect.element(row('PLUGIN_KEY').getByText('Set, but never shown')).toBeVisible();
  await expect.element(row('MAIL_OPENS').getByText('totals')).toBeVisible();
  await expect.element(row('TIME_ZONE').getByRole('link', { name: 'General' })).toBeVisible();
  await row('MAIL_OPENS').getByRole('link', { name: 'Email, Defaults' }).click();
  await expect.poll(address).toBe('/settings/email/defaults');
});

test('without being an administrator, Server starts with the commands', async () => {
  await open('/settings/server', { admin: false, permissions: ['general.view'] });
  await expect.poll(address).toBe('/settings/server/commands');
});

test('the settings of a plugin are under From plugins, with a tab for each page', async () => {
  answers['/plugins'] = [shop];
  onTestFinished(() => void (answers['/plugins'] = []));
  await open('/settings/plugins');
  await menu.getByRole('link', { name: 'Webshop' }).click();
  await expect.poll(content).toContain('The shop');
  await expect.element(page.getByRole('heading', { name: 'Webshop', level: 1 })).toBeVisible();
  // Not Plugins as well, although its address starts the same.
  expect(currentIn(menu).map((link) => link.textContent)).toEqual(['Webshop']);
  await tabs.getByRole('link', { name: 'Taxes' }).click();
  await expect.poll(content).toContain('All taxes');
  expect(address()).toBe('/settings/plugins/webshop/taxes');
  await expect.poll(() => document.title).toBe('Taxes | Webshop | Vocator');
});

test('a page of a plugin without a permission is only for administrators', async () => {
  answers['/plugins'] = [shop];
  onTestFinished(() => void (answers['/plugins'] = []));
  await open('/settings/plugins/webshop', { admin: false, permissions: ['webshop.settings'] });
  await expect.poll(content).toContain('All taxes');
  expect(content()).not.toContain('The shop');
});

test('someone only sees the pages and the tabs that they may open', async () => {
  await open('/settings/contacts', { admin: false, permissions: ['duplicates.view'] });
  await expect.poll(address).toBe('/settings/contacts/duplicate-rules');
  await expect.element(page.getByRole('heading', { name: 'Contacts', level: 1 })).toBeVisible();
  expect(menu.getByRole('link').elements()).toHaveLength(2);
  // One tab is no choice.
  expect(tabs.elements()).toHaveLength(0);
});

test('the general settings are also there for someone who may not see email', async () => {
  await open('/settings/email', { admin: false, permissions: ['general.view'] });
  await expect.poll(address).toBe('/settings/email/defaults');
  await expect.element(page.getByText('Text with the link')).toBeVisible();
  // They may only look.
  expect(page.getByRole('button', { name: /^Edit/ }).elements()).toHaveLength(0);
  expect(page.getByText('Limits').elements()).toHaveLength(0);
});

test('a phone has a page with all settings, and an arrow back to it', async () => {
  await open('/settings', { width: 390 });
  await expect.element(page.getByRole('link', { name: 'Users and roles 2 people' })).toBeVisible();
  await page.getByRole('link', { name: 'General' }).click();
  await expect.poll(address).toBe('/settings/general');
  await page.getByRole('link', { name: 'Back' }).click();
  await expect.element(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  // The menu at the bottom has one item for all of them.
  await page.getByRole('button', { name: 'Menu' }).click();
  const all = page.getByRole('dialog');
  await expect.element(all.getByRole('link', { name: 'Settings' })).toBeVisible();
  expect(all.getByRole('link', { name: 'General' }).elements()).toHaveLength(0);
});

test('without any settings, a phone goes to your account', async () => {
  await open('/settings', { width: 390, admin: false });
  await expect.poll(address).toBe('/settings/account');
});
