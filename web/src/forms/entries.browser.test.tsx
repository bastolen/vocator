import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import { formAfter, formTexts } from '../../../server/src/form-content.ts';
import '../style.css';
import type { Json } from '../../../server/src/testing-json.ts';
import { sure } from '../sure.ts';
import { EntriesPage } from './entries-page.tsx';
import { EntryPage } from './entry-page.tsx';
import { PlaceButton } from './place-dialog.tsx';

let stop = () => {};
afterEach(() => stop());

const answer = (more: object) => ({ type: 'text', notKept: false, ...more });
const email = answer({
  name: 'email',
  title: 'Your email',
  type: 'email',
  value: 'ada@example.com',
});
const row = {
  ...{ id: 'e1', createdAt: new Date().toISOString(), spam: null, address: '192.0.2.1' },
  ...{ hasContact: true, contact: { id: 'c1', name: 'Ada' }, failed: true, actions: [] },
  answers: [
    email,
    answer({ name: 'course', title: 'Course', value: 'pottery', label: 'Pottery for all' }),
    answer({ name: 'old', title: null, value: 'Something old' }),
  ],
};
const found = {
  form: { id: 'f', name: 'Open day', keepDays: null },
  questions: [
    { name: 'email', title: 'Your email', type: 'email' },
    {
      ...{ name: 'course', title: 'Course', type: 'choice' },
      options: [
        { value: 'pottery', label: 'Pottery for all' },
        { value: 'drawing', label: 'Drawing' },
      ],
    },
    { name: 'old', title: null, type: null },
  ],
  ...{ entries: [row], total: 1, pageSize: 50, counts: { entries: 1, spam: 2 } },
};
const entry = {
  ...{
    ...row,
    page: 'https://school.example/open-day',
    utm: { utm_source: 'news' },
    problem: null,
  },
  form: found.form,
};

let place = '';
function Place() {
  const { pathname, search, hash } = useLocation();
  place = pathname + search + hash;
  return null;
}

const asked = vi.fn<(method: string, path: string, body?: Json) => void>();
const last = () => asked.mock.calls.findLast(([, path]) => path.endsWith('/search'))?.[2];

async function open(
  path: string,
  answers: { entry?: object; may?: (key: string) => boolean } = {},
) {
  await page.viewport(1200, 800);
  vi.spyOn(window, 'fetch').mockImplementation(async (url, init) => {
    const path = String(url);
    asked(init?.method ?? 'GET', path, init?.body && JSON.parse(String(init.body)));
    if (path.endsWith('/export')) {
      return new Response('file');
    }
    if (path.endsWith('/retry')) {
      return Response.json({ good: true });
    }
    return Response.json(path.endsWith('/search') ? found : { ...entry, ...answers.entry });
  });
  const element = document.body.appendChild(document.createElement('div'));
  const root = createRoot(element);
  root.render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[path]}>
        <UserContext value={{ may: answers.may ?? (() => true) } as unknown as CurrentUser}>
          <Place />
          <Routes>
            <Route path="/forms/:id/entries" element={<EntriesPage />} />
            <Route path="/forms/:id/entries/:entry" element={<EntryPage />} />
          </Routes>
        </UserContext>
      </MemoryRouter>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    element.remove();
    asked.mockClear();
    vi.restoreAllMocks();
  };
}
const button = (name: string | RegExp) => page.getByRole('button', { name });
const plain = () => sure(document.body.textContent).replace(/[\u2068\u2069]/g, '');

test('what someone looks for is in the address, and goes to the server', async () => {
  await open('/forms/f/entries');
  await expect.element(page.getByText('Pottery for all')).toBeVisible();
  // A question that is gone is only there for who asks for it.
  expect(plain()).not.toContain('Something old');
  await userEvent.click(button('Columns'));
  await userEvent.click(
    page.getByRole('menuitemcheckbox', { name: 'old, not in the form any more' }),
  );
  await expect.element(page.getByText('Something old')).toBeVisible();
  expect(place).toContain('columns=contact,answer.email,answer.course,answer.old');
  await userEvent.keyboard('{Escape}');

  await userEvent.click(button(/^Filter/));
  await userEvent.click(page.getByRole('combobox', { name: /^Course/ }));
  await userEvent.click(page.getByRole('option', { name: 'Drawing' }));
  await vi.waitFor(() => expect(last()).toMatchObject({ answers: { course: 'drawing' } }));
  expect(place).toContain('answer.course=drawing');
  await userEvent.fill(page.getByRole('searchbox'), 'ada');
  await vi.waitFor(() => expect(last()).toMatchObject({ query: 'ada' }));
  // A name belongs in no log, so it is in the part that a browser never sends.
  expect(place).toContain('#search=ada');
  await userEvent.click(button('Clear filter'));
  await vi.waitFor(() => expect(last()).toMatchObject({ query: '', answers: {} }));
  expect(place).not.toContain('ada');
  await userEvent.click(page.getByRole('tab', { name: /^Spam/ }));
  await vi.waitFor(() => expect(last()).toMatchObject({ spam: true }));
});

