import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import type { Content } from '../../../server/src/email-content.ts';
import '../style.css';
import type { Json } from '../../../server/src/testing-json.ts';
import { noCategories } from '../categories/testing.ts';
import { sure } from '../sure.ts';
import { EmailPage } from './email-page.tsx';
import type { PublishWarning } from './publish.tsx';

let stop = () => {};
afterEach(() => stop());

const words = (text: string) => [{ type: 'text' as const, text }];
const draft: Content = {
  ...{ format: 3, preview: [], subject: words('Hi') },
  blocks: [{ id: 'a', type: 'button', text: words('Go'), link: 'https://school.example/join' }],
};
const email = {
  ...{ name: 'Spring', kind: 'marketing', draft, revision: 'r1', publishedRevision: null },
  ...{ problems: [], changedAt: new Date().toISOString(), changedById: null, changedBy: null },
  ...{ versions: [], people: { sample: {}, nobody: {} }, senders: [], usualSender: null },
  ...{ wasSent: false, usualOpens: 'totals' },
};
const contact = {
  ...{ id: 'contact', title: 'Contact', titles: {} },
  fields: [
    { id: 'contact:first_name', title: 'First name', titles: {} },
    { id: 'contact:city', title: 'City', titles: {} },
  ],
};
const noName: PublishWarning = {
  ...{ kind: 'no-default', keys: ['no-default:contact:first_name'] },
  fields: [{ field: 'contact:first_name', at: 'subject' }],
};
const tooLarge: PublishWarning = {
  ...{ kind: 'too-large', keys: ['too-large'], size: 118 * 1024, at: 'blocks' },
};
const ofPlugin: PublishWarning = {
  ...{ kind: 'plugin', keys: ['shop:sale'], plugin: 'Shop', at: 'preview' },
  text: 'The sale is over.',
};
const openLink: PublishWarning = {
  ...{ kind: 'open-link', keys: ['open-link:contact:city:f'], at: 'a' },
  ...{ field: 'contact:city', forms: ['Shops', 'Contact us'] },
};

let visits = 0;
/** Gives what was sent to publish. Every time that someone looks, the next warnings are there. */
function open(...warnings: PublishWarning[][]) {
  const id = `publish-${++visits}`;
  const sent: Json[] = [];
  let now: PublishWarning[] = [];
  vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
    if (String(input).includes('/categories/')) {
      return Response.json(noCategories);
    }
    const url = String(input);
    if (url.endsWith('/warnings')) {
      now = warnings.shift() ?? now;
      return Response.json(now);
    }
    if (url.endsWith('/publish')) {
      const body = JSON.parse(String(sure(init).body));
      sent.push(body);
      const next = (warnings[0] ?? now).flatMap(({ keys }) => keys);
      return next.every((key) => body.seen.includes(key))
        ? Response.json({ id: 'v', number: 1 }, { status: 201 })
        : Response.json({ code: 'new-warnings', error: 'New' }, { status: 409 });
    }
    if (url.endsWith('/merge-sources')) {
      return Response.json([contact]);
    }
    if (url.endsWith('/pages')) {
      return Response.json({ pages: [], publicUrl: '' });
    }
    return Response.json(url.endsWith(`/emails/${id}`) ? { ...email, id } : []);
  });
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[`/emails/${id}`]}>
        <UserContext value={{ may: () => true } as unknown as CurrentUser}>
          <Routes>
            <Route path="/emails/:id" element={<EmailPage canEmail />} />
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

const dialog = () => page.getByRole('dialog');
const choose = (name: string) => dialog().getByRole('button', { name, exact: true }).click();
const startPublishing = () => page.getByRole('button', { name: 'Publish', exact: true }).click();

test('without warnings, publishing asks only what is new', async () => {
  const sent = open([]);
  await startPublishing();
  await expect.element(dialog()).toHaveAccessibleName('Publish version 1');
  await choose('Publish');
  await expect.poll(() => sent).toEqual([{ revision: 'r1', note: '', seen: [] }]);
  await expect.element(dialog()).not.toBeInTheDocument();
});

test('shows all warnings, and publishes only after Publish anyway', async () => {
  const sent = open([noName, tooLarge, ofPlugin]);
  await startPublishing();
  await expect.element(dialog()).toHaveAccessibleName('Publish version 1 with warnings?');
  const text = sure(dialog().element().textContent).replace(/[\u2068\u2069]/g, '');
  expect(text).toContain(
    'First name has no default text. Whoever has no First name gets an empty space there.',
  );
  expect(text).toContain(
    'This email is 118 KB. Gmail cuts off the end above about 102 KB, so people may not see the unsubscribe link.',
  );
  expect(text).toContain('Shop: The sale is over.');

  await choose('Go back');
  await expect.element(dialog()).not.toBeInTheDocument();
  expect(sent).toEqual([]);

  await startPublishing();
  await dialog().getByRole('textbox', { name: 'What is new' }).fill('Prices');
  await choose('Publish anyway');
  const seen = ['no-default:contact:first_name', 'too-large', 'shop:sale'];
  await expect.poll(() => sent).toEqual([{ revision: 'r1', note: 'Prices', seen }]);
});

test('a link goes to the place in the email without publishing', async () => {
  const both = { ...noName, fields: [...noName.fields, { field: 'contact:city', at: 'a' }] };
  const sent = open([both as PublishWarning]);
  await startPublishing();
  await dialog()
    .getByRole('button', { name: /First name/ })
    .click();
  await expect.element(dialog()).not.toBeInTheDocument();
  await expect.element(page.getByRole('textbox', { name: 'Subject' })).toHaveFocus();

  // This one is on another tab.
  await startPublishing();
  await dialog().getByRole('button', { name: /City/ }).click();
  await expect.element(dialog()).not.toBeInTheDocument();
  await expect
    .poll(() => document.activeElement?.closest('[data-name]')?.getAttribute('data-name'))
    .toBe('a');
  expect(sent).toEqual([]);
});

test('a warning names the forms that say where a link goes', async () => {
  open([openLink]);
  await startPublishing();
  await expect.element(dialog().getByText(/says where a link goes/)).toBeVisible();
  const text = (dialog().element().textContent ?? '').replace(/[\u2068\u2069]/g, '');
  expect(text).toContain(
    'City says where a link goes, and anyone can fill it in with the forms Shops and Contact us.',
  );
});

test('a warning that is new since someone looked shows first', async () => {
  const sent = open([], [tooLarge]);
  await startPublishing();
  await dialog().getByRole('textbox', { name: 'What is new' }).fill('Prices');
  await choose('Publish');
  await expect.element(dialog().getByText(/This email is 118 KB/)).toBeVisible();
  await expect.element(dialog().getByText(/There are new warnings/)).toBeVisible();
  await choose('Publish anyway');
  await expect
    .poll(() => sent.map(({ note, seen }) => [note, seen]))
    .toEqual([
      ['Prices', []],
      ['Prices', ['too-large']],
    ]);
});
