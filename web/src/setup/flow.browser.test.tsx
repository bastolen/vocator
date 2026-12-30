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
const step = (key: string, done: boolean, more?: Partial<SetupStep>): SetupStep => ({
  ...{ key, done, optional: false, skipped: false, ...more },
});
const colleagues = (state?: Partial<SetupStep>) =>
  step('colleagues', false, { optional: true, ...state });
const steps = (
  twoStep: boolean,
  basics: boolean,
  finished: boolean,
  more: SetupStep[],
): SetupStep[] => [
  step('account', true),
  step('two-step', twoStep),
  step('basics', basics),
  ...more,
  step('server', finished),
];

async function open({
  twoStep = true,
  width = 1280,
  basics = {},
  basicsDone = false,
  reopened = false,
  check = {},
  more = [],
  canEmail = true,
  answers = {},
}: {
  twoStep?: boolean;
  width?: number;
  basics?: object;
  basicsDone?: boolean;
  reopened?: boolean;
  check?: object;
  /** The steps after Basics. */
  more?: SetupStep[];
  canEmail?: boolean;
  /** What else the server says, by its path. */
  answers?: Record<string, unknown>;
} = {}) {
  await page.viewport(width, 800);
  const sent = vi.fn<(path: string, body: unknown) => void>();
  vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
    const path = new URL(String(input), location.href).pathname.replace('/auth/api', '');
    if (init?.body) {
      sent(path, JSON.parse(String(init.body)));
      return Response.json(answers[`POST ${path}`] ?? {});
    }
    if (path in answers) {
      return Response.json(answers[path]);
    }
    if (path === '/setup/check') {
      return Response.json({
        publicUrl: location.origin,
        address: '203.0.113.24',
        sender: { address: 'hello@example.com', service: { title: 'Mailjet' } },
        scheduled: 'docker compose exec -T app vocator ',
        folder: null,
        added: [],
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
          steps={steps(twoStep, basicsDone || reopened, reopened, more)}
          reopened={reopened}
          canEmail={canEmail}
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
  // In Safari, a click does not do that.
  (line.element() as HTMLElement).focus();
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

const administrator = { id: 'admin', name: 'Administrator', description: '', admin: true };
const me = { ...person, email: 'noor@example.com', roleId: 'admin', role: 'Administrator' };
const daan = {
  ...{ id: 'd', name: 'Daan Visser', email: 'daan@example.com', role: 'Marketing', roleId: 'm' },
  ...{ admin: false, active: true, invited: true },
};

test('a new Vocator suggests the role Marketing, and not the administrator', async () => {
  const { sent } = await open({
    basicsDone: true,
    more: [colleagues()],
    answers: {
      '/users': [me],
      '/users/roles': [administrator],
      'POST /users': { id: 'd', link: 'https://example.com/l', emailed: true },
    },
  });
  await expect.element(page.getByRole('heading', { name: 'Colleagues' })).toBeVisible();
  await expect.element(page.getByText(/^Contacts, segments, campaigns and content/)).toBeVisible();
  await page.getByRole('textbox', { name: 'Name' }).fill('Daan Visser');
  await page.getByRole('textbox', { name: 'Email' }).fill('daan@example.com');
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect.element(page.getByText('Invitation sent to daan@example.com')).toBeVisible();
  await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveValue('');
  expect(sent.mock.calls).toEqual([
    [
      '/users',
      {
        ...{ name: 'Daan Visser', email: 'daan@example.com', roleId: 'marketing', send: true },
        roleDescription: 'Contacts, segments, campaigns and content. No settings or users.',
      },
    ],
  ]);
});

test('without email there is a link to pass on, and who is invited is in the list', async () => {
  const { reload } = await open({
    basicsDone: true,
    width: 390,
    canEmail: false,
    more: [colleagues()],
    answers: {
      '/users': [me, daan],
      '/users/roles': [
        administrator,
        { ...administrator, id: 'm', name: 'Marketing', admin: false },
      ],
    },
  });
  await expect.element(page.getByText('Daan Visser')).toBeVisible();
  await expect.element(page.getByText('Invited', { exact: true })).toBeVisible();
  await expect
    .element(page.getByRole('button', { name: 'Copy the link for Daan Visser' }))
    .toBeVisible();
  await expect.element(page.getByText(/^This Vocator cannot send email yet/)).toBeVisible();
  expect(document.documentElement.scrollWidth).toBe(390);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect.element(page.getByRole('heading', { name: 'Server check' })).toHaveFocus();
  expect(reload).toHaveBeenCalledOnce();
});

test('someone can skip a step, and go back to it', async () => {
  const answers = { '/users': [me], '/users/roles': [administrator] };
  const { sent } = await open({ basicsDone: true, more: [colleagues()], answers });
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect.element(page.getByRole('heading', { name: 'Server check' })).toHaveFocus();
  expect(sent.mock.calls).toEqual([['/setup/skip', { step: 'colleagues' }]]);
  stop();

  const { reload } = await open({
    basicsDone: true,
    more: [colleagues({ skipped: true })],
    answers,
  });
  await expect.element(page.getByRole('heading', { name: 'Server check' })).toBeVisible();
  await page.getByRole('button', { name: /^Colleagues.*Skipped/ }).click();
  await expect.element(page.getByRole('heading', { name: 'Colleagues' })).toHaveFocus();
  expect(reload).toHaveBeenCalledOnce();
});

test('a step of a plugin that does not load can still be skipped', async () => {
  const booking = { optional: true, title: 'Booking system', titles: { nl: 'Reserveringen' } };
  const { sent } = await open({
    basicsDone: true,
    more: [step('booking:key', false, booking)],
    answers: { '/plugins': [{ id: 'booking', title: 'Booking', titles: {}, screen: '/no.js' }] },
  });
  await expect.element(page.getByRole('heading', { name: 'Booking system' })).toBeVisible();
  await expect.element(page.getByText('Booking could not be shown.')).toBeVisible();
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect.element(page.getByRole('heading', { name: 'Server check' })).toHaveFocus();
  expect(sent.mock.calls).toEqual([['/setup/skip', { step: 'booking:key' }]]);
});

test('the server check has the lines of plugins', async () => {
  const line = { id: 'booking:key', title: 'Booking system', titles: {}, text: 'The key works.' };
  await open({ basicsDone: true, check: { added: [{ ...line, fine: false }] } });
  await expect.element(page.getByText('The key works.')).toBeVisible();
  await expect.element(page.getByText('Look at this')).toBeVisible();
});

const smtpKind = { id: 'smtp', title: 'Mail server', description: 'With SMTP' };
const mailjetKind = {
  ...{ id: 'mailjet', title: 'Mailjet', description: 'With its API' },
  fields: [
    { key: 'apiKey', title: 'API key' },
    { key: 'secretKey', title: 'Secret key', secret: true },
  ],
};
const noMail = {
  ...{ kinds: [smtpKind, mailjetKind], services: [], senders: [], to: 'noor@example.com' },
  defaults: { version: 0 },
};
const email = (state?: Partial<SetupStep>) => step('email', false, { optional: true, ...state });
const website = (state?: Partial<SetupStep>) =>
  step('website', false, { optional: true, ...state });

test('the first mail service is saved with its sender, and then the setup goes on', async () => {
  const { sent } = await open({
    basicsDone: true,
    more: [email()],
    answers: { '/mail': noMail, 'POST /mail/services': { id: 'mailjet-1', to: noMail.to } },
  });
  await page.getByRole('radio', { name: /^Mailjet/ }).click();
  await page.getByLabelText('API key').fill('key');
  await page.getByLabelText('Secret key', { exact: true }).fill('hidden');
  await page.getByLabelText('Email address').fill('studio@example.com');
  // The name of the service is only useful with more than one.
  expect(page.getByLabelText(/^Name of the service/).elements()).toHaveLength(0);
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect.element(page.getByRole('heading', { name: 'Server check' })).toHaveFocus();
  await expect.element(page.getByText(/noor@example\.com/).first()).toBeVisible();
  expect(sent.mock.calls).toEqual([
    [
      '/mail/services',
      {
        ...{ kind: 'mailjet', name: '', typed: { apiKey: 'key', secretKey: 'hidden' } },
        sender: { name: '', address: 'studio@example.com' },
      },
    ],
  ]);
});

test('email from .env is only shown, with a button for a test email', async () => {
  const saved = {
    ...{ host: 'smtp.example.com', port: 587, security: 'starttls', user: 'noor' },
    ...{ hasPassword: true, local: false },
  };
  const { sent } = await open({
    basicsDone: true,
    more: [email()],
    answers: {
      '/mail': {
        ...noMail,
        services: [{ id: 'env', kind: 'smtp', name: '', inEnv: true, env: ['SMTP_URL'], saved }],
        senders: [
          { id: 'env', name: 'Noor', address: 'hi@example.com', service: 'env', inEnv: true },
        ],
        defaults: { marketing: 'env', service: 'env', version: 0 },
      },
      'POST /mail/senders/env/test': { to: noMail.to },
    },
  });
  await expect.element(page.getByText('Already set on the server')).toBeVisible();
  await expect.element(page.getByText(/SMTP_URL and MAIL_FROM/)).toBeVisible();
  await expect.element(page.getByText('Noor <hi@example.com>')).toBeVisible();
  expect(page.getByRole('textbox').elements()).toHaveLength(0);
  await page.getByRole('button', { name: 'Send a test email' }).click();
  await expect.element(page.getByText(/noor@example\.com/).first()).toBeVisible();
  expect(sent.mock.calls).toEqual([['/mail/senders/env/test', {}]]);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect.element(page.getByRole('heading', { name: 'Server check' })).toHaveFocus();
});

const noTracking = {
  ...{ on: { value: 'off', version: 0, inEnv: false }, script: 'https://vocator.test/t.js' },
  websites: { value: '', version: 0, inEnv: false },
};

test('website tracking needs a website, unless someone leaves it off', async () => {
  const { sent } = await open({
    basicsDone: true,
    more: [website()],
    answers: { '/tracking': noTracking },
  });
  const save = page.getByRole('button', { name: 'Save and continue' });
  await expect.element(page.getByText(/vocator\.test\/t\.js/)).toBeVisible();
  await save.click();
  await expect.element(page.getByLabelText('Website 1')).toHaveAttribute('aria-invalid', 'true');
  expect(sent).not.toHaveBeenCalled();
  await page.getByLabelText('Website 1').fill('example.com');
  await save.click();
  await expect.element(page.getByRole('heading', { name: 'Server check' })).toHaveFocus();
  expect(sent.mock.calls).toEqual([
    [
      '/tracking',
      { on: { value: 'on', version: 0 }, websites: { value: 'example.com', version: 0 } },
    ],
  ]);
});

test('websites from .env are only shown', async () => {
  const { sent } = await open({
    basicsDone: true,
    more: [website()],
    answers: {
      '/tracking': {
        ...noTracking,
        websites: { value: 'example.com', version: 0, inEnv: true },
      },
    },
  });
  await expect.element(page.getByText(/TRACKING_WEBSITES/)).toBeVisible();
  expect(page.getByRole('textbox').elements()).toHaveLength(0);
  await page.getByRole('switch', { name: 'Website tracking' }).click();
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect.element(page.getByRole('heading', { name: 'Server check' })).toHaveFocus();
  expect(sent.mock.calls).toEqual([['/tracking', { on: { value: 'off', version: 0 } }]]);
});
