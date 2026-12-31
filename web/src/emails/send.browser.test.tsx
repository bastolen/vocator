import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import '../style.css';
import type { Json } from '../../../server/src/testing-json.ts';
import { sure } from '../sure.ts';
import type { Email } from './draft.ts';
import { Send } from './send.tsx';
import type { Broadcast } from './use-broadcasts.ts';

let stop = () => {};
afterEach(() => stop());

const now = new Date().toISOString();
const segments = [
  { id: 'readers', name: 'Readers', people: 1200, updatedAt: now, closed: false },
  { id: 'staff', name: 'Staff', people: 1, updatedAt: null, closed: false },
  { id: 'odd', name: 'Odd', people: 7, updatedAt: now, closed: false, broken: true },
  { id: 'secret', name: 'Secret', people: 5, updatedAt: now, closed: true },
];
const base: Broadcast = {
  ...{ id: 'b1', emailId: 'e1', again: false, way: 'background', status: 'planned', problem: null },
  ...{ segments: [{ id: 'readers', name: 'Readers' }], without: [], userName: 'Robin' },
  ...{ name: 'News', exactly: now },
  ...{
    startAt: now,
    startedAt: null,
    endedAt: null,
    createdAt: now,
    total: null,
    limited: 0,
    count: {},
  },
  ...{ nextTry: null, isWaiting: false, reports: null, isTest: false },
};

interface Options {
  search?: string;
  broadcasts?: Partial<Broadcast>[];
  count?: object;
  versions?: { number: number }[];
  may?: (permission: string) => boolean;
  /** What a request that changes something gives. */
  answer?: (path: string, body: Json) => object;
}

function open({
  broadcasts = [],
  count,
  versions,
  may = () => true,
  answer,
  search = '',
}: Options = {}) {
  const sent: { path: string; body: Json }[] = [];
  const list = broadcasts.map((one) => ({ ...base, ...one }));
  vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
    const path = String(input).replace('/auth/api', '');
    if (path === '/segments') {
      return Response.json(segments);
    }
    if (!init?.method) {
      if (path.startsWith('/broadcasts?')) {
        return Response.json(list);
      }
      return Response.json(list.find(({ id }) => path.endsWith(id)) ?? base);
    }
    const body = JSON.parse(String(init.body));
    sent.push({ path, body });
    if (path.endsWith('/count')) {
      return Response.json(count ?? { people: 1200, skipped: {}, isEstimate: false });
    }
    return Response.json(answer?.(path, body) ?? { ...base, id: body.id ?? base.id });
  });
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  const email = { id: 'e1', name: 'News', versions: versions ?? [{ number: 3 }] };
  root.render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[`/${search}`]}>
        <UserContext value={{ may } as unknown as CurrentUser}>
          <Send email={email as unknown as Email} canEmail />
        </UserContext>
      </MemoryRouter>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
  return sent;
}

const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true });
const inDialog = (name: string) =>
  page.getByRole('dialog').getByRole('button', { name, exact: true });
const requests = (sent: ReturnType<typeof open>, end: string) =>
  sent.filter(({ path }) => path.endsWith(end));

async function choose(name: string) {
  await button(/^Segments(?! to)/).click();
  await page.getByRole('checkbox', { name: new RegExp(`^${name}`) }).click();
  document.querySelector<HTMLElement>(':popover-open')?.hidePopover();
}

test('an address with a broadcast goes to that one', async () => {
  const broadcasts = ['one', 'two'].map((id) => ({ id, status: 'planned' as const }));
  open({ broadcasts, search: '?tab=send&broadcast=two' });
  await vi.waitFor(() => expect(document.activeElement?.id).toBe('two'));
});

test('it shows how many people get it and why others do not, and sends after a question', async () => {
  const skipped = { unsubscribed: 30, 'no-address': 1 };
  const sent = open({ count: { people: 1169, skipped, isEstimate: false } });
  await choose('Readers');
  await expect.element(page.getByText('1,169 people get it')).toBeVisible();
  const reason = (name: string) => sure(page.getByText(name).element().parentElement).textContent;
  expect(reason('Unsubscribed')).toBe('Unsubscribed30');
  expect(reason('Without an email address')).toBe('Without an email address1');

  await button('Send').click();
  await expect.element(page.getByText('Send to 1,169 people?')).toBeVisible();
  await expect.element(page.getByText(/They get version 3/)).toBeVisible();
  expect(requests(sent, '/broadcasts')).toEqual([]);
  await inDialog('Send').click();
  await expect
    .poll(() => requests(sent, '/broadcasts')[0]?.body)
    .toMatchObject({
      ...{ email: 'e1', segments: ['readers'], without: [], again: false, way: 'background' },
    });
});

test('it warns about a segment with a rule about something that is gone', async () => {
  open({ count: { people: 7, skipped: {}, isEstimate: false } });
  await choose('Readers');
  expect(page.getByText(/Check the rules of/).elements()).toHaveLength(0);
  await choose('Odd');
  await expect.element(page.getByText(/Check the rules of .*Odd/)).toBeVisible();
});

test('an estimate says so, and a segment with a sensitive field is not offered', async () => {
  open({ count: { people: 240_000, skipped: {}, isEstimate: true } });
  await button(/^Segments(?! to)/).click();
  await expect.element(page.getByRole('checkbox', { name: /^Readers/ })).toBeVisible();
  expect(page.getByRole('checkbox', { name: /^Secret/ }).elements()).toHaveLength(0);
  await page.getByRole('checkbox', { name: /^Readers/ }).click();
  await expect.element(page.getByText('About 240,000 people get it')).toBeVisible();
});

