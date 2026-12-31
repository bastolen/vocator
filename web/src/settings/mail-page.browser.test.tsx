import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider, Toasts } from '@vocator/ui-kit';

import '../style.css';
import type { Json } from '../../../server/src/testing-json.ts';
import { MailDefaultsPage } from './mail-defaults-page.tsx';
import { MailPage } from './mail-page.tsx';
import { NewSenderPage, SenderPage } from './mail-sender-page.tsx';
import { NewServicePage, ServicePage } from './mail-service-page.tsx';

let stop = () => {};
afterEach(() => stop());

const address = 'https://vocator.example/webhooks/mail/example/secret';
const reports = { canTurnOn: false, address, turnedOnAt: null, heardAt: null, isSilent: false };
const kinds = [
  {
    ...{ id: 'example', title: 'Example', description: 'With a key' },
    fields: [{ key: 'key', title: 'Key' }],
  },
  { id: 'smtp', title: 'SMTP', description: 'Any mail server' },
];
const example = {
  ...{ id: 'example', kind: 'example', name: '', version: 1, inEnv: false },
  ...{ broken: false, gone: false, saved: { key: 'abc' }, env: [] },
};
const news = {
  ...{ id: 'news', name: 'News', address: 'news@a.example', service: 'example' },
  ...{ version: 1, inEnv: false, emails: 0, domain: null },
};
const shop = { ...news, id: 'shop', name: 'Shop', address: 'shop@a.example' };

