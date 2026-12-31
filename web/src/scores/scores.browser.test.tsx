import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import type { ScoreUse } from '../../../server/src/score-uses.ts';
import { ContactPage } from '../contacts/contact-page.tsx';
import '../style.css';
import { sure } from '../sure.ts';
import { ContactScores } from './contact-scores.tsx';
import { NewScore } from './new-score.tsx';
import { ScorePage } from './score-page.tsx';
import { ScoresPage } from './scores-page.tsx';

const levels = [
  { id: 'low', title: 'Low', least: null },
  { id: 'medium', title: 'Medium', least: 20 },
  { id: 'high', title: 'High', least: 50 },
];
const engagement = {
  ...{ id: 'one', name: 'engagement', title: 'Engagement', description: '' },
  ...{ createdAt: '2026-12-01T09:00:00Z', levels },
};
const ofContact = {
  ...{ from: '2026-12-01', to: '2026-12-30', mayEdit: true, leftOutAt: null },
  scores: [
    {
      ...{ id: 'one', title: 'Engagement', points: 42, level: 'Medium', before: 10 },
      next: { title: 'High', least: 50 },
      days: [
        { day: '2026-12-10', points: 30 },
        { day: '2026-12-20', points: 42 },
      ],
    },
    {
      ...{ id: 'two', title: 'Donor', points: -5, level: 'Low', before: 0 },
      next: { title: 'Medium', least: 20 },
      days: [{ day: '2026-12-15', points: -5 }],
    },
  ],
};

const plainKind = { kind: 'event', title: '', titles: {}, options: [], sensitive: false };
const emails = [
  { value: 'marketing', label: '', whole: true },
  { value: 'news', label: 'Newsletter', unknown: true },
];
const rules = {
  kinds: [
    {
      ...{ ...plainKind, on: 'email:opened' },
      details: [{ key: 'email', title: '', titles: {}, options: emails }],
    },
    {
      ...{ ...plainKind, on: 'visit:page' },
      details: [{ key: 'page', title: '', titles: {}, options: [], free: true }],
    },
    { ...plainKind, on: 'form:sent' },
    { ...plainKind, on: 'unsubscribed' },
  ],
  rules: [
    {
      ...{ id: 'r1', kind: 'visit:page', points: 5, often: 'day' },
      details: { page: { is: 'contains', value: '/donate' } },
    },
    { id: 'r2', kind: 'unsubscribed', details: {}, points: -10, often: 'once' },
  ],
  others: [{ type: 'form', id: 'brochure', name: 'Request a brochure', points: [5, 15] }],
  ...{ hidden: 2, knowsOpens: false },
};

let sent: { method: string; path: string; body: unknown }[];
let moved: number;
/** The segments with a rule about its levels. */
let users: { id: string; name: string }[];
/** What uses the score. */
let uses: ScoreUse[];
let shown: object;
let person: { leftOutOfScoresAt: string | null };
let stop = () => {};
afterEach(() => {
  stop();
  vi.unstubAllGlobals();
});

