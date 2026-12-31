import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import type { FoundGroup } from '../../../server/src/search.ts';
import '../style.css';
import { isMac } from '../device.ts';
import { useMenu } from '../use-menu.ts';
import { useFilledIn } from './filled-in.ts';
import { Find, useFind } from './find.tsx';

let stop = () => {};
/** What the server says about each search. Without an answer, it finds nothing. */
let answers: Record<string, () => Promise<Partial<FoundGroup>[]>> = {};
let asked: string[] = [];

beforeEach(async () => {
  answers = {};
  asked = [];
  await page.viewport(1200, 800);
  vi.spyOn(window, 'fetch').mockImplementation(async (path, init) => {
    if (path !== '/auth/api/search') {
      return Response.json({});
    }
    const { typed } = JSON.parse(String(init?.body));
    asked.push(typed);
    const groups = (await answers[typed]?.()) ?? [];
    return Response.json({ groups });
  });
});
afterEach(() => {
  stop();
  vi.restoreAllMocks();
});

const group = (id: string, title: string, names: string[], more: Partial<FoundGroup> = {}) => ({
  ...{ id, title, icon: 'people' as const, rank: 1 },
  results: names.map((name) => ({ title: name, to: `/${id}/${name}` })),
  ...more,
});

function Place() {
  const { pathname, hash } = useLocation();
  return <p data-testid="place">{pathname + hash}</p>;
}

function NewCampaign() {
  const [name] = useState(useFilledIn('/campaigns/new'));
  return <input aria-label="Name" defaultValue={name} />;
}

function Screen() {
  const find = useFind();
  return (
    <>
      <button type="button" onClick={find.show}>
        Search
      </button>
      <input aria-label="Editor" onKeyDown={(event) => event.preventDefault()} />
      <Place />
      <Routes>
        <Route path="/campaigns/new" element={<NewCampaign />} />
        <Route path="*" element={null} />
      </Routes>
      <Find {...{ find, menu: useMenu([]), plugins: [] }} />
    </>
  );
}

async function open(permissions?: string[], language = 'en') {
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  const user: CurrentUser = {
    ...{ id: '1', name: 'Noor', email: 'noor@example.com', roleId: '1', role: 'Editor' },
    admin: !permissions,
    may: (key) => !permissions || permissions.includes(key),
  };
  root.render(
    <LanguageProvider language={language}>
      <UserContext value={user}>
        <MemoryRouter initialEntries={['/campaigns']}>
          <Screen />
        </MemoryRouter>
      </UserContext>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
  };
  // Before that, nothing listens to the keys.
  await expect.element(page.getByRole('button', { name: 'Search' })).toBeVisible();
}

const shortcut = isMac ? '{Meta>}k{/Meta}' : '{Control>}k{/Control}';
const field = page.getByRole('combobox');
/** What it says also has the second line, and what Enter does. */
const option = (name: string | RegExp) => page.getByRole('option', { name, exact: false });
const options = () => page.getByRole('option').elements();
const place = page.getByTestId('place');

test('the keys open and close it, but an editor that uses them comes first', async () => {
  await open();
  await userEvent.click(page.getByRole('button', { name: 'Search' }));
  await expect.element(field).toHaveFocus();
  await userEvent.keyboard(shortcut);
  await expect.element(field).not.toBeInTheDocument();
  await expect.element(page.getByRole('button', { name: 'Search' })).toHaveFocus();
  await userEvent.keyboard(shortcut);
  await expect.element(field).toHaveFocus();
  await userEvent.keyboard('{Escape}');
  await expect.element(page.getByRole('button', { name: 'Search' })).toHaveFocus();

  await userEvent.click(page.getByLabelText('Editor'));
  await userEvent.keyboard(shortcut);
  await expect.element(field).not.toBeInTheDocument();
});

test('it is empty each time it opens, and then has the screens and what someone can start', async () => {
  await open(['campaigns.view', 'emails.view', 'emails.edit']);
  await userEvent.keyboard(shortcut);
  await expect.element(option('Dashboard')).toBeVisible();
  expect(options().map((option) => option.textContent.replace('Open', '').trim())).toEqual([
    ...['Dashboard', 'Campaigns', 'Emails', 'Library', 'New email'],
  ]);
  await userEvent.keyboard('ja');
  await userEvent.keyboard('{Escape}');
  await userEvent.keyboard(shortcut);
  await expect.element(field).toHaveValue('');
  await expect.element(option('Campaigns')).toBeVisible();
});