function open(
  path = '',
  { change = {}, may = true, answer = () => Response.json({}) } = {} as {
    change?: object;
    may?: boolean;
    answer?: () => Response;
  },
) {
  const asked: [string, string, Json][] = [];
  vi.spyOn(window, 'fetch').mockImplementation(async (url, init) => {
    const place = String(url).replace('/auth/api/mail', '');
    if (init?.method && init.method !== 'GET') {
      asked.push([init.method, place, init.body ? JSON.parse(String(init.body)) : undefined]);
      return answer();
    }
    if (place.startsWith('/domain')) {
      return Response.json({ check: null });
    }
    return Response.json({
      ...{ kinds, services: [example], senders: [news], canMoveEnvSender: false },
      defaults: { marketing: 'news', service: 'news', version: 0 },
      to: 'a@example.com',
      pace: { perSecond: 10, version: 0, inEnv: false },
      limit: { emails: 0, days: 7, version: 0, inEnv: false },
      following: {
        ...{ opens: 'totals', clicks: 'on', versions: { opens: 0, clicks: 0 } },
        inEnv: { opens: false, clicks: false },
      },
      ...change,
    });
  });
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  const reloadSession = () => {};
  const base = '/settings/email';
  root.render(
    <LanguageProvider>
      <UserContext
        value={
          {
            ...{ id: 'u', admin: false },
            may: (key: string) => may && !key.startsWith('general.'),
          } as unknown as CurrentUser
        }
      >
        <MemoryRouter initialEntries={[`${base}${path}`]}>
          <Routes>
            <Route path={base} element={<MailPage {...{ reloadSession }} />} />
            <Route path={`${base}/defaults`} element={<MailDefaultsPage />} />
            <Route
              path={`${base}/services/new`}
              element={<NewServicePage {...{ reloadSession }} />}
            />
            <Route path={`${base}/services/:id`} element={<ServicePage {...{ reloadSession }} />} />
            <Route
              path={`${base}/senders/new`}
              element={<NewSenderPage {...{ reloadSession }} />}
            />
            <Route path={`${base}/senders/:id`} element={<SenderPage {...{ reloadSession }} />} />
          </Routes>
          <Toasts />
        </MemoryRouter>
      </UserContext>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
  return asked;
}
const openService = (change: object, answer?: () => Response) =>
  open('/services/example', { change: { services: [{ ...example, ...change }] }, answer });
const button = (name: string) => page.getByRole('button', { name, exact: true });
const link = (name: string | RegExp) => page.getByRole('link', { name });
const turnOn = () => button('Turn on reports');

test('says what to set up at the service, and when it told something', async () => {
  openService({ reports: { ...reports, steps: ['Make a topic', 'Subscribe the address'] } });
  await expect.element(page.getByText('No report came in yet.')).toBeVisible();
  await expect.element(page.getByText('Subscribe the address')).toBeVisible();
  await expect.element(page.getByText(address)).toBeVisible();
  expect(turnOn().elements()).toHaveLength(0);
  stop();
  openService({ reports: { ...reports, address: null, heardAt: '2027-01-12T10:00:00.000Z' } });
  await expect
    .element(page.getByText(/^The last report came in on January 12, 2027/))
    .toBeVisible();
  expect(page.getByText('Address for reports').elements()).toHaveLength(0);
});

test('turns the reports on with one button, and says why that does not work', async () => {
  const taken = () => Response.json({ error: 'Taken', code: 'reports-taken' }, { status: 409 });
  const asked = openService({ reports: { ...reports, canTurnOn: true } }, taken);
  await turnOn().click();
  await expect
    .element(page.getByText(/already sends its reports to another address/))
    .toBeVisible();
  expect(asked.map(([, path]) => path)).toEqual(['/services/example/reports']);
  // The address is there too, for who sets it up by hand.
  await expect.element(page.getByText(address)).toBeVisible();
  await expect.element(button('Copy')).toBeVisible();
  stop();
  openService({ reports: { ...reports, canTurnOn: true } });
  await turnOn().click();
  await expect.element(page.getByText('Reports are turned on')).toBeVisible();
});

test('says it when the service cannot reach Vocator, or never tells anything', async () => {
  openService({ reports: { ...reports, canTurnOn: true, address: 'http://localhost:4000/web' } });
  await expect.element(page.getByText(/cannot reach this Vocator/)).toBeVisible();
  expect(turnOn().elements()).toHaveLength(0);
  await expect.element(page.getByText('http://localhost:4000/web')).toBeVisible();
  stop();
  openService({});
  await expect.element(page.getByText(/^With this service, Vocator only knows/)).toBeVisible();
});

test('warns when nothing came in about many emails, with what can be wrong', async () => {
  const turnedOnAt = '2027-01-12T10:00:00.000Z';
  openService({ reports: { ...reports, canTurnOn: true, turnedOnAt, isSilent: true } });
  await expect.element(page.getByText('This service tells Vocator nothing')).toBeVisible();
  expect(page.getByRole('listitem').elements().length).toBeGreaterThanOrEqual(3);
  await expect
    .element(link('Find out what is wrong'))
    .toHaveAttribute('href', expect.stringContaining('/use/connect-mail-service/'));
  await expect.element(page.getByText(/before Vocator could hear about opens/)).toBeVisible();
  await expect.element(button('Turn on again')).toBeVisible();
});

test('the first time, one form sets up a mail service and its sender', async () => {
  const answer = () => Response.json({ id: 'new', to: 'a@example.com' });
  const asked = open('', {
    change: { services: [], senders: [], defaults: { version: 0 } },
    answer,
  });
  await expect.element(page.getByText('Vocator cannot send email yet.')).toBeVisible();
  await page.getByLabelText('Key').fill('abc');
  await page.getByLabelText('Email address').fill('news@a.example');
  await button('Save').click();
  await expect
    .poll(() => asked)
    .toEqual([
      [
        ...['POST', '/services'],
        {
          ...{ kind: 'example', name: '', typed: { key: 'abc' } },
          sender: { name: '', address: 'news@a.example' },
        },
      ],
    ]);
});

test('shows the senders and services, what is wrong, and who is the default', async () => {
  const broken = { ...example, id: 'second', name: 'Second', broken: true, saved: undefined };
  const change = {
    services: [example, broken],
    senders: [
      { ...news, domain: 'wrong' },
      { ...shop, service: 'second' },
    ],
  };
  open('', { change });
  await expect.element(page.getByText('Some senders cannot send email.')).toBeVisible();
  await expect
    .element(link(/^News.*through Example.*Default for all emails.*Domain not right/))
    .toBeVisible();
  await expect.element(link(/^Shop.*through Second.*Does not work/)).toBeVisible();
  await expect.element(link(/^Second.*1 sender.*Does not work/)).toBeVisible();
});

test('chooses the default senders one by one, when there is something to choose', async () => {
  const asked = open('/defaults', { change: { senders: [news, shop] } });
  await button('Edit For marketing emails').click();
  await page.getByRole('combobox', { name: 'Default sender' }).click();
  await page.getByRole('option', { name: /Shop/ }).click();
  await button('Save').click();
  await expect
    .poll(() => asked)
    .toEqual([['PUT', '/defaults', { marketing: 'shop', service: 'news', version: 0 }]]);
  stop();
  open('/defaults');
  await expect.element(page.getByText('Frequency limit')).toBeVisible();
  expect(page.getByText('Default senders').elements()).toHaveLength(0);
});

test('changes a sender after a test email, and says when nothing changed', async () => {
  const answer = () => Response.json({ to: 'a@example.com' });
  const asked = open('/senders/news', { answer });
  await button('Save').click();
  await expect.element(page.getByText('Nothing has changed.')).toBeVisible();
  await page.getByLabelText('Email address').fill('other@a.example');
  await button('Save').click();
  await expect.element(page.getByText(/We sent a test email to/)).toBeVisible();
  const json = { name: 'News', address: 'other@a.example', service: 'example', version: 1 };
  expect(asked).toEqual([['PUT', '/senders/news', json]]);
});

test('says what happens to emails before a sender goes, and keeps a default', async () => {
  const change = { senders: [news, { ...shop, emails: 2 }] };
  const asked = open('/senders/shop', { change });
  await button('More for Shop').click();
  await page.getByRole('menuitem', { name: 'Delete sender' }).click();
  await expect.element(page.getByText(/^2 emails choose this sender/)).toBeVisible();
  await button('Delete').click();
  await expect.element(page.getByText('The sender is deleted')).toBeVisible();
  expect(asked.map(([method, path]) => [method, path])).toEqual([['DELETE', '/senders/shop']]);
  stop();
  open('/senders/news', { change });
  await button('More for News').click();
  await page.getByRole('menuitem', { name: 'Delete sender' }).click();
  await expect.element(page.getByText(/^This is a default sender/)).toBeVisible();
  expect(button('Delete').elements()).toHaveLength(0);
});

test('what is in .env can only be read, and who may only look changes nothing', async () => {
  const change = {
    services: [{ ...example, id: 'env', inEnv: true, env: ['EXAMPLE_KEY'] }],
    senders: [{ ...news, id: 'env', service: 'env', inEnv: true }],
  };
  open('/services/env', { change });
  await expect
    .element(page.getByText(/^This comes from EXAMPLE_KEY in the \.env file/))
    .toBeVisible();
  expect(button('Save').elements()).toHaveLength(0);
  stop();
  open('/senders/env', { change });
  await expect.element(page.getByText(/^This comes from MAIL_FROM/)).toBeVisible();
  expect(button('More for News').elements()).toHaveLength(0);
  stop();
  open('/senders/news', { may: false });
  await expect.element(page.getByText('news@a.example')).toBeVisible();
  expect(button('Save').elements()).toHaveLength(0);
});

test('the frequency limit asks for numbers only when it is on', async () => {
  let wrong = true;
  const answer = () =>
    wrong ? Response.json({ code: 'bad-limit-days' }, { status: 400 }) : Response.json({});
  const asked = open('/defaults', { answer });
  await button('Edit Frequency limit').click();
  const limit = page.getByRole('checkbox', { name: 'Limit marketing emails per person' });
  await expect.element(limit).not.toBeChecked();
  expect(page.getByLabelText('Most emails per person').elements()).toHaveLength(0);
  await limit.click();
  await expect.element(page.getByLabelText('Most emails per person')).toHaveValue('2');
  const days = page.getByLabelText('In how many days');
  await days.fill('0');
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByText('Fill in a whole number from 1 to 365.')).toBeVisible();
  wrong = false;
  await days.fill('14');
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByText('Saved')).toBeVisible();
  expect(asked.at(-1)).toEqual(['PUT', '/limit', { emails: '2', days: '14', version: 0 }]);
});

