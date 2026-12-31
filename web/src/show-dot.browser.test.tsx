import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { expect, onTestFinished, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { LanguageProvider } from '@vocator/ui-kit';

import { App } from './app.tsx';
import { LoginApp } from './login/app.tsx';
import './style.css';

const answers: Record<string, unknown> = {
  '/plugins': [],
  '/users': [],
  '/contacts/about': { owners: [], tags: [], fields: [], maySeeSensitive: true, columns: null },
  '/contacts/search': { contacts: [], total: 0, pageSize: 50 },
  '/contacts/bulk': [],
  '/scores': { scores: [] },
  '/files': { files: [], total: 0, publicUrl: 'https://vocator.example.com' },
  '/pages': { pages: [], publicUrl: 'https://vocator.example.com' },
  '/security/apps': [],
  '/general': {
    ...{ timeZone: { value: 'UTC', version: 0, inEnv: false }, countries: [] },
    country: { value: '', version: 0, inEnv: false },
  },
};
const missing = /^\/(contacts|segments|categories)\/gone$/;
const step = { done: false, optional: false, skipped: false };

async function open(
  path: string,
  {
    app = <App />,
    session = {},
    width = 1200,
    height = 900,
    more = {} as Record<string, unknown>,
    bare = false,
  } = {},
) {
  await page.viewport(width, height);
  const before = location.href;
  history.replaceState(null, '', path);
  const sent = vi.fn<(path: string, body: unknown) => void>();
  const dot = { showDot: true, dotForEveryone: true, ...session };
  vi.spyOn(window, 'fetch').mockImplementation(async (url, init) => {
    const asked = String(url).replace('/auth/api', '').replace(/\?.*/, '');
    if (init?.method === 'PUT') {
      const body = JSON.parse(String(init.body));
      sent(asked, body);
      Object.assign(dot, body);
      return Response.json({});
    }
    if (asked === '/session') {
      const user = { id: 'a', name: 'Noor Bakker', email: 'noor@a.example', role: 'Team' };
      const person = { ...user, admin: true, permissions: {} };
      return Response.json({ mode: null, user: person, settingUp: null, canEmail: true, ...dot });
    }
    if (missing.test(asked)) {
      return Response.json({ error: 'Not here' }, { status: 404 });
    }
    return Response.json({ ...more, ...answers }[asked] ?? []);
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
      <BrowserRouter basename={path.startsWith('/auth') && !bare ? '/auth' : undefined}>
        {app}
      </BrowserRouter>
    </LanguageProvider>,
  );
  return sent;
}

/** The drawings of Dot that someone sees now. */
const dots = () =>
  [...document.querySelectorAll('svg[viewBox="0 0 220 200"]')].filter(
    (dot) => dot.getBoundingClientRect().width > 0,
  );
const title = (name: string | RegExp, level = 2) => page.getByRole('heading', { name, level });

const lists = [
  ['/contacts', 'No contacts yet'],
  ['/segments', 'No segments yet'],
  ['/contacts/scores', 'No scores yet'],
  ['/campaigns', 'No campaigns yet'],
  ['/emails', 'No emails yet'],
  ['/patterns', 'No patterns yet'],
  ['/forms', 'No forms yet'],
  ['/pages', 'No landing pages yet'],
  ['/categories', 'No categories yet'],
  ['/library', 'No files yet'],
] as const;

test.each(lists)('Dot is in the empty list at %s, unless that is off', async (path, name) => {
  await open(`/auth${path}`);
  await expect.element(title(name)).toBeVisible();
  expect(dots()).toHaveLength(1);
  // It is only a drawing.
  expect(dots()[0]).toHaveAttribute('aria-hidden', 'true');
});

test.each([{ showDot: false }, { dotForEveryone: false }])(
  'an empty list and a deleted segment have an icon with %o',
  async (session) => {
    await open('/auth/segments', { session });
    await expect.element(title('No segments yet')).toBeVisible();
    expect(dots()).toHaveLength(0);
    expect(title('No segments yet').element().parentElement?.querySelector('svg')).not.toBeNull();
  },
);

test.each(['/contacts/gone', '/segments/gone', '/categories/gone', '/contacts/scores/gone'])(
  'Dot looks for what is deleted at %s',
  async (path) => {
    await open(`/auth${path}`);
    await expect.element(page.getByRole('heading', { level: 2 })).toBeVisible();
    expect(dots()).toHaveLength(1);
  },
);

test('a search without a result has no Dot', async () => {
  const counts = { people: 3, withEmail: 3, withPhone: 0 };
  const segment = { id: 'one', name: 'Open day', description: '', ...counts, updatedAt: null };
  await open('/auth/segments', { more: { '/segments': [segment] } });
  await page.getByRole('searchbox').fill('nothing');
  await expect.element(title('No segments found')).toBeVisible();
  expect(dots()).toHaveLength(0);
});

test('someone turns Dot off for themselves', async () => {
  const sent = await open('/auth/settings/account');
  const own = page.getByRole('switch', { name: 'Show Dot' });
  await expect.element(own).toBeChecked();
  await own.click();
  await expect.element(own).not.toBeChecked();
  expect(sent).toHaveBeenCalledWith('/account/dot', { showDot: false });
});

test('the switch says that Dot is off for everyone', async () => {
  await open('/auth/settings/account', { session: { dotForEveryone: false } });
  const own = page.getByRole('switch', { name: 'Show Dot' });
  await expect.element(own).toBeDisabled();
  await expect.element(own).not.toBeChecked();
  await expect.element(own).toHaveAccessibleDescription(/^Dot is off for everyone/);
});

const setup = ['account', 'two-step', 'basics', 'email', 'website', 'colleagues', 'server'].map(
  (key) => ({ ...step, key }),
);
const first = { user: null, needsSetup: true, setup };
const openSetup = (options: Parameters<typeof open>[1]) =>
  open('/setup', { app: <LoginApp />, ...options });

test('Dot is in the first step of the setup, on a computer and on a phone', async () => {
  await openSetup({ session: first });
  await expect.element(title('Welcome to Vocator', 1)).toBeVisible();
  expect(dots()).toHaveLength(1);
  expect(dots()[0]?.closest('header')).not.toBeNull();
  await page.viewport(390, 800);
  expect(dots()).toHaveLength(1);
  expect(dots()[0]?.closest('main')).not.toBeNull();
});

test('Dot is in the last step of the setup, and not in the ones between', async () => {
  const ready = setup.map((step) => ({ ...step, done: step.key !== 'server' }));
  const app = <LoginApp />;
  const more = { '/setup/check': { publicUrl: location.origin, folder: null, added: [] } };
  await open('/auth/setup', { app, more, session: { setup: ready }, bare: true });
  await expect.element(title('Server check', 1)).toBeVisible();
  expect(dots()).toHaveLength(1);
  await page.getByRole('button', { name: /^Basics/ }).click();
  await expect.element(title('Basics', 1)).toBeVisible();
  expect(dots()).toHaveLength(0);
});

test('in a low window, Dot does not cover the steps of the setup', async () => {
  await openSetup({ session: first, height: 640 });
  await expect.element(title('Welcome to Vocator', 1)).toBeVisible();
  const steps = page.getByRole('navigation', { name: 'Steps of the setup' }).element();
  const [dot] = dots();
  expect(dot?.getBoundingClientRect().top).toBeGreaterThan(steps.getBoundingClientRect().bottom);
  expect(dot?.getBoundingClientRect().bottom).toBeLessThanOrEqual(640);
});

test('without Dot, the setup has no drawing', async () => {
  await openSetup({ session: { ...first, dotForEveryone: false } });
  await expect.element(title('Welcome to Vocator', 1)).toBeVisible();
  expect(dots()).toHaveLength(0);
});