test('only what someone typed last counts, and Enter waits for it', async () => {
  let answerLate = () => {};
  answers = {
    ja: () =>
      new Promise((done) => {
        answerLate = () => done([group('contacts', 'Contacts', ['Jacob'])]);
      }),
    jan: async () => [group('contacts', 'Contacts', ['Jan', 'Janneke'])],
  };
  await open();
  await userEvent.keyboard(shortcut);
  await userEvent.keyboard('ja');
  await vi.waitFor(() => expect(asked).toEqual(['ja']));
  await userEvent.keyboard('n{Enter}');
  await expect.element(place).toHaveTextContent('/contacts/Jan');
  answerLate();
  expect(asked).toEqual(['ja', 'jan']);

  await userEvent.keyboard(shortcut);
  await userEvent.keyboard('jan');
  await expect.element(option('Janneke')).toBeVisible();
  await expect.element(page.getByText('2 results').first()).toBeInTheDocument();
  expect(place.element().textContent).not.toContain('search');
});

test('the last line opens the list with the search, and says which part is missing', async () => {
  const list = {
    ...{ text: 'All contacts with “{typed}”', texts: { nl: 'Alle contacten met “{typed}”' } },
    to: '/contacts#search={typed}',
  };
  answers['a & b'] = async () => [
    group('contacts', 'Contacts', ['A & B'], { list }),
    group('shop:orders', 'Orders', [], { failed: true }),
  ];
  await open();
  await userEvent.keyboard(shortcut);
  await userEvent.fill(field, 'a & b');
  await expect
    .element(page.getByText('These could not be searched: Orders.', { exact: false }))
    .toBeVisible();
  await userEvent.click(option('All contacts with “a & b”'));
  await expect.element(place).toHaveTextContent('/contacts#search=a%20%26%20b');
});

test('without an answer, the screens and settings are still there', async () => {
  answers.zone = () => Promise.reject(new Error('Broken'));
  await open();
  await userEvent.keyboard(shortcut);
  await userEvent.keyboard('zone');
  await expect
    .element(page.getByText('The search does not work now', { exact: false }))
    .toBeVisible();
  await expect.element(option('Time zone')).toBeVisible();
});

test('settings are found by their name in your own language, when you may see them', async () => {
  await open(undefined, 'nl');
  await userEvent.keyboard(shortcut);
  await userEvent.keyboard('tijdzone');
  await expect.element(option('Tijdzone Instellingen')).toBeVisible();
  await expect.element(page.getByText('Instellingen, Algemeen')).toBeVisible();
  stop();

  await open(['campaigns.view']);
  await userEvent.keyboard(shortcut);
  await userEvent.keyboard('time zone');
  await expect.element(page.getByText('Nothing found. Try fewer letters.')).toBeVisible();
  expect(options()).toEqual([]);
  await userEvent.fill(field, 'passkeys');
  await expect.element(option('Passkeys')).toBeVisible();
});

test('a new campaign starts with the name, once', async () => {
  await open();
  await userEvent.keyboard(shortcut);
  await userEvent.keyboard('new campaign Open day');
  await expect.element(page.getByText('1 result').first()).toBeInTheDocument();
  await userEvent.click(option('New campaign “Open day”'));
  await expect.element(page.getByLabelText('Name')).toHaveValue('Open day');
  await expect.element(place).toHaveTextContent('/campaigns/new');
});

test('on a phone, going back closes it', async () => {
  await page.viewport(390, 800);
  answers.jan = async () => [group('contacts', 'Contacts', ['Jan'])];
  await open();
  await userEvent.click(page.getByRole('button', { name: 'Search' }));
  await expect.element(field).toHaveFocus();
  await userEvent.click(page.getByRole('button', { name: 'Close' }));
  await expect.element(field).not.toBeInTheDocument();
  await userEvent.click(page.getByRole('button', { name: 'Search' }));
  // It opens as a step in the history, which takes a moment.
  await expect.element(field).toHaveFocus();
  await userEvent.keyboard('jan');
  await userEvent.click(option(/^Jan$/));
  await expect.element(place).toHaveTextContent('/contacts/Jan');
  await expect.element(field).not.toBeInTheDocument();
});
