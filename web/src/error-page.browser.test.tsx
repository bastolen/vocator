import { createRoot } from 'react-dom/client';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { LanguageProvider } from '@vocator/ui-kit';

import type { Json } from '../../server/src/testing-json.ts';
import { App } from './app.tsx';
import { CategoryToolsProvider } from './categories/tools.tsx';
import { CatchAll } from './error-screen.tsx';
import { LoginApp } from './login/app.tsx';
import './style.css';

// What breaks in a test. Everything else is what people get.
const broken = vi.hoisted(() => ({ parts: new Set<string>() }));
const breaks = vi.hoisted(() => (name: string, instead: string) => () => {
  if (broken.parts.has(name)) {
    throw new Error(`The ${name} broke`);
  }
  return instead;
});
vi.mock('./contacts/contacts-page.tsx', () => ({
  ContactsPage: breaks('contacts', 'All contacts'),
}));
vi.mock('./segments/segments-page.tsx', async () => {
  const { useOpenOver } = await import('./over.ts');
  return {
    SegmentsPage() {
      const open = useOpenOver();
      return (
        <button type="button" onClick={() => void open('/segments/new')}>
          New segment
        </button>
      );
    },
  };
});
vi.mock('./segments/new-segment.tsx', () => ({ NewSegment: breaks('dialog', 'A dialog') }));
vi.mock('./emails/email-page.tsx', () => ({ EmailPage: breaks('editor', 'An editor') }));
vi.mock('./use-menu.ts', async (original) => {
  const actual: object = await original();
  const { useMenu } = actual as { useMenu: (...all: unknown[]) => unknown };
  return {
    ...actual,
    useMenu(...all: unknown[]) {
      breaks('menu', '')();
      return useMenu(...all);
    },
  };
});
vi.mock('./login/login.tsx', () => ({
  Login: breaks('login', 'Sign in'),
  ForgotPassword: () => null,
}));
vi.mock('./setup/flow.tsx', () => ({
  FirstAccount: breaks('setup', 'The first account'),
  SetupFlow: () => null,
}));

const plugin = {
  ...{ id: 'courses', title: 'Courses', titles: {}, error: null, style: null, permissions: [] },
  ...{
    parts: [],
    blocks: [],
    questions: [],
    campaignSteps: [],
    campaignStarts: [],
    fieldTypes: [],
  },
  ...{ quickActions: [], binKinds: [], comparisons: [], contactActions: [], contactEvents: [] },
  ...{
    importSources: [],
    spamChecks: [],
    formActions: [],
    exportFormats: [],
    menu: { category: 'plugins', items: [{ path: '', title: 'Courses', titles: {} }] },
  },
  screen: `data:text/javascript,${encodeURIComponent('export default () => { throw new Error("The course broke"); }')}`,
};
const user = {
  ...{ id: 'u', name: 'Noor Bakker', email: 'noor@example.com', roleId: 'r', role: 'Admin' },
  ...{ admin: true, permissions: {} },
};

let stop = () => {};
beforeEach(() => {
  broken.parts.clear();
  localStorage.clear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  stop();
  // The next file can get the same browser, and should not be in Dutch.
  localStorage.clear();
  vi.restoreAllMocks();
});

const answer = (json: unknown, status = 200) => Response.json(json, { status });

