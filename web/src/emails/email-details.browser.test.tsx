import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import type { Content } from '../../../server/src/email-content.ts';
import '../style.css';
import type { Json } from '../../../server/src/testing-json.ts';
import { noCategories } from '../categories/testing.ts';
import { sure } from '../sure.ts';
import { EmailPage } from './email-page.tsx';
import { NewEmail } from './new-email.tsx';

let stop = () => {};
afterEach(() => stop());

const words = (text: string) => [{ type: 'text' as const, text }];
const draft: Content = {
  ...{ format: 3, preview: words('Eight new courses') },
  subject: [
    { type: 'text', text: 'Hi ' },
    { type: 'field', field: 'contact:first_name', fallback: 'you' },
  ],
  utm: { source: 'newsletter', medium: 'email', campaign: 'spring' },
  blocks: [{ id: 'a', type: 'button', text: words('Go'), link: 'https://school.example/join#top' }],
};
const email = {
  ...{ id: '', name: 'Spring', draft, revision: 'r1', publishedRevision: null, problems: [] },
  ...{ changedAt: new Date().toISOString(), changedById: null, changedBy: null, versions: [] },
  people: { sample: { 'contact:first_name': 'Robin', 'contact:last_name': 'Bell' }, nobody: {} },
  senders: [
    {
      ...{ id: 'school', name: 'The School', address: 'news@school.example' },
      service: { title: 'Mailjet' },
    },
  ],
  usualSender: 'school',
  ...{ wasSent: false, usualOpens: 'totals' },
};
const colors = [{ key: 'main', name: 'Main', value: '#1f5c45' }];
const themes = {
  themes: [
    { id: null, theme: { name: 'Vocator', colors }, isDefault: false, templates: [] },
    {
      ...{ id: 'meadow', theme: { name: 'Meadow', colors }, isDefault: true },
      templates: [{ id: 'news', name: 'Newsletter' }],
    },
  ],
  saved: [
    { id: 'mine', name: 'Reminder', theme: 'Meadow', usedTheme: 'meadow', maker: 'Lotte' },
    { id: 'plain', name: 'Plain one', theme: null, usedTheme: null, maker: 'Lotte' },
    { id: 'old', name: 'Old one', theme: 'Gone', usedTheme: 'gone', themeIsDeleted: true },
  ],
};

let visits = 0;
function open(screen: 'page' | 'new', change: Partial<typeof email> = {}) {
  const id = `email-${++visits}`;
  const sent: { method: string; url: string; body: Json }[] = [];
  vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
    if (String(input).includes('/categories/')) {
      return Response.json(noCategories);
    }
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (url.includes('/entries/search')) {
      const contact = { id: 'c', name: 'Sanne' };
      const entries = [{ id: 'e1', createdAt: '2026-12-01T10:00:00Z', answers: [], contact }];
      return Response.json({ entries });
    }
    if (url.endsWith('/forms')) {
      return Response.json([{ id: 'f', name: 'Brochure', entries: 1 }]);
    }
    if (method !== 'GET') {
      sent.push({ method, url, body: JSON.parse(String(sure(init).body)) });
      return Response.json({ id: 'made', problems: [] });
    }
    if (url.includes('/inbox?')) {
      return Response.json({ subject: 'Hi Sanne', preview: '••••', hides: true });
    }
    if (url.includes('/contacts/search')) {
      return Response.json({ contacts: [] });
    }
    if (url.endsWith('/themes')) {
      return Response.json(themes);
    }
    if (url.endsWith(`/emails/${id}`)) {
      return Response.json({ ...email, id, ...change });
    }
    return Response.json([]);
  });
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[screen === 'page' ? `/emails/${id}` : '/new']}>
        <UserContext value={{ may: () => true } as unknown as CurrentUser}>
          <Routes>
            <Route path="/emails/made" element="Made" />
            <Route path="/emails/:id" element={<EmailPage canEmail />} />
            <Route path="/new" element={<NewEmail onClose={() => {}} />} />
          </Routes>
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

const saved = (sent: ReturnType<typeof open>) =>
  sent.filter(({ method }) => method === 'PUT').at(-1);
const inbox = () => page.getByRole('region', { name: 'In the inbox' });
const inboxText = () => inbox().element().textContent;
const campaign = () => page.getByRole('textbox', { name: /^Campaign/ });

test('the inbox shows the sender and what someone writes, with merge tags or filled in', async () => {
  open('page');
  await expect.element(page.getByText('news@school.example', { exact: false })).toBeVisible();
  await expect.poll(inboxText).toMatch(/The School/);
  await expect.poll(inboxText).toMatch(/Hi {{contact:first_name\|you}}/);
  await page.getByRole('textbox', { name: 'Preview text' }).click();
  await userEvent.keyboard('{Control>}{End}{/Control}{End} now');
  await expect.poll(inboxText).toMatch(/Eight new courses now/);
  await page.getByRole('combobox', { name: 'Shown with' }).click();
  await page.getByRole('option', { name: /Robin Bell/ }).click();
  await expect.poll(inboxText).toMatch(/Hi Robin/);
  await inbox().getByRole('button', { name: 'Computer' }).click();
  await expect.poll(inboxText).toMatch(/Hi Robin Eight new courses now/);
});