test('it asks for what is missing', async () => {
  const sent = open();
  await button('Send').click();
  await expect.element(page.getByText('Choose at least one segment.')).toBeVisible();
  await choose('Readers');
  await page.getByRole('radio', { name: 'Later' }).click();
  await button('Plan').click();
  await expect.element(page.getByText('Choose a moment that is still to come.')).toBeVisible();
  expect(requests(sent, '/broadcasts')).toEqual([]);
});

test('the page sends it by itself, and leaving the page pauses it', async () => {
  let left = 30;
  const way = 'browser' as const;
  const sent = open({
    answer(path) {
      if (path.endsWith('/next')) {
        left -= 10;
      }
      const count = { sent: 30 - left, waiting: left };
      // After a few it takes no more for now, so the test can leave.
      return { ...base, way, status: 'sending', total: 30, count, wait: left > 10 ? 0 : 60 };
    },
  });
  await choose('Readers');
  await page.getByRole('checkbox', { name: /In the background/ }).click();
  await button('Send').click();
  await inDialog('Send').click();
  await expect.element(page.getByText('20 sent, 10 waiting')).toBeVisible();
  await expect.element(page.getByText(/Keep this page open/)).toBeVisible();
  expect(requests(sent, '/next')).toHaveLength(2);
  stop();
  expect(requests(sent, '/pause')).toHaveLength(1);
});

test('when everything is sent, the page asks no more and pauses nothing', async () => {
  const sent = open({
    answer: (path) => ({
      ...{ ...base, way: 'browser', total: 2, wait: 0 },
      ...(path.endsWith('/next') ? { status: 'sent', count: { sent: 2 } } : { status: 'planned' }),
    }),
  });
  await choose('Readers');
  await page.getByRole('checkbox', { name: /In the background/ }).click();
  await button('Send').click();
  await inDialog('Send').click();
  await expect.element(page.getByText('2 sent')).toBeVisible();
  stop();
  expect(requests(sent, '/next')).toHaveLength(1);
  expect(requests(sent, '/pause')).toEqual([]);
});

test('a paused one says why, and can go on or stop', async () => {
  const paused = {
    status: 'paused',
    problem: 'key',
    total: 9,
    count: { sent: 4, waiting: 5 },
  } as const;
  const sent = open({
    broadcasts: [paused],
    answer: () => ({ ...base, ...paused, problem: null, status: 'stopped', count: { sent: 4 } }),
  });
  await expect.element(page.getByText('The mail service does not know the key.')).toBeVisible();
  await button('Continue').click();
  await expect
    .element(page.getByRole('menuitem', { name: 'Continue in this browser' }))
    .toBeVisible();
  document.querySelector<HTMLElement>(':popover-open')?.hidePopover();
  await button('Stop').click();
  await inDialog('Stop').click();
  await expect.element(page.getByText('4 sent, 5 not sent before it stopped')).toBeVisible();
  expect(requests(sent, '/stop')).toHaveLength(1);
});

test('who may only look sees what was sent, and an email without a version cannot go', async () => {
  const done = { status: 'sent', count: { sent: 3 }, total: 3 } as const;
  open({
    broadcasts: [{ ...done, segments: [{ id: 'x', name: null }] }],
    may: (permission) => permission === 'emails.view',
  });
  await expect.element(page.getByText('To a segment that you cannot see')).toBeVisible();
  expect(page.getByText('New broadcast').elements()).toHaveLength(0);
  stop();
  open({ versions: [] });
  await expect.element(page.getByText('Publish this email first')).toBeVisible();
});

test('a broadcast with many bounces only goes on after a question', async () => {
  const paused = {
    ...({ status: 'paused', problem: 'bounces', total: 900 } as const),
    count: { sent: 600, waiting: 300 },
    reports: { sent: 600, bounced: 33, spam: 0 },
  };
  const sent = open({
    broadcasts: [paused],
    answer: () => ({ ...base, ...paused, problem: null, status: 'sending', reports: null }),
  });
  const why = 'Vocator paused it, because 33 of the 600 emails did not arrive (5.5%).';
  await expect.element(page.getByText(why)).toBeVisible();
  await button('Continue').click();
  await page.getByRole('menuitem', { name: 'Continue in the background' }).click();
  await expect.element(page.getByRole('dialog').getByText(why)).toBeVisible();
  expect(requests(sent, '/continue')).toHaveLength(0);
  await inDialog('Continue anyway').click();
  await vi.waitFor(() => expect(requests(sent, '/continue')).toHaveLength(1));
  await expect.element(button('Pause')).toBeVisible();
});

test('it says how many the frequency limit skipped', async () => {
  const count = { people: 1188, skipped: { limit: 12 }, isEstimate: false };
  open({
    broadcasts: [{ status: 'sent', total: 1188, limited: 12, count: { sent: 1188 } }],
    count,
  });
  const text = /1,188 sent, 12 skipped by the frequency limit/;
  await expect.element(page.getByText(text)).toBeVisible();
});

test('in test mode it can be sent to nobody, and says why', async () => {
  const skipped = { 'test-mode': 40 };
  open({ count: { people: 0, skipped, isEstimate: false } });
  await choose('Readers');
  await expect.element(page.getByText('Not allowed in test mode')).toBeVisible();
  await button('Send').click();
  await expect.element(page.getByRole('dialog').getByText(/Test mode is on/)).toBeVisible();
});
