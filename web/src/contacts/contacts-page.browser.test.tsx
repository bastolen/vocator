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

async function open({ start = '/contacts', width = 1280, language = 'en' } = {}) {
  await page.viewport(width, 800);
  vi.spyOn(window, 'fetch').mockImplementation(async (url, options) => {
    if (String(url).endsWith('/bulk') && !options?.body) {
      return Response.json([]);
    }
    if (String(url).endsWith('/about')) {
      return Response.json({ ...about, hasAnonymous: true });
    }
    const { anonymous, query } = JSON.parse(options?.body as string);
    const total = query ? 3 : anonymous ? 70_158 : 50_135;
    const contact = { id: 'one', firstName: 'Anna', lastName: null, email: null, phone: null };
    const contacts = [{ ...contact, externalId: '1', known: true, tags: [], fields: {} }];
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
  const visitors = page.getByRole('switch', { name: 'Show anonymous visitors' });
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
