import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import type { EmailResults } from '../../../server/src/email-results.ts';
import '../style.css';
import type { Email } from './draft.ts';
import { Results, ResultsSummary } from './results.tsx';

let stop = () => {};
afterEach(() => stop());

const numbers: EmailResults['numbers'] = {
  ...{ sent: 708, failed: 3, single: 0, clicked: 86, followsClicks: 708, followsOpens: 708 },
  ...{ opensOfPeople: false, opened: 304, unsubscribed: 4, automatic: 12 },
  ...{ arrived: 690, bounced: 12, spam: 1 },
};
const days = ['2027-01-12', '2027-01-13', '2027-01-14', '2027-01-15', '2027-01-16'];
const results: EmailResults = {
  ...{ numbers, unit: 'day', timeZone: 'UTC' },
  points: days.map((day, index) => ({
    ...{ at: `${day}T00:00:00.000Z`, opened: 90 - index * 20, clicked: 5 - index },
  })),
  links: [{ link: 'https://school.example/{{contact:first_name}}', people: 80, clicks: 95 }],
};
const broadcast = (id: string, name: string, day: string, sent: number) => ({
  ...{ id, without: [], count: { sent }, startedAt: `${day}T10:00:00.000Z` },
  segments: [{ id: name, name }],
});
const broadcasts = [
  broadcast('b2', 'Former students', '2027-01-15', 296),
  broadcast('b1', 'Ceramics lovers', '2027-01-12', 412),
];
const person = {
  ...{ id: 'p1', contactId: 'c1', contact: 'Sanne de Wit', at: '2027-01-12T10:00:00.000Z' },
  ...{ status: 'sent', problem: null, openedAt: null, unsubscribedAt: null },
  clickedAt: '2027-01-12T11:30:00.000Z',
};

interface Options {
  numbers?: Partial<EmailResults['numbers']>;
  may?: (permission: string) => boolean;
  brief?: boolean;
  search?: string;
  wasSent?: boolean;
}

function open({
  numbers: more,
  may = () => true,
  brief,
  search = '',
  wasSent = true,
}: Options = {}) {
  const asked: string[] = [];
  vi.spyOn(window, 'fetch').mockImplementation(async (input) => {
    const path = String(input).replace('/auth/api', '');
    asked.push(path);
    if (path.startsWith('/broadcasts')) {
      return Response.json(broadcasts);
    }
    if (path.includes('/people')) {
      return Response.json({ people: [person], more: true });
    }
    return Response.json({ ...results, numbers: { ...numbers, ...more } });
  });
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  const email = { id: 'e1', name: 'Spring', wasSent } as unknown as Email;
  let address = '';
  function Address() {
    address = useLocation().search;
    return null;
  }
  root.render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[`/${search}`]}>
        <UserContext value={{ may } as unknown as CurrentUser}>
          {brief ? <ResultsSummary email={email} /> : <Results email={email} />}
          <Address />
        </UserContext>
      </MemoryRouter>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
  return { asked, address: () => address };
}

const chosen = (name: RegExp, option: string | RegExp) => async () => {
  await page.getByRole('combobox', { name }).click();
  await page.getByRole('option', { name: option }).click();
};

test('the results say what people did, with each part of what was sent', async () => {
  open();
  await expect.element(page.getByText('42.9% of sent')).toBeVisible();
  await expect.element(page.getByText('12.1% of sent')).toBeVisible();
  await expect.element(page.getByText('2 broadcasts')).toBeVisible();
  await expect.element(page.getByText(/^Programs that check links/)).toBeVisible();
  await expect.element(page.getByText('690', { exact: true })).toBeVisible();
  await expect
    .element(
      page
        .getByRole('figure')
        .getByText(/^To .Ceramics lovers.$/)
        .first(),
    )
    .toBeVisible();
  await expect
    .element(page.getByRole('rowheader', { name: 'https://school.example/{{contact:first_name}}' }))
    .toBeVisible();
  await expect
    .element(page.getByRole('link', { name: 'Sanne de Wit' }))
    .toHaveAttribute('href', '/contacts/c1');
});

test('one broadcast, the period and the people stay in the address', async () => {
  const { asked, address } = open();
  await chosen(/^Which emails/, /Former students/)();
  await expect.poll(address).toContain('broadcast=b2');
  await page.getByRole('button', { name: '7 days' }).click();
  await expect.poll(() => asked).toContain('/emails/e1/results?days=7&broadcast=b2');
  await chosen(/^Show/, 'Clicked')();
  await expect.poll(address).toContain('only=clicked');
  await page.getByRole('button', { name: 'Show more' }).click();
  await expect
    .poll(() => asked.at(-1))
    .toBe('/emails/e1/results/people?broadcast=b2&only=clicked&limit=50');
});

test('who opened it only shows when that is known', async () => {
  open();
  await expect.element(page.getByRole('columnheader', { name: 'Clicked' })).toBeVisible();
  expect(page.getByRole('columnheader', { name: 'Opened' }).query()).toBeNull();
  stop();
  open({ numbers: { opensOfPeople: true } });
  await expect.element(page.getByRole('columnheader', { name: 'Opened' })).toBeVisible();
});

test('what does not count says so, and not zero', async () => {
  open({ numbers: { followsOpens: 0, opened: 0, followsClicks: 400 } });
  await expect.element(page.getByText('Not counted')).toBeVisible();
  await expect.element(page.getByText('21.5% of the 400 that are counted')).toBeVisible();
});

test('someone who may not see contacts gets no list of people', async () => {
  const { asked } = open({ may: (permission) => permission !== 'contacts.view' });
  await expect.element(page.getByRole('heading', { name: 'Links' })).toBeVisible();
  expect(page.getByRole('heading', { name: 'People' }).query()).toBeNull();
  expect(asked.some((path) => path.includes('/people'))).toBe(false);
});

test('the details lead to all results of the same broadcast', async () => {
  open({ brief: true, search: '?broadcast=b1&days=7' });
  await expect
    .element(page.getByRole('link', { name: 'See all results' }))
    .toHaveAttribute('href', '/?tab=results&days=7&broadcast=b1');
  expect(page.getByRole('heading', { name: 'Links' }).query()).toBeNull();
});

test('before anything was sent, there is nothing to see yet', async () => {
  const { asked } = open({ wasSent: false });
  await expect.element(page.getByText('Nothing was sent yet')).toBeVisible();
  expect(asked).toEqual([]);
});
