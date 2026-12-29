import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import '../style.css';
import type { Json } from '../../../server/src/testing-json.ts';
import { sure } from '../sure.ts';
import { ImportPage } from './import-page.tsx';

const user = { may: () => true } as unknown as CurrentUser;
const standard = ['first_name', 'last_name', 'email', 'phone', 'external_id'];
const groups = [{ id: 'a', title: '', fields: standard }];
const about = { owners: [], tags: [], groups, fields: [], maySeeSensitive: true, columns: null };
const counts = { added: 0, updated: 0, same: 0, skipped: 0, duplicates: 0, reasons: [] };
const ready = {
  ...{ id: 'one', name: 'students.csv', userName: 'Lotte', status: 'ready', problem: null },
  ...{
    columns: 2,
    lines: 3,
    startedAt: null,
    workedMs: 0,
    settings: null,
    total: 3,
    done: 0,
    checked: null,
    result: null,
  },
  ...{ createdAt: '2026-12-24T12:00:00Z', finishedAt: null, daysToSee: 90, hoursToFinish: 24 },
  mayChange: true,
  sample: [
    ['Voornaam', 'Contact address'],
    ['Ada', 'ada@example.com'],
  ],
};

const person = (id: string, firstName: string) => ({
  ...{ id, firstName, lastName: null, email: 'family@example.com', externalId: null },
});
const reasons = [{ kind: 'email', fields: [{ name: 'email', match: 'exact' }] }];
const pairs = [
  {
    ...{ number: 2, state: 'open', mayMerge: true, reasons },
    contacts: [person('a', 'Ada'), person('b', 'Bo')],
  },
  {
    ...{ number: 5, state: 'merged', mayMerge: false, reasons },
    contacts: [person('c', 'Cas'), person('c', 'Cas')],
  },
  {
    number: 7,
    state: 'deleted',
    mayMerge: false,
    reasons: [],
    contacts: [person('d', 'Dex'), null],
  },
];

let stop = () => {};
afterEach(() => stop());