test('says what is set in words, and what is in .env can only be read', async () => {
  open('/defaults', { change: { limit: { emails: 3, days: 1, version: 0, inEnv: true } } });
  await expect.element(page.getByText('At most 3 emails in 1 day')).toBeVisible();
  await expect.element(page.getByText('MAIL_LIMIT_EMAILS')).toBeVisible();
  expect(button('Edit Frequency limit').elements()).toHaveLength(0);
  await expect.element(button('Edit Sending speed')).toBeVisible();
});

test('the sending speed and what counts change one at a time', async () => {
  const wrong = () => Response.json({ code: 'bad-pace' }, { status: 400 });
  let answer = wrong;
  const asked = open('/defaults', { answer: () => answer() });
  await button('Edit Sending speed').click();
  await page.getByLabelText('Most emails per second').fill('0');
  await button('Save').click();
  await expect.element(page.getByLabelText('Most emails per second')).toBeInvalid();
  await button('Cancel').click();
  answer = () => Response.json({});
  await button('Edit Opens').click();
  await page.getByRole('radio', { name: /^Off/ }).click();
  await button('Save').click();
  await expect
    .poll(() => asked.at(-1))
    .toEqual([
      ...['PUT', '/following'],
      { opens: 'off', clicks: 'on', versions: { opens: 0, clicks: 0 } },
    ]);
});