async function open(start: string, may = (_: string) => true, scores: object = ofContact) {
  await page.viewport(1280, 800);
  sent = [];
  moved = 0;
  users = [];
  uses = [];
  shown = scores;
  person = {
    ...{ id: 'one', firstName: 'Anna', lastName: null, email: 'anna@example.com', tags: [] },
    ...{ fields: {}, createdAt: '2026-12-01T09:00:00Z', mayEdit: true, leftOutOfScoresAt: null },
  } as never;
  const changed = vi.fn();
  vi.spyOn(window, 'fetch').mockImplementation(async (url, options) => {
    const path = sure(new URL(String(url), location.href).pathname.split('/auth/api')[1]);
    if (options?.body || options?.method === 'DELETE') {
      const body = options.body ? JSON.parse(options.body as string) : undefined;
      sent.push({ method: options.method ?? 'POST', path, body });
      return Response.json(
        path.endsWith('/try') ? { contacts: moved, segments: users } : { id: 'one' },
      );
    }
    const answers: Record<string, unknown> = {
      '/scores': { scores: [engagement] },
      '/scores/one/rules': rules,
      '/scores/one/use': { uses, hidden: { keeps: 0, rule: 0, changes: 1 } },
      '/contacts/one': person,
      '/contacts/about': { owners: [], tags: [], fields: [], groups: [], columns: null },
    };
    if (path.endsWith('/events')) {
      const kinds = ['all', 'people', 'notes', 'changes', 'segments', 'scores', 'campaigns'];
      const more = ['emails', 'forms', 'visits', 'plugins'];
      const counts = Object.fromEntries([...kinds, ...more].map((kind) => [kind, 0]));
      return Response.json({ events: [], more: false, counts });
    }
    return Response.json(answers[path] ?? (path.endsWith('/scores') ? shown : []));
  });
  const contact = { id: 'anna' } as never;
  const router = createMemoryRouter(
    [
      { path: '/contacts/scores', element: <ScoresPage /> },
      { path: '/contacts/scores/new', element: <NewScore asPage /> },
      { path: '/contacts/scores/:id', element: <ScorePage /> },
      { path: '/contacts/:id', element: <ContactPage canEmail /> },
      {
        path: '/contacts/anna',
        element: <ContactScores contact={contact} name="Anna" onChanged={changed} />,
      },
    ],
    { initialEntries: [start] },
  );
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <UserContext value={{ may } as unknown as CurrentUser}>
        <RouterProvider router={router} />
      </UserContext>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
  return { router, changed };
}

const button = (name: string | RegExp) => page.getByRole('button', { name });
const field = (name: string) => page.getByRole('textbox', { name });
const see = (words: string | RegExp) => expect.element(page.getByText(words).first()).toBeVisible();

test('a new score gets an API name from its name', async () => {
  const { router } = await open('/contacts/scores/new');
  await button('Make score').click();
  await see('Fill in a name.');
  await field('Name').first().fill('Big donor');
  await expect.element(field('API name')).toHaveValue('big_donor');
  await button('Make score').click();
  await expect.poll(() => router.state.location.pathname).toBe('/contacts/scores/one');
  expect(sent).toEqual([
    {
      ...{ method: 'POST', path: '/scores' },
      body: { title: 'Big donor', name: 'big_donor', description: '' },
    },
  ]);
});

test('other limits first say how many contacts get another level', async () => {
  await open('/contacts/scores/one');
  const from = page.getByRole('spinbutton', { name: 'From' });
  await from.nth(1).fill('20');
  await button('Save').click();
  await see('Another level starts here.');
  expect(sent).toEqual([]);

  moved = 12;
  users = [{ id: 'loyal', name: 'Loyal people' }];
  await from.nth(1).fill('40');
  await button('Save').click();
  await see('12 contacts get another level');
  await see(/join or leave a segment .* and start or leave a campaign/);
  await see('Loyal people');
  const wanted = [sure(levels[0]), sure(levels[1]), { id: 'high', title: 'High', least: 40 }];
  expect(sent).toEqual([
    { method: 'POST', path: '/scores/one/levels/try', body: { levels: wanted } },
  ]);
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect
    .poll(() => sent[1])
    .toEqual({ method: 'PATCH', path: '/scores/one', body: { levels: wanted } });
});