/** Opens an address with the same around it as in main.tsx. */
async function open(
  at: string,
  {
    session = { user },
    crashes = () => answer({ code: 'K7Q4-M2XD' }),
    answers = {},
    login = false,
    width = 1280,
  }: {
    session?: object;
    crashes?: () => Response | Promise<Response>;
    answers?: Record<string, () => Response | Promise<Response>>;
    login?: boolean;
    width?: number;
  } = {},
) {
  await page.viewport(width, 800);
  const reports: Json[] = [];
  vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
    const path = new URL(String(input), location.href).pathname.replace('/auth/api', '');
    if (path === '/crashes') {
      reports.push(JSON.parse(String(init?.body)));
      return crashes();
    }
    if (path === '/dashboard') {
      return answer({ columns: [], others: [], bar: true });
    }
    const own = answers[path];
    if (own) {
      return own();
    }
    return answer(path === '/session' ? session : path === '/plugins' ? [plugin] : []);
  });
  const app = login ? (
    <LoginApp />
  ) : (
    <CategoryToolsProvider>
      <App />
    </CategoryToolsProvider>
  );
  const router = createMemoryRouter([{ path: '*', element: <CatchAll>{app}</CatchAll> }], {
    initialEntries: [at],
  });
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place, { onCaughtError() {}, onUncaughtError() {} });
  root.render(
    <CatchAll>
      <LanguageProvider>
        <RouterProvider router={router} />
      </LanguageProvider>
    </CatchAll>,
  );
  stop = () => {
    root.unmount();
    place.remove();
  };
  return { reports, router };
}

const title = (name: string | RegExp) => page.getByRole('heading', { level: 1, name });
const button = (name: string) => page.getByRole('button', { name });
const menu = () => page.getByRole('navigation').elements().length > 0;
const dot = () => document.querySelectorAll('[data-error-page] svg[viewBox="0 0 220 200"]').length;

test('a screen that crashes leaves the menu, and says what to do', async () => {
  broken.parts.add('contacts');
  const { reports, router } = await open('/contacts?q=Lotte');
  await expect.element(title('This screen stopped working')).toHaveFocus();
  expect(menu()).toBe(true);
  expect(dot()).toBe(1);
  expect(document.title).toBe('This screen stopped working | Vocator');
  await expect.element(button('Try again')).toBeVisible();
  await expect
    .poll(() => document.body.innerText)
    .toContain('Give an administrator this code: K7Q4-M2XD. It is in the log');
  expect(reports).toHaveLength(1);
  expect(reports[0].error).toMatch(/^Error: The contacts broke/);
  expect(reports[0].screen).not.toContain('?');

  // Another screen works, and so does this one once it is repaired.
  await page.getByRole('link', { name: 'Go to the dashboard' }).click();
  await expect.poll(() => router.state.location.pathname).toBe('/');
  await expect.element(title('This screen stopped working')).not.toBeInTheDocument();
  broken.parts.clear();
  await router.navigate('/contacts');
  await expect.element(page.getByText('All contacts')).toBeVisible();
});

test('the title of a crash gets the focus, also when someone comes from another screen', async () => {
  broken.parts.add('contacts');
  const { router, reports } = await open('/segments');
  await expect.element(button('New segment')).toBeVisible();
  await router.navigate('/contacts');
  await expect.element(title('This screen stopped working')).toHaveFocus();
  expect(reports).toHaveLength(1);
});

test('without an answer there is no code, and the rest is there', async () => {
  broken.parts.add('contacts');
  const crashes = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')));
  await open('/contacts', { crashes });
  await expect.element(button('Try again')).toBeVisible();
  await expect.poll(() => crashes.mock.calls.length).toBe(1);
  expect(document.body.innerText).not.toContain('administrator');
});

test('the screen of a plugin says which one it is', async () => {
  await open('/plugins/courses');
  await expect.element(title(/Courses.? stopped working/)).toHaveFocus();
  await expect.element(page.getByText(/ask the maker of this plugin/)).toBeVisible();
  expect(menu()).toBe(true);
});

test('a dialog over a page', async () => {
  broken.parts.add('dialog');
  await open('/segments');
  await button('New segment').click();
  await expect.element(title('This screen stopped working')).toHaveFocus();
  expect(menu()).toBe(true);
});

test('an editor says first what happened to the work, without Dot', async () => {
  broken.parts.add('editor');
  await open('/emails/one');
  await expect.element(title('This screen stopped working')).toHaveFocus();
  await expect
    .element(page.getByText('Vocator saves an email while you work on it.'))
    .toBeVisible();
  await expect.element(page.getByText('Your newest changes may be gone.')).toBeVisible();
  await expect.element(button('Open the email again')).toBeVisible();
  expect(dot()).toBe(0);
});

