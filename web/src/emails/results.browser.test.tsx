import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import type { LinkToFix } from '../../../server/src/email-links.ts';
import type { EmailResults } from '../../../server/src/email-results.ts';
import type { PatternToFix } from '../../../server/src/pattern-fixes.ts';
import '../style.css';
import type { Email } from './draft.ts';
import { Results, ResultsSummary } from './results.tsx';

let stop = () => {};
afterEach(() => stop());

const numbers: EmailResults['numbers'] = {
  ...{ sent: 708, failed: 3, single: 0, clicked: 86, followsClicks: 708, followsOpens: 708 },
  ...{ opensOfPeople: false, opened: 304, unsubscribed: 4, automatic: 12 },
  ...{ arrived: 690, bounced: 12, spam: 1, test: 0 },
};
const school = 'https://school.example/{{contact:first_name}}';
const days = ['2027-01-12', '2027-01-13', '2027-01-14', '2027-01-15', '2027-01-16'];
const results: EmailResults = {
  ...{ numbers, unit: 'day', timeZone: 'UTC' },
  points: days.map((day, index) => ({
    ...{ at: `${day}T00:00:00.000Z`, opened: 90 - index * 20, clicked: 5 - index },
  })),
  links: [
    {
      ...{ now: school, counted: true },
      ...{ people: 80, clicks: 95, addresses: [] },
    },
    {
      ...{ now: 'https://school.example/new', counted: true },
      ...{ people: 14, clicks: 17 },
      addresses: [
        { address: 'https://school.example/new', people: 4, clicks: 5 },
        { address: 'https://school.example/old', people: 11, clicks: 12 },
      ],
    },
  ],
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

const linkToFix: LinkToFix = {
  ...{ fields: ['contact:first_name'], people: 80, followed: 708, notFollowed: 0 },
  ...{ live: ['1 Order now'], draft: [], patterns: [] },
  places: [
    { key: '1 Order now', kind: 'button', label: 'Order now', patterns: [], wasFixed: false },
  ],
};

interface Options {
  toFix?: Partial<LinkToFix>;
  patterns?: PatternToFix[];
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
  toFix,
  patterns = [],
}: Options = {}) {
  const asked: string[] = [];
  const sent: unknown[] = [];
  vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
    const path = String(input).replace('/auth/api', '');
    asked.push(path);
    if (path.includes('/links/patterns')) {
      return Response.json(patterns);
    }
    if (path.includes('/links/fix')) {
      if (init?.method === 'POST') {
        sent.push(JSON.parse(String(init.body)));
        return Response.json({ id: 'e1' });
      }
      return Response.json({ ...linkToFix, ...toFix });
    }
    if (path === '/pages') {
      return Response.json({ pages: [], publicUrl: '' });
    }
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
  return { asked, sent, address: () => address };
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
  await expect.element(page.getByText('97.5% of sent')).toBeVisible();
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

test('who got the email can be chosen, when the mail service tells that', async () => {
  const { address } = open();
  await chosen(/^Show/, 'Arrived')();
  await expect.poll(address).toContain('only=arrived');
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

const fixButton = (link: string) =>
  page.getByRole('button', { name: `Fix link \u2068${link}\u2069` });
const newAddress = () => page.getByRole('textbox', { name: 'New address' });

test('a link that was fixed shows both addresses, with the numbers of each and the total', async () => {
  open();
  const row = page.getByRole('row', { name: /school\.example\/new/ });
  await expect.element(row.getByText('New: 4 people, 5 clicks')).toBeVisible();
  await expect.element(row.getByText('Old: 11 people, 12 clicks')).toBeVisible();
  await expect.element(row.getByRole('cell', { name: '14', exact: true })).toBeVisible();
});

test('a link gets a new address, and asks nothing else when it is there once', async () => {
  const { asked, sent } = open();
  await fixButton(school).click();
  await expect.element(page.getByText('80 people clicked this address.')).toBeVisible();
  expect(page.getByRole('checkbox').query()).toBeNull();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect.element(page.getByText('Fill in the new address.').first()).toBeVisible();
  expect(sent).toEqual([]);
  await newAddress().fill('school.example/right');
  const loads = () => asked.filter((path) => path.includes('/results?')).length;
  const before = loads();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect
    .poll(() => sent)
    .toEqual([
      {
        ...{ now: school, address: 'https://school.example/right', note: 'Link fixed' },
        ...{ places: ['1 Order now'], patterns: [], draft: false },
      },
    ]);
  await expect.poll(loads).toBeGreaterThan(before);
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
});

test('with more places, someone unticks the ones that are right', async () => {
  const { sent } = open({
    may: (permission) => permission !== 'patterns.edit',
    toFix: {
      places: [
        {
          key: '1 Order now',
          kind: 'button',
          label: 'Order now',
          patterns: [],
          wasFixed: false,
        },
        { key: '1 Shop', kind: 'picture', label: 'Shop', patterns: [], wasFixed: false },
        { key: '1 Home', kind: 'text', label: 'Home', patterns: ['p1'], wasFixed: false },
      ],
    },
  });
  await fixButton(school).click();
  const home = page.getByRole('checkbox', { name: /Text .*Home/ });
  await expect.element(home).toBeDisabled();
  await expect.element(home).not.toBeChecked();
  await page.getByRole('checkbox', { name: /Picture .*Shop/ }).click();
  await newAddress().fill('https://school.example/right');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => sent).toMatchObject([{ places: ['1 Order now'] }]);
});

test('the way back starts with the old address', async () => {
  open({ toFix: { old: 'https://school.example/old' } });
  await fixButton('https://school.example/new').click();
  await expect.element(newAddress()).toHaveTextContent('https://school.example/old');
});

test('the way back leaves out the places that were right before', async () => {
  const { sent } = open({
    toFix: {
      old: 'https://school.example/old',
      places: [
        { key: '1 a', kind: 'text', label: 'a', patterns: [], wasFixed: true },
        { key: '1 b', kind: 'text', label: 'b', patterns: [], wasFixed: false },
      ],
    },
  });
  await fixButton('https://school.example/new').click();
  await expect.element(page.getByRole('checkbox', { name: /b/ })).not.toBeChecked();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect
    .poll(() => sent)
    .toMatchObject([{ address: 'https://school.example/old', places: ['1 a'] }]);
});

test('with other changes in the draft, someone chooses whether it changes there too', async () => {
  const { sent } = open({ toFix: { draft: ['1 Order now'] } });
  await fixButton(school).click();
  await newAddress().fill('https://school.example/right');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect.element(page.getByText('Choose yes or no.')).toBeVisible();
  expect(sent).toEqual([]);
  await page.getByRole('radio', { name: /Yes/ }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => sent).toMatchObject([{ draft: true }]);
});

test('without Follow clicks, only new emails get the new address', async () => {
  open({ toFix: { followed: 0, notFollowed: 12 } });
  await fixButton(school).click();
  await expect.element(page.getByText('Only new emails get the new address')).toBeVisible();
  await expect.element(newAddress()).toBeVisible();
});

test('a link that cannot be fixed says why', async () => {
  open({ toFix: { followed: 0, notFollowed: 12, live: [] } });
  await fixButton(school).click();
  await expect.element(page.getByText(/sent with Follow clicks off/)).toBeVisible();
  expect(newAddress().query()).toBeNull();
  stop();
  open({ toFix: inFooter, may: (permission) => permission !== 'patterns.edit' });
  await fixButton(school).click();
  await expect.element(page.getByText(/It is in the synced pattern .*Footer/)).toBeVisible();
  expect(newAddress().query()).toBeNull();
});

const inFooter: Partial<LinkToFix> = {
  patterns: [{ id: 'p1', name: 'Footer' }],
  places: [{ key: '1 a', kind: 'text', label: 'a', patterns: ['p1'], wasFixed: false }],
};
const footer: PatternToFix = {
  ...{ id: 'p1', name: 'Footer', draft: true, isLive: true },
  emails: [{ id: 'e2', name: 'Winter' }],
  pages: [{ id: 'l1', name: 'Open day' }],
};
async function goToPatterns() {
  await fixButton(school).click();
  await newAddress().fill('https://school.example/right');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect
    .element(page.getByRole('dialog', { name: /Change the pattern .*Footer.* too/ }))
    .toBeVisible();
}

test('a link in a synced pattern first says what changes with it', async () => {
  const { sent } = open({ toFix: inFooter, patterns: [footer] });
  await goToPatterns();
  await expect.element(page.getByText('Winter')).toBeVisible();
  await expect.element(page.getByText('Open day')).toBeVisible();
  await page.getByRole('button', { name: 'Fix everywhere' }).click();
  await expect.element(page.getByText('Choose yes or no.')).toBeVisible();
  expect(sent).toEqual([]);
  await page.getByRole('radio', { name: /No/ }).click();
  await page.getByRole('button', { name: 'Fix everywhere' }).click();
  await expect
    .poll(() => sent)
    .toMatchObject([{ places: ['1 a'], patterns: [{ id: 'p1', draft: false }] }]);
});

test('without a yes for the pattern, nothing changes', async () => {
  const { sent } = open({ toFix: inFooter, patterns: [footer] });
  await goToPatterns();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  expect(sent).toEqual([]);
});

test('a pattern on a published landing page takes the permission to edit those', async () => {
  const may = (permission: string) => permission !== 'pages.edit';
  open({ toFix: inFooter, patterns: [footer], may });
  await goToPatterns();
  await expect.element(page.getByText(/permission to edit landing pages/)).toBeVisible();
  expect(page.getByRole('button', { name: 'Fix everywhere' }).query()).toBeNull();
});

test('only who may edit emails can fix a link', async () => {
  open({ may: (permission) => permission !== 'emails.edit' });
  await expect.element(page.getByRole('rowheader', { name: school })).toBeVisible();
  expect(fixButton(school).query()).toBeNull();
});