test('a score stays while something has a rule about it, and one dialog names all that uses it', async () => {
  await open('/contacts/scores/one');
  const changing: ScoreUse[] = [
    { type: 'campaign', id: 'thanks', name: 'Say thanks', how: 'rule' },
    { type: 'form', id: 'brochure', name: 'Request a brochure', how: 'changes' },
  ];
  uses = [
    { type: 'segment', id: 'loyal', name: 'Loyal people', how: 'keeps' },
    { type: 'campaign', id: 'welcome', name: 'Welcome', how: 'keeps' },
    ...changing,
  ];
  await button(/^More for .*Engagement/).click();
  await page.getByRole('menuitem', { name: 'Delete score' }).click();
  const dialog = page.getByRole('dialog');
  await expect.element(dialog.getByRole('link', { name: /Loyal people/ })).toBeVisible();
  await expect.element(dialog.getByRole('link', { name: /Welcome/ })).toBeVisible();
  const says = async () => {
    await expect
      .element(dialog.getByText(/not live have a rule about it: .*Say thanks/))
      .toBeVisible();
    await expect
      .element(
        dialog.getByText(/Still changed by: .*Request a brochure.*one more that you may not/),
      )
      .toBeVisible();
  };
  await says();
  await expect
    .element(dialog.getByRole('button', { name: 'Delete score' }))
    .not.toBeInTheDocument();
  await dialog.getByRole('button', { name: 'Close' }).last().click();

  uses = changing;
  await button(/^More for .*Engagement/).click();
  await page.getByRole('menuitem', { name: 'Delete score' }).click();
  await says();
  await page.getByRole('button', { name: 'Delete score' }).click();
  await expect.poll(() => sent.at(-1)).toMatchObject({ method: 'DELETE', path: '/scores/one' });
});

test('levels can be added and removed, but not the lowest one', async () => {
  await open('/contacts/scores/one');
  await see('Everything below 20, also below zero');
  await expect.element(button(/Remove .*Low/)).not.toBeInTheDocument();
  await button(/Remove .*High/).click();
  await expect.element(button('Add a level')).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  const added = page.getByRole('group', { name: 'Level 3' });
  await expect.element(added.getByRole('textbox')).toHaveFocus();
  await userEvent.keyboard('Early');
  await added.getByRole('spinbutton').fill('5');
  await button('Save').click();
  // From low to high, in whatever order someone filled them in.
  await expect
    .poll(() => sent[0]?.body)
    .toEqual({ levels: [levels[0], { title: 'Early', least: 5 }, levels[1]] });
});

test('whoever may only see scores cannot change them', async () => {
  await open('/contacts/scores/one', (name) => name === 'scores.view');
  await see('From 20 points');
  await expect.element(button('Save')).not.toBeInTheDocument();
  await expect.element(page.getByRole('textbox')).not.toBeInTheDocument();
});

test('a contact has a card for each score, and a graph with a table', async () => {
  const { router } = await open('/contacts/anna');
  await see(/\+32.* in 90 days/);
  await see(/-5.* in 90 days/);
  await see(/High.* starts at 50/);
  await page.getByText('Show the numbers').click();
  const rows = page
    .getByRole('row')
    .elements()
    .map(({ textContent }) => textContent);
  // Only the days on which something changed, with the first and the last.
  expect(rows).toHaveLength(6);
  await expect.element(page.getByRole('columnheader', { name: 'Donor' })).toBeVisible();

  const graph = page.getByRole('slider', { name: 'The scores of Anna over time' });
  (graph.element() as HTMLElement).focus();
  await userEvent.keyboard('{Home}');
  const first = graph.element().getAttribute('aria-valuetext');
  await userEvent.keyboard('{ArrowRight}');
  expect(first).toContain('10');
  expect(graph.element().getAttribute('aria-valuetext')).toContain('30');

  await page.getByRole('combobox', { name: 'Period' }).click();
  await page.getByRole('option', { name: 'Last year' }).click();
  await expect.poll(() => router.state.location.search).toBe('?scores=365');
  await see(/\+32.* in a year/);
});

