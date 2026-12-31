import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import '../style.css';
import { ContactsPage } from './contacts-page.tsx';

const user = { may: () => true } as unknown as CurrentUser;
const about = { owners: [], tags: [], fields: [], maySeeSensitive: true, columns: null };
let stop = () => {};
afterEach(() => stop());

const donor = {
  ...{ id: 'donor-id', name: 'donor', title: 'Donor' },
  levels: [
    { id: 'low', title: 'Low', least: null },
    { id: 'high', title: 'High', least: 50 },
  ],
};
let searches: { sort: string; down: boolean }[] = [];

async function open({ start = '/contacts', width = 1280, language = 'en', scores = false } = {}) {
  searches = [];
  await page.viewport(width, 800);
  vi.spyOn(window, 'fetch').mockImplementation(async (url, options) => {
    if (String(url).endsWith('/bulk') && !options?.body) {
      return Response.json([]);
    }
    if (String(url).endsWith('/about')) {
      return Response.json({ ...about, hasAnonymous: true, ...(scores && { scores: [donor] }) });
    }
    const search = JSON.parse(options?.body as string);
    searches.push(search);
    const { anonymous, query } = search;
    const total = query ? 3 : anonymous ? 70_158 : 50_135;
    const contact = { id: 'one', firstName: 'Anna', lastName: null, email: null, phone: null };
    const one = { ...contact, externalId: '1', known: true, tags: [], fields: {} };
    const contacts = scores
      ? [
          { ...one, scores: { donor: 1052 } },
          { ...one, id: 'two', firstName: 'Bram', scores: {} },
          { ...one, id: 'three', firstName: 'Carla', scores: null },
        ]
      : [one];
    return Response.json({ contacts, total, pageSize: 50 });
  });
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider language={language}>
      <MemoryRouter initialEntries={[start]}>
        <UserContext value={user}>
          <ContactsPage />
        </UserContext>
      </MemoryRouter>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
}

test('the number under the title counts the people in the list', async () => {
  await open();
  const see = (words: string) =>
    expect.element(page.getByText(words, { exact: true })).toBeVisible();
  await see('50,135 people');
  const visitors = page.getByRole('switch', { name: 'Show anonymous contacts' });
  await visitors.click();
  await see('70,158 people');
  await page.getByRole('searchbox').fill('anna');
  await see('3 people');
  await expect.element(page.getByRole('status')).toHaveTextContent('3 contacts found');
  await page.getByRole('searchbox').fill('');
  await visitors.click();
  await see('50,135 people');
});

test.each([
  ['en', 320],
  ['nl', 320],
  ['nl', 360],
  ['nl', 390],
  ['nl', 420],
])('the buttons stay next to the title on a phone (%s, %i pixels)', async (language, width) => {
  await open({ language, width });
  const [more, add] = language === 'nl' ? ['Meer', 'Nieuw contact'] : ['More', 'New contact'];
  const title = page.getByRole('heading', { level: 1 });
  await expect.element(title).toBeVisible();
  for (const name of [more, add]) {
    const button = page.getByRole('button', { name, exact: true });
    await expect.element(button).toBeVisible();
    const { top, right } = button.element().getBoundingClientRect();
    expect(top).toBeLessThan(title.element().getBoundingClientRect().bottom);
    expect(right).toBeLessThanOrEqual(width);
  }
});

test('a score is a column with the points and the level, and the list can be in its order', async () => {
  await open({ start: '/contacts?columns=score:donor', scores: true });
  for (const name of ['1,052 High', '0 Low', 'No scores']) {
    await expect.element(page.getByRole('cell', { name, exact: true })).toBeVisible();
  }
  const header = page.getByRole('columnheader', { name: 'Donor' });
  await header.getByRole('button').click();
  await expect.poll(() => searches.at(-1)).toMatchObject({ sort: 'score:donor', down: true });
  await expect.element(header).toHaveAttribute('aria-sort', 'descending');
  await header.getByRole('button').click();
  await expect.poll(() => searches.at(-1)).toMatchObject({ sort: 'score:donor', down: false });
});

test('an address with the order of a score works, and is the usual one without that score', async () => {
  await open({ start: '/contacts?sort=score:donor-asc&columns=score:donor', scores: true });
  await expect.poll(() => searches).toMatchObject([{ sort: 'score:donor', down: false }]);
  stop();
  await open({ start: '/contacts?sort=score:donor&columns=score:donor' });
  await expect.poll(() => searches).toMatchObject([{ sort: 'activity', down: true }]);
  await expect.element(page.getByRole('row', { name: /Anna/ })).toBeVisible();
  await expect.element(page.getByRole('columnheader', { name: 'Donor' })).not.toBeInTheDocument();
});

test('on a phone, a list in the order of a score shows that score', async () => {
  await open({ start: '/contacts?sort=score:donor', scores: true, width: 390 });
  await expect.element(page.getByRole('link', { name: /Anna.*1,052 High/ })).toBeVisible();
  await expect.element(page.getByRole('link', { name: /Bram.*0 Low/ })).toBeVisible();
});