test('without a sender it says what to do', async () => {
  open('page', { senders: [], usualSender: null } as object);
  await expect.element(page.getByText('No sender yet')).toBeVisible();
});

test('chooses another sender, which the inbox shows, or goes back to the default', async () => {
  const [school] = email.senders;
  const shop = { ...sure(school), id: 'shop', name: 'The Shop', address: 'shop@school.example' };
  const sent = open('page', { senders: [sure(school), shop] });
  const choose = async (name: string) => {
    await page.getByRole('combobox', { name: 'Sender' }).click();
    await page.getByRole('option', { name, exact: true }).click();
  };
  await choose('The Shop');
  await expect.element(page.getByText('shop@school.example', { exact: false })).toBeVisible();
  await expect.poll(inboxText).toMatch(/The Shop/);
  await expect.poll(() => saved(sent)?.body.content.sender).toBe('shop');
  await choose('The School (default)');
  await expect.poll(inboxText).toMatch(/The School/);
  await expect.poll(() => 'sender' in (saved(sent)?.body.content ?? { sender: 1 })).toBe(false);
});

test('the campaign follows the name until someone writes their own', async () => {
  const sent = open('page');
  await expect.element(campaign()).toHaveValue('spring');
  await expect
    .element(page.getByText(/^school.example\/join/))
    .toHaveTextContent(
      'school.example/join?utm_source=newsletter&utm_medium=email&utm_campaign=spring#top',
    );
  const rename = async (name: string) => {
    await page.getByRole('button', { name: 'Rename' }).click();
    await page.getByRole('dialog').getByRole('textbox', { name: 'Name' }).fill(name);
    await page.getByRole('dialog').getByRole('button', { name: 'Rename' }).click();
  };
  await rename('   ');
  await expect.element(page.getByText('Give the email a name.')).toBeVisible();
  await page.getByRole('dialog').getByRole('textbox', { name: 'Name' }).fill('Late spring');
  await page.getByRole('dialog').getByRole('button', { name: 'Rename' }).click();
  await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('Late spring');
  await expect.element(campaign()).toHaveValue('late-spring');

  await campaign().fill('mine');
  await rename('Summer');
  await expect.element(campaign()).toHaveValue('mine');
  await vi.waitFor(() =>
    expect(saved(sent)?.body).toMatchObject({
      ...{ name: 'Summer', content: { utm: { campaign: 'mine' } } },
    }),
  );
  await page.getByRole('button', { name: 'Follow the name' }).click();
  await expect.element(campaign()).toHaveValue('summer');
  await expect.element(campaign()).toHaveFocus();
});

test('term and content are there when someone wants them, and empty tags go away', async () => {
  const sent = open('page');
  await page.getByRole('button', { name: 'Add term or content' }).click();
  await expect.element(page.getByRole('textbox', { name: /^Term/ })).toHaveFocus();
  await userEvent.keyboard('clay');
  for (const name of [/^Source/, /^Medium/, /^Campaign/]) {
    await page.getByRole('textbox', { name }).fill('');
  }
  await vi.waitFor(() => expect(saved(sent)?.body.content.utm).toEqual({ term: 'clay' }));
  await page.getByRole('textbox', { name: /^Term/ }).fill('');
  await expect.element(page.getByText(/a link stays as it is/)).toBeVisible();
  await vi.waitFor(() => expect(saved(sent)?.body.content).not.toHaveProperty('utm'));
});

test('a new email starts with the default theme, and shows the templates of a theme', async () => {
  const sent = open('new');
  const theme = page.getByRole('combobox', { name: 'Theme' });
  await expect.element(theme).toHaveTextContent('Meadow');
  await expect.element(page.getByText('Newsletter', { exact: true })).toBeVisible();
  const titles = () =>
    page
      .getByRole('radio')
      .elements()
      .map((radio) => sure(radio.closest('label')).textContent)
      .filter((title) => !/^(Marketing|Service) email/.test(title));
  expect(titles()).toEqual([
    ...['Empty', 'NewsletterFrom the theme'],
    ...[expect.stringMatching(/^ReminderSaved by .Lotte/), expect.stringMatching(/^Old one.Gone/)],
  ]);
  await page.getByText('Newsletter', { exact: true }).click();
  await theme.click();
  await page.getByRole('option', { name: 'No theme' }).click();
  expect(titles()).toHaveLength(3);
  // The template of the other theme is not chosen any more.
  await expect.element(page.getByRole('radio', { name: 'Empty' })).toBeChecked();
  await page.getByRole('textbox', { name: 'Name' }).fill('Autumn');
  await expect.element(page.getByRole('radio', { name: /^Marketing email/ })).toBeChecked();
  await page.getByText('Service email', { exact: true }).click();
  await page.getByRole('button', { name: 'Make email' }).click();
  await expect.element(page.getByText('Made')).toBeVisible();
  expect(sent.map(({ body }) => body)).toEqual([{ name: 'Autumn', kind: 'service', theme: null }]);
});