test('points on one day still make a line, which starts a day earlier', async () => {
  const oneDay = {
    ...{ ...ofContact, from: '2026-01-01', to: '2026-01-01' },
    scores: [
      {
        ...{ id: 'one', title: 'Engagement', points: 25, level: 'Medium', before: 0 },
        next: { title: 'High', least: 50 },
        days: [{ day: '2026-01-01', points: 25 }],
      },
      {
        ...{ id: 'two', title: 'Donor', points: 0, level: 'Low', before: 0 },
        ...{ next: { title: 'Medium', least: 20 }, days: [] },
      },
    ],
  };
  await open('/contacts/anna', undefined, oneDay);
  await see(/\+25.* in 90 days/);
  const graph = page.getByRole('slider', { name: 'The scores of Anna over time' });
  (graph.element() as HTMLElement).focus();
  await userEvent.keyboard('{Home}');
  const first = graph.element().getAttribute('aria-valuetext');
  await userEvent.keyboard('{End}');
  const last = graph.element().getAttribute('aria-valuetext');
  expect(first).toBe('Dec 31, 2025, Engagement: 0, Donor: 0');
  expect(last).toBe('Jan 1, 2026, Engagement: 25, Donor: 0');
});

test('the graph has every day in order when the clocks and the year change, without Temporal', async () => {
  // Safari does not have it.
  vi.stubGlobal('Temporal', undefined);
  const own = [
    { day: '2025-12-31', points: 5 },
    { day: '2026-03-29', points: 10 },
    { day: '2026-03-30', points: 15 },
  ];
  await open('/contacts/anna', undefined, {
    ...{ ...ofContact, from: '2025-12-30', to: '2026-03-31' },
    scores: [
      {
        ...{ id: 'one', title: 'Engagement', points: 15, level: 'Low', before: 0 },
        ...{ next: { title: 'Medium', least: 20 }, days: own },
      },
    ],
  });
  await see(/\+15.* in 90 days/);
  const graph = page.getByRole('slider', { name: 'The scores of Anna over time' });
  (graph.element() as HTMLElement).focus();
  await userEvent.keyboard('{Home}');
  const read = [graph.element().getAttribute('aria-valuetext')];
  for (const _ of [...own, 'last']) {
    await userEvent.keyboard('{ArrowRight}');
    read.push(graph.element().getAttribute('aria-valuetext'));
  }
  expect(read).toEqual([
    'Dec 30, 2025, Engagement: 0',
    'Dec 31, 2025, Engagement: 5',
    'Mar 29, 2026, Engagement: 10',
    'Mar 30, 2026, Engagement: 15',
    'Mar 31, 2026, Engagement: 15',
  ]);
});

test('a change by hand needs points and a reason', async () => {
  const { changed } = await open('/contacts/anna');
  await button('Change score').click();
  await button('Take away').click();
  const save = page.getByRole('dialog').getByRole('button', { name: 'Save' });
  await save.click();
  await see('Fill in a whole number.');
  await see('Fill in a reason.');
  await page.getByRole('spinbutton', { name: 'Points' }).fill('12');
  await field('Reason').fill('Moved away');
  await save.click();
  await expect.poll(() => changed.mock.calls.length).toBe(1);
  expect(sent).toEqual([
    {
      ...{ method: 'POST', path: '/contacts/anna/scores' },
      body: { scoreId: 'one', way: 'take', points: 12, reason: 'Moved away' },
    },
  ]);
});

test('the graph and the points can be hidden, and stay hidden for another contact', async () => {
  const forget = () => {
    for (const part of ['graph', 'cards']) {
      document.cookie = `vocator-score-${part}=; Path=/; Max-Age=0`;
    }
  };
  forget();
  const points = page.getByText(/\+32.* in 90 days/);
  const graph = page.getByText('Show the numbers');
  await open('/contacts/anna');
  await expect.element(graph).toBeVisible();
  await page.getByText('Graph', { exact: true }).click();
  await expect.element(graph).not.toBeVisible();
  await expect.element(points).toBeVisible();
  await page.getByText('Points and levels').click();
  await expect.element(points).not.toBeVisible();
  stop();
  await open('/contacts/one');
  await see('Points and levels');
  await expect.element(graph).not.toBeVisible();
  await expect.element(points).not.toBeVisible();
  await page.getByText('Graph', { exact: true }).click();
  await expect.element(graph).toBeVisible();
  forget();
});