const server = {
  ...{ host: 'smtp.a.example', port: 465, security: 'tls', user: 'news' },
  ...{ hasPassword: true, local: false },
};
const mailbox = {
  ...{ version: 0, broken: false, inEnv: false, env: [] },
  ...{ checkedAt: null, problem: null, heardAt: null },
};
const smtp = { ...example, id: 'own', kind: 'smtp', saved: server, mailbox };

test('a mail server gets a mailbox for bounces in a dialog', async () => {
  const asked = open('/services/own', { change: { services: [smtp] } });
  await page.getByRole('button', { name: 'Set up mailbox' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabelText('Address for bounces').fill('bounces@a.example');
  await dialog.getByLabelText('Server').fill('imap.a.example');
  await dialog.getByLabelText('Username').fill('bounces');
  await dialog.getByLabelText('Password', { exact: true }).fill('secret');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(asked).toEqual([
    [
      ...['PUT', '/services/own/mailbox'],
      {
        ...{ address: 'bounces@a.example', version: 0 },
        typed: {
          ...{ host: 'imap.a.example', port: 993, security: 'tls' },
          ...{ user: 'bounces', password: 'secret' },
        },
      },
    ],
  ]);
});

test('says why a mailbox cannot be read, and who may only look has no buttons', async () => {
  const saved = { ...server, host: 'imap.a.example', address: 'bounces@a.example' };
  const at = '2026-12-28T10:00:00Z';
  const broken = { ...mailbox, version: 1, saved, checkedAt: at, problem: 'login' };
  open('/services/own', { change: { services: [{ ...smtp, mailbox: broken }] }, may: false });
  await expect.element(page.getByText(/could not read it on/)).toBeVisible();
  await expect.element(page.getByText(/refuses the username or password/)).toBeVisible();
  await expect
    .element(page.getByRole('button', { name: 'Change mailbox' }))
    .not.toBeInTheDocument();
});