test('someone who can only read an email loses nothing', async () => {
  broken.parts.add('editor');
  const reader = { ...user, admin: false, permissions: { 'emails.view': 'all' } };
  await open('/emails/one', { session: { user: reader } });
  await expect.element(button('Try again')).toBeVisible();
  expect(document.body.innerText).not.toContain('newest changes');
});

test.for([
  { part: 'menu', at: '/contacts', options: {} },
  { part: 'login', at: '/auth/login', options: { login: true, session: {} } },
  {
    ...{ part: 'setup', at: '/setup' },
    options: { login: true, session: { needsSetup: true, setup: [] } },
  },
])('everything crashes, by the $part', async ({ part, at, options }) => {
  broken.parts.add(part);
  await open(at, { ...options, ...(part !== 'menu' && { crashes: () => answer({}, 401) }) });
  await expect.element(title('Vocator stopped working')).toHaveFocus();
  await expect.element(button('Load again')).toBeVisible();
  expect(menu()).toBe(false);
  expect(dot()).toBe(1);
  await expect.poll(() => document.body.innerText.includes('K7Q4-M2XD')).toBe(part === 'menu');
});

test('everything crashes before there is a language or a router', async () => {
  localStorage.setItem('vocator-language', 'nl');
  const Broken = () => breaks('all', '')();
  broken.parts.add('all');
  vi.spyOn(window, 'fetch').mockResolvedValue(answer({}, 401));
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place, { onCaughtError() {} });
  root.render(
    <CatchAll>
      <Broken />
    </CatchAll>,
  );
  stop = () => {
    root.unmount();
    place.remove();
  };
  await expect.element(title('Vocator werkt even niet')).toHaveFocus();
  expect(document.documentElement.lang).toBe('nl');
});

test('one page for what is not there and for what someone may not open', async () => {
  const session = { user: { ...user, admin: false } };
  const texts: string[] = [];
  for (const at of ['/nothing', '/contacts', '/settings/plugins/nothing']) {
    await open(at, { session });
    await expect.element(title('This page is not here')).toBeVisible();
    expect(dot()).toBe(1);
    texts.push(document.querySelector<HTMLElement>('[data-error-page]')?.innerText ?? '');
    stop();
  }
  expect(new Set(texts).size).toBe(1);
  stop = () => {};
});

test.for([502, 503, 504, 'gone'] as const)('Vocator does not answer: %s', async (how) => {
  let isAway = true;
  const wait = Promise.withResolvers<void>();
  const answers = {
    '/session': async function () {
      if (!isAway) {
        await wait.promise;
        return answer({ user });
      }
      if (how === 'gone') {
        throw new TypeError('Failed to fetch');
      }
      return new Response('<h1>Bad Gateway</h1>', { status: how });
    },
  };
  await open('/segments', { answers });
  await expect.element(title('Vocator cannot be reached')).toHaveFocus();
  expect(document.body.innerText).not.toMatch(/gateway|fetch/i);
  isAway = false;
  await userEvent.tab();
  await userEvent.keyboard('{Enter}');
  // It stays while it tries again, so the keyboard keeps its place.
  await expect.element(button('Try again')).toHaveFocus();
  wait.resolve();
  await expect.element(button('New segment')).toBeVisible();
});

test('fits on a phone, with the buttons below each other', async () => {
  localStorage.setItem('vocator-language', 'nl');
  broken.parts.add('contacts');
  await open('/contacts', { width: 320 });
  await expect.element(button('Opnieuw proberen')).toBeVisible();
  const [first, second] = [
    button('Opnieuw proberen').element().getBoundingClientRect(),
    page.getByRole('link', { name: 'Naar het dashboard' }).element().getBoundingClientRect(),
  ];
  expect(second.top).toBeGreaterThanOrEqual(first.bottom);
  expect(second.width).toBe(first.width);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);
});