test('an entry shows what someone agreed to, and why an answer is only here', async () => {
  const consent = {
    text: 'Send me news',
    checked: true,
    linkText: 'Privacy',
    link: 'https://x.example',
  };
  const answers = [
    answer({ name: 'news', title: 'News', type: 'yes-no', value: true, consent }),
    answer({ name: 'level', title: 'Level', value: 'expert', notKept: true }),
    answer({ name: 'health', title: 'Health', value: null }),
    answer({ name: 'country', title: 'Country', value: 'NL', country: true }),
  ];
  const app = { id: 'a', name: 'Our website' };
  await open('/forms/f/entries/e1', { entry: { answers, app } });
  await expect.element(page.getByText('The box was ticked in advance.')).toBeVisible();
  const words = plain();
  expect(words).toContain('Agreed to: Send me news Privacy (https://x.example)');
  expect(words).toContain('The contact field cannot hold this answer, so it is only here.');
  expect(words).toContain('Your role does not let you see sensitive contact fields.');
  expect(words).toContain('Netherlands');
  expect(words).toContain('192.0.2.1');
  expect(words).toContain('Our website');
});

test('an entry says why an ID or email address was not used', async () => {
  const answers = [
    answer({ name: 'id', title: 'ID', value: 'x', notKept: true, whyNotKept: 'unknown' }),
    answer({
      ...{ name: 'email', title: 'Email', value: 'tom@example.com' },
      ...{ notKept: true, whyNotKept: 'other-contact' },
    }),
  ];
  await open('/forms/f/entries/e1', { entry: { answers } });
  await expect.element(page.getByText('No contact has this ID, so it was not used.')).toBeVisible();
  await expect.element(page.getByText(/This is of another contact/)).toBeVisible();
});

test('suspected spam says why, and can become a normal entry', async () => {
  await open('/forms/f/entries/e1', { entry: { spam: ['trap', 'gone:check'] } });
  await expect.element(page.getByText('This looks like spam')).toBeVisible();
  expect(plain()).toContain('A field that people do not see was filled in.');
  expect(plain()).toContain('Found by the check gone:check.');
  await userEvent.click(button('Not spam'));
  await vi.waitFor(() =>
    expect(asked).toHaveBeenCalledWith('POST', expect.stringMatching(/e1\/not-spam$/), undefined),
  );
});

test('with a campaign, someone chooses what happens there', async () => {
  const campaigns = { starts: true, hasRun: true };
  await open('/forms/f/entries/e1', { entry: { spam: ['trap'], campaigns } });
  await userEvent.click(button('Not spam'));
  await userEvent.click(page.getByRole('switch', { name: 'End the route for suspected spam' }));
  await userEvent.click(page.getByRole('dialog').getByRole('button', { name: 'Not spam' }));
  await vi.waitFor(() =>
    expect(asked).toHaveBeenCalledWith('POST', expect.stringMatching(/e1\/not-spam$/), {
      startsCampaigns: true,
      endsSpam: false,
    }),
  );
});

test('someone who may only look cannot delete it or say that it is not spam', async () => {
  await open('/forms/f/entries/e1', {
    ...{ entry: { spam: ['fast'] }, may: (key) => key.endsWith('.view') },
  });
  await expect.element(page.getByText('This looks like spam')).toBeVisible();
  await expect.element(button('Not spam')).not.toBeInTheDocument();
  await expect.element(button('Delete entry')).not.toBeInTheDocument();
});

test('the code for a website has the heading, and never the name for colleagues', async () => {
  await page.viewport(1200, 800);
  const element = document.body.appendChild(document.createElement('div'));
  const root = createRoot(element);
  stop = () => {
    root.unmount();
    element.remove();
  };
  const published = {
    ...{ format: 1 as const, texts: formTexts.en, after: formAfter.en },
    blocks: [{ id: 'h', type: 'heading' as const, level: 1 as const, text: 'Say "hi" & more' }],
  };
  const address = `${location.origin}/e/forms/f`;
  const form = {
    ...{
      id: 'f',
      name: 'Internal name',
      published,
      address,
      script: `${location.origin}/e/form.js`,
    },
    ...{ websites: [], ownHtml: false },
  };
  root.render(
    <LanguageProvider>
      <UserContext value={{ id: 'u', may: () => true } as unknown as CurrentUser}>
        <MemoryRouter>
          <PlaceButton form={form} reload={() => {}} />
        </MemoryRouter>
      </UserContext>
    </LanguageProvider>,
  );
  await userEvent.click(button('Place on a website'));
  await expect.element(page.getByText(/^<script/)).toBeVisible();
  await userEvent.click(page.getByRole('tab', { name: 'Iframe' }));
  await expect.element(page.getByText(/^<iframe/)).toBeVisible();
  expect(plain()).toContain(`<iframe src="${address}" title="Say &quot;hi&quot; &amp; more"`);
});