test('leaving someone out of scores is in the menu, asks first, and can end there', async () => {
  await open('/contacts/one');
  await button(/More for/).click();
  await page.getByRole('menuitem', { name: 'Leave out of scores' }).click();
  await see(/Leave .*Anna.* out of scores\?/);
  expect(sent).toEqual([]);
  person.leftOutOfScoresAt = '2026-12-30T09:00:00Z';
  shown = { ...ofContact, scores: [], leftOutAt: person.leftOutOfScoresAt };
  await page.getByRole('dialog').getByRole('button', { name: 'Leave out of scores' }).click();
  await see(/Left out of scores since .*2026/);
  expect(sent[0]).toMatchObject({ method: 'PUT', body: { leftOut: true } });

  person.leftOutOfScoresAt = null;
  shown = ofContact;
  await button(/More for/).click();
  await page.getByRole('menuitem', { name: 'Give scores again' }).click();
  await see(/\+32.* in 90 days/);
  expect(sent[1]).toMatchObject({ method: 'PUT', body: { leftOut: false } });
});

test('the rules say what gives points, and only what changed is saved', async () => {
  await open('/contacts/scores/one');
  await see('Visits a page that contains ⁨/donate⁩');
  await see('Unsubscribes');
  const points = page.getByRole('textbox', { name: 'Points: Unsubscribes' });
  await expect.element(points).toHaveValue('-10');
  await points.fill('0');
  await button('Save').click();
  await see('Fill in a whole number, but not 0.');
  expect(sent).toEqual([]);
  await points.fill('20');
  await userEvent.tab();
  await expect.element(points).toHaveValue('+20');
  await button(/^More for Visits/).click();
  await page.getByRole('menuitem', { name: 'Remove rule' }).click();
  await expect.element(button('Add a rule')).toHaveFocus();
  await button('Save').click();
  await expect.poll(() => sent).toHaveLength(1);
  expect(sent[0]).toEqual({
    ...{ method: 'PATCH', path: '/scores/one' },
    body: {
      rules: {
        saved: [{ id: 'r2', kind: 'unsubscribed', details: {}, points: 20, often: 'once' }],
        deleted: ['r1'],
      },
    },
  });
});

test('someone adds a rule in a dialog, which says when opens give no points', async () => {
  await open('/contacts/scores/one');
  await button('Add a rule').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Use rule' }).click();
  await expect.element(dialog.getByText('Choose what someone does.')).toBeVisible();
  const choose = async (name: string, option: string) => {
    await dialog.getByRole('combobox', { name }).click();
    await page.getByRole('option', { name: option }).click();
  };
  await choose('When someone', 'Opens an email');
  await expect.element(dialog.getByText(/This rule gives no points now/)).toBeVisible();
  await expect.element(dialog.getByText(/Some inboxes open every email/)).toBeVisible();
  await choose('When someone', 'Sends any form');
  await expect
    .element(dialog.getByRole('combobox', { name: 'How often' }))
    .toHaveTextContent('Every time');
  await dialog.getByRole('textbox', { name: 'Points' }).fill('3');
  await dialog.getByRole('button', { name: 'Use rule' }).click();
  await expect
    .element(page.getByRole('textbox', { name: 'Points: Sends any form' }))
    .toHaveValue('+3');
  await button('Save').click();
  await expect.poll(() => sent).toHaveLength(1);
  expect(sent[0]?.body).toEqual({
    rules: {
      saved: [{ kind: 'form:sent', details: {}, points: 3, often: 'every' }],
      deleted: [],
    },
  });
});

test('a score says which forms and campaigns change it, also for who may only look', async () => {
  await open('/contacts/scores/one', (permission) => permission === 'scores.view');
  const link = page.getByRole('link', { name: 'Request a brochure' });
  await expect.element(link).toHaveAttribute('href', '/forms/brochure');
  await see('\u2066+5\u2069, \u2066+15\u2069');
  await see('And 2 more that you may not see.');
  await expect.element(button('Add a rule')).not.toBeInTheDocument();
});