test('a test can have the answers of a real entry, when the email uses them', async () => {
  const subject = [{ type: 'field' as const, field: 'entry:course', fallback: '' }];
  const sent = open('page', { draft: { ...draft, subject } });
  await page.getByRole('button', { name: 'Send a test' }).click();
  await page.getByRole('combobox', { name: 'Answers of a form' }).click();
  await page.getByRole('option', { name: 'Brochure' }).click();
  // First it has to be clear whose answers.
  const send = page.getByRole('dialog').getByRole('button', { name: 'Send', exact: true });
  await expect.element(send).toBeDisabled();
  await page.getByRole('button', { name: /^Entry/ }).click();
  await page.getByRole('option', { name: /Sanne/ }).click();
  await page.getByRole('textbox', { name: 'Send it to' }).fill('me@school.example');
  await send.click();
  await vi.waitFor(() =>
    expect(sent.at(-1)).toMatchObject({ body: { to: 'me@school.example', entry: 'e1' } }),
  );
});

test('under Advanced, an email can count opens and clicks in its own way', async () => {
  const sent = open('page');
  const advanced = page.getByRole('button', { name: /^Advanced/ });
  await expect
    .element(advanced)
    .toHaveTextContent('AdvancedOpens: only totals (default) · Clicks: followed');
  await advanced.click();
  await page.getByRole('combobox', { name: 'Opens' }).click();
  await page.getByRole('option', { name: 'Per person' }).click();
  await page.getByRole('checkbox', { name: /^Follow clicks/ }).click();
  await expect
    .poll(() => saved(sent)?.body.content)
    .toMatchObject({ opens: 'person', clicks: false });
  await advanced.click();
  await expect
    .element(advanced)
    .toHaveTextContent('AdvancedOpens: per person · Clicks: not followed');
  // Back to the default leaves nothing behind.
  await advanced.click();
  await page.getByRole('combobox', { name: 'Opens' }).click();
  await page.getByRole('option', { name: 'Only totals (default)' }).click();
  await page.getByRole('checkbox', { name: /^Follow clicks/ }).click();
  await expect.poll(() => Object.keys(sure(saved(sent)).body.content)).not.toContain('clicks');
  expect(Object.keys(sure(saved(sent)).body.content)).not.toContain('opens');
});

test('extra data gives merge tags, and shows its example in the inbox', async () => {
  const subject = [{ type: 'field' as const, field: 'data:order_number', fallback: '' }];
  const sent = open('page', { draft: { ...draft, subject } });
  await page.getByRole('button', { name: 'Add extra data' }).click();
  // The place to type is ready.
  await expect.element(page.getByRole('textbox', { name: 'Name' }).last()).toHaveFocus();
  await userEvent.keyboard('Order número');
  const row = page.getByRole('group', { name: 'order_numero' });
  await expect.element(row.getByRole('textbox', { name: 'Name' })).toHaveValue('order_numero');
  await row.getByRole('textbox', { name: 'Name' }).fill('order_number');
  await page.getByRole('textbox', { name: 'Example' }).fill('1042');
  const data = [{ name: 'order_number', example: '1042' }];
  await expect.poll(() => saved(sent)?.body.content.data).toEqual(data);
  await page.getByRole('combobox', { name: 'Shown with' }).click();
  await page.getByRole('option', { name: /Robin Bell/ }).click();
  await expect.poll(inboxText).toMatch(/1042/);

  // The second one with the same name is not saved.
  await page.getByRole('button', { name: 'Add extra data' }).click();
  await expect.element(page.getByRole('textbox', { name: 'Name' }).last()).toHaveFocus();
  await userEvent.keyboard('order_number');
  await expect.element(page.getByText('There is already extra data with this name.')).toBeVisible();
  expect(sure(saved(sent)).body.content.data).toEqual(data);
  await page.getByRole('button', { name: 'Delete order_number' }).last().click();
  await page.getByRole('button', { name: 'Delete order_number' }).click();
  await expect.element(page.getByRole('button', { name: 'Add extra data' })).toHaveFocus();
  await expect.poll(() => Object.keys(sure(saved(sent)).body.content)).not.toContain('data');
});