test('says which websites may show forms, and gives HTML to start from', async () => {
  await page.viewport(1200, 1000);
  const sent = vi.fn<(body: unknown) => void>();
  vi.spyOn(window, 'fetch').mockImplementation(async (_url, init) => {
    sent(JSON.parse(String(init?.body)));
    return Response.json({});
  });
  const element = document.body.appendChild(document.createElement('div'));
  const root = createRoot(element);
  stop = () => {
    root.unmount();
    element.remove();
  };
  const published = {
    ...{ format: 1 as const, texts: formTexts.en, after: formAfter.en },
    blocks: [{ id: 'n', type: 'text' as const, title: 'Name', name: 'name' }],
  };
  const form = {
    ...{ id: 'f', name: 'Internal name', published, address: `${location.origin}/e/forms/f` },
    ...{ script: `${location.origin}/e/form.js`, websites: ['example.com'], ownHtml: true },
  };
  const user = { id: 'u', may: () => true } as unknown as CurrentUser;
  root.render(
    <LanguageProvider>
      <UserContext value={user}>
        <MemoryRouter>
          <PlaceButton form={form} reload={() => {}} />
        </MemoryRouter>
      </UserContext>
    </LanguageProvider>,
  );
  await userEvent.click(button('Place on a website'));
  const only = /Only these websites may show your forms: example\.com\./;
  await expect.element(page.getByText(only)).toBeVisible();
  await expect
    .element(page.getByRole('link', { name: 'Change this in the settings' }))
    .toBeVisible();

  await userEvent.click(page.getByRole('tab', { name: 'Own HTML' }));
  await expect.element(page.getByText(/<input type="text" name="name">/)).toBeVisible();
  await userEvent.click(page.getByRole('switch', { name: 'Accept entries from own HTML' }));
  await vi.waitFor(() => expect(sent).toHaveBeenLastCalledWith({ ownHtml: false }));
});

test('the file has what is in the list, with the columns that someone chose', async () => {
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  await open('/forms/f/entries?failed=yes');
  await expect.element(page.getByText('Something went wrong').first()).toBeVisible();
  await userEvent.click(button('Export'));
  await userEvent.click(button('Download 1 entry'));
  await vi.waitFor(() => expect(click).toHaveBeenCalled());
  const [, path, body] = sure(asked.mock.calls.find(([, path]) => path.endsWith('/export')));
  expect(path).toContain('/forms/f/entries/export');
  expect(body).toMatchObject({ failed: true, spam: false, down: true });
  expect(body).not.toHaveProperty('page');
  expect(body.columns.map(({ id }: { id: string }) => id)).toEqual([
    ...['sent', 'contact', 'answer:email', 'answer:course'],
  ]);
});

test('only who may export or delete entries sees that', async () => {
  await open('/forms/f/entries', { may: (key) => key === 'entries.view' });
  await expect.element(page.getByText('Pottery for all')).toBeVisible();
  expect(button('Export').elements()).toHaveLength(0);
  expect(button('How long entries stay').elements()).toHaveLength(0);
});

test('someone chooses how long entries stay', async () => {
  await open('/forms/f/entries');
  await userEvent.click(button('How long entries stay'));
  await userEvent.click(page.getByRole('combobox', { name: 'Delete entries' }));
  await userEvent.click(page.getByRole('option', { name: 'After 90 days' }));
  await userEvent.click(button('Save'));
  await vi.waitFor(() =>
    expect(asked).toHaveBeenCalledWith(
      ...(['PUT', expect.stringContaining('/entries/keep'), { days: 90 }] as const),
    ),
  );
});

test('an entry says what happened after it, and someone tries it again', async () => {
  const actions = [
    {
      ...{ id: 'a', status: 'done', problem: null, about: 'Newsletter' },
      action: { id: 'a', type: 'segment', way: 'in', segment: 's' },
    },
    {
      ...{ id: 'b', status: 'failed', problem: 'no-mail', about: 'Bo' },
      action: { id: 'b', type: 'colleague', user: 'u', language: 'en' },
    },
  ];
  await open('/forms/f/entries/e1', { entry: { actions } });
  await expect.element(page.getByText('There is no mail server yet.')).toBeVisible();
  expect(plain()).toContain('Add to Newsletter');
  await userEvent.click(button('Try again'));
  await vi.waitFor(() =>
    expect(asked).toHaveBeenCalledWith('POST', expect.stringContaining('/e1/retry'), undefined),
  );
});