/** Shows the import, and answers with the next one of `answers` each time that something is sent. */
async function open(first: object, ...answers: object[]) {
  await page.viewport(1280, 900);
  let shown = first;
  let fields: object[] = [];
  let segments: object[] = [{ id: 's', name: 'Newsletter' }];
  const sent: { url: string; body?: unknown }[] = [];
  vi.spyOn(window, 'fetch').mockImplementation(async (url, options) => {
    if (String(url).endsWith('/about')) {
      const added = { id: 'b', title: 'Added', fields: fields.map((field: Json) => field.name) };
      return Response.json({ ...about, fields, groups: [...groups, added] });
    }
    if (String(url).includes('/skipped')) {
      const row = { number: 4, who: 'Maud', problem: 'check-input', field: 'email', value: 'maud' };
      return Response.json({ rows: [row], more: false });
    }
    if (String(url).includes('/duplicates')) {
      return Response.json({ pairs, more: false });
    }
    if (String(url).endsWith('/segments')) {
      if (!options?.body) {
        return Response.json(segments);
      }
      segments = [...segments, { id: 'n', name: JSON.parse(options.body as string).name }];
      return Response.json({ id: 'n' }, { status: 201 });
    }
    if (String(url).endsWith('/contact-fields')) {
      const { name, title } = JSON.parse(sure(options).body as string);
      fields = [{ name, title, type: 'text', groupId: 'b', sensitive: false }];
      return new Response(null, { status: 204 });
    }
    if (options?.method === 'POST' || options?.body) {
      const body = options.body ? JSON.parse(options.body as string) : undefined;
      sent.push({ url: String(url), body });
      shown = answers.shift() ?? shown;
      return new Response(null, { status: 204 });
    }
    return Response.json(shown);
  });
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  const router = createMemoryRouter([{ path: '/contacts/import/:id', element: <ImportPage /> }], {
    initialEntries: ['/contacts/import/one'],
  });
  root.render(
    <LanguageProvider>
      <UserContext value={user}>
        <RouterProvider router={router} />
      </UserContext>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
  return sent;
}

test('matches the columns, checks and imports', async () => {
  const reasons = [{ problem: 'check-input', field: 'email', count: 1, rows: [4] }];
  const checked = { ...counts, added: 2, skipped: 1, reasons };
  const sent = await open(
    ready,
    { ...ready, status: 'checked', checked },
    { ...ready, status: 'done', result: checked, sample: [] },
  );
  const first = page.getByRole('button', { name: /Voornaam.* goes to/ });
  await expect.element(first).toHaveTextContent('First name');

  // New people need an email address or external ID, and no column has one yet.
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await expect.element(page.getByText(/^Choose the column with the email/)).toBeVisible();
  expect(sent).toEqual([]);

  await page.getByRole('button', { name: /Contact address.* goes to/ }).click();
  await page.getByRole('option', { name: 'Email', exact: true }).click();
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  await expect.element(page.getByText('This is not a valid email address')).toBeVisible();
  expect(sent[0]).toMatchObject({
    url: expect.stringContaining('/imports/one/check'),
    body: { titles: true, columns: ['firstName', 'email'], mode: 'both', tags: [] },
  });

  await page.getByRole('button', { name: 'Import 2 contacts' }).click();
  await expect.element(page.getByRole('link', { name: 'See all imported contacts' })).toBeVisible();
  expect(sent[1]?.url).toContain('/imports/one/start');
  await expect.element(page.getByRole('cell', { name: 'Maud' })).toBeVisible();
});

test('shows the possible duplicates that it caused', async () => {
  await open({ ...ready, status: 'done', result: { ...counts, updated: 3, duplicates: 3 } });
  await page.getByRole('button', { name: 'See which ones' }).click();
  await expect
    .element(page.getByRole('link', { name: 'Ada' }))
    .toHaveAttribute('href', '/contacts/a');
  await expect.element(page.getByText('Same: Email').first()).toBeVisible();
  await expect
    .element(page.getByRole('link', { name: /Merge .*Ada.* and .*Bo.*, row 2/ }))
    .toHaveAttribute('href', '/contacts/merge/a/b');
  await expect.element(page.getByText('Merged', { exact: true })).toBeVisible();
  await expect.element(page.getByText('Deleted contact')).toBeVisible();
});

test('shows how far it is, and stops', async () => {
  const result = { ...counts, added: 1 };
  const running = { ...ready, status: 'running', done: 1, result };
  const sent = await open(running, { ...running, status: 'stopped' });
  await expect.element(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect.element(page.getByText('The import stopped.')).toBeVisible();
  await expect.element(page.getByRole('button', { name: 'Go on' })).toBeVisible();
  expect(sent[0]?.url).toContain('/imports/one/stop');
});

test('a colleague only sees how far it is and what happened', async () => {
  const theirs = { ...ready, mayChange: false, sample: [] };
  await open({ ...theirs, status: 'running', done: 1, result: { ...counts, added: 1 } });
  await expect.element(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
  await expect.element(page.getByText(/, by .*Lotte/)).toBeVisible();
  await expect.element(page.getByRole('button', { name: 'Stop' })).not.toBeInTheDocument();
  stop();

  await open(theirs);
  await expect.element(page.getByText('This import did not start yet.')).toBeVisible();
  await expect.element(page.getByText(/Only .*Lotte.* or an administrator/)).toBeVisible();
  stop();

  await open({ ...theirs, status: 'stopped', result: { ...counts, added: 1 } });
  await expect.element(page.getByText('The import stopped.')).toBeVisible();
  await expect.element(page.getByRole('button', { name: 'Go on' })).not.toBeInTheDocument();
});

test('makes a new field for a column, without a check of the file', async () => {
  const sent = await open(ready);
  const column = page.getByRole('button', { name: /Contact address.* goes to/ });
  await column.click();
  await page.getByRole('option', { name: 'New field…' }).click();
  await expect
    .element(page.getByLabelText('Title', { exact: true }))
    .toHaveValue('Contact address');
  await page.getByRole('button', { name: 'Add field' }).click();
  await expect.element(column).toHaveTextContent('Contact address');
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  expect(sent).toEqual([]);
});

test('waits for the command with a large file, and gives a report', async () => {
  const done = {
    ...{ ...ready, status: 'done', background: true, startedAt: '2026-12-24T12:00:00Z' },
    ...{ lines: 7200, workedMs: 3_661_000, result: { ...counts, added: 7000, skipped: 200 } },
  };
  const settings = {
    ...{ titles: true, columns: ['firstName', 'email'], mode: 'both', dates: 'day', tags: [] },
  };
  const large = { ...ready, settings, isLarge: true };
  const waiting = { ...large, status: 'running', waiting: true, done: 0, total: 7200 };
  const sent = await open(large, waiting, done);
  await page.getByRole('button', { name: 'Run in background' }).click();
  await expect.element(page.getByText('vocator import:run')).toBeVisible();
  // The next answer comes after something is sent.
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect.element(page.getByText('1 hour, 1 minute, 1 second')).toBeVisible();
  await expect.element(page.getByText('2 rows per second')).toBeVisible();
  expect(sent[0]).toMatchObject({
    ...{ url: expect.stringContaining('/imports/one/check'), body: { background: true } },
  });
});

test('says when a file did not arrive completely', async () => {
  await open({ ...ready, status: 'uploading', source: null, sample: [] });
  await expect.element(page.getByText('The file did not arrive completely')).toBeVisible();
  await expect.element(page.getByRole('button', { name: 'Cancel import' })).toBeVisible();
});

test('makes a segment for everyone in the file, and says how many joined it', async () => {
  const segment = { id: 'n', name: 'Course' };
  const checked = { ...counts, same: 2, skipped: 1 };
  const sent = await open(
    ready,
    { ...ready, status: 'checked', checked, segment, settings: { segmentId: 'n' } },
    { ...ready, status: 'done', result: { ...checked, joined: 2 }, segment, settings: {} },
  );
  await page.getByRole('button', { name: /Contact address.* goes to/ }).click();
  await page.getByRole('option', { name: 'Email' }).click();
  const choice = page.getByRole('button', { name: /Add everyone to a segment/ });
  await choice.click();
  await page.getByRole('option', { name: 'New segment…' }).click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Course');
  await page.getByRole('button', { name: 'Make segment' }).click();
  await expect.element(choice).toHaveTextContent('Course');
  await page.getByRole('button', { name: 'Check', exact: true }).click();
  expect(sure(sent[0]).body).toMatchObject({ segmentId: 'n' });
  // Nobody changes, and they can still join it.
  await page.getByRole('button', { name: 'Import 2 contacts' }).click();
  await expect.element(page.getByText('Added to segment')).toBeVisible();
  await expect
    .element(page.getByRole('link', { name: 'Course' }))
    .toHaveAttribute('href', '/segments/n');
});
