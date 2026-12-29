import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import '../style.css';
import type { Columns, DashboardLayout } from '../../../server/src/dashboard-layout.ts';
import { sure } from '../sure.ts';
import { DashboardPage } from './dashboard-page.tsx';

const user = { may: () => true } as unknown as CurrentUser;
let stop = () => {};
afterEach(() => stop());

const days = Array.from({ length: 30 }, (_, index) => ({
  day: new Date(Date.UTC(2027, 0, 1 + index)).toISOString().slice(0, 10),
  contacts: index,
}));
const newContacts = {
  ...{ days, timeZone: 'UTC', some: true },
  imports: [{ day: '2027-01-10', contacts: 12_400 }],
};
const row = {
  ...{ level: 'bad', icon: 'command', action: 'Open commands', to: '/settings/server/commands' },
  ...{ text: '{command} failed', values: { command: { code: 'segment:update' } } },
};
const fresh = { age: 10, old: false, failed: false };

/** `answers` has what the server says for each part, first for what was counted and then for a new count. */
async function open(
  answers: Record<string, object[]>,
  { width = 1280, bar = true, others = [] as DashboardLayout['others'], arranged = false } = {},
) {
  await page.viewport(width, 900);
  const asked: string[] = [];
  const ids = Object.keys(answers).filter((id) => id !== 'new-contacts');
  const inTurns = [0, 1].map((side) => ids.filter((_, index) => index % 2 === side)) as Columns;
  let layout: DashboardLayout = { columns: inTurns, others, arranged };
  vi.spyOn(window, 'fetch').mockImplementation(async (url, options) => {
    const path = String(url).split('/dashboard')[1];
    if (path === undefined) {
      return Response.json([]);
    }
    if (!path) {
      return Response.json({ bar, ...layout });
    }
    if (path.startsWith('/layout')) {
      asked.push(`${sure(options).method} ${path} ${sure(options).body ?? ''}`.trim());
      if (path === '/layout/seen') {
        return new Response(null, { status: 204 });
      }
      const { columns } = sure(options).body
        ? JSON.parse(String(sure(options).body))
        : { columns: inTurns };
      const known = [...layout.columns.flat(), ...layout.others.map(({ id }) => id)];
      layout = {
        ...{ columns, arranged: sure(options).method === 'PUT' },
        others: known
          .filter((id) => !columns.flat().includes(id))
          .map((id) => ({ id, isNew: false })),
      };
      return Response.json({ bar, ...layout });
    }
    const [, , id] = path.split('/');
    asked.push(`${id} ${options?.body ?? 'last'}`);
    const left = sure(answers[sure(id)]);
    return Response.json(left.length > 1 ? left.shift() : left[0]);
  });
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <MemoryRouter>
        <UserContext value={user}>
          <DashboardPage account={null} />
        </UserContext>
      </MemoryRouter>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
  return asked;
}

test('shows the new contacts, with the same numbers in a table', async () => {
  await open({ 'new-contacts': [{ ...fresh, data: newContacts }] });
  // The busiest day has 29, which does not fit in 24 dots.
  const intro = '435 new contacts in the last 30 days, besides imports. One dot is 2 contacts.';
  await expect.element(page.getByText(intro)).toBeVisible();
  await page.getByText('Show the numbers').click();
  await expect.element(page.getByRole('row')).toHaveLength(31);
  await expect
    .element(page.getByRole('row', { name: /10 Jan|Jan 10/ }).getByText('Import: 12,400 contacts'))
    .toBeVisible();
});

test('shows old numbers right away and then the new ones', async () => {
  const old = { data: { rows: [], more: 0 }, age: 600, old: true, failed: false };
  const asked = await open(
    { attention: [old, { ...fresh, data: { rows: [row], more: 2 } }] },
    { bar: false },
  );
  await expect.element(page.getByText('segment:update failed')).toBeVisible();
  await expect.element(page.getByText('And 2 more.')).toBeVisible();
  const button = page.getByRole('link', { name: 'Open commands' });
  await expect.element(button).toHaveAttribute('href', '/settings/server/commands');
  // Several lines can have the same words on the button.
  await expect.element(button).toHaveAccessibleDescription('segment:update failed');
  expect(asked).toEqual(['attention last', 'attention {"force":false}']);
});

test('keeps the last numbers when new ones do not come, and tries again', async () => {
  const good = { ...fresh, data: { rows: [row], more: 0 } };
  const asked = await open(
    { attention: [{ ...good, age: 120 }, { ...good, age: 130, failed: true }, good] },
    { bar: false },
  );
  await expect.element(page.getByText('Updated 2 minutes ago')).toBeVisible();
  expect(asked).toEqual(['attention last']);
  await page.getByRole('button', { name: 'Update Needs attention' }).click();
  const notUpdated = page.getByText('These numbers could not be updated.');
  await expect.element(notUpdated.first()).toBeVisible();
  await expect.element(page.getByText('segment:update failed')).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect.element(notUpdated).not.toBeInTheDocument();
  await expect.element(page.getByText('Updated just now').first()).toBeVisible();
  expect(asked.slice(1)).toEqual(['attention {"force":true}', 'attention {"force":true}']);
});

test('counts again when someone comes back after five minutes, and not before', async () => {
  const answer = { ...fresh, data: { rows: [], more: 0 } };
  const asked = await open({ attention: [answer] }, { bar: false });
  await expect.element(page.getByText('Nothing needs your attention right now.')).toBeVisible();
  const comeBack = () => document.dispatchEvent(new Event('visibilitychange'));
  comeBack();
  expect(asked).toHaveLength(1);
  const now = Date.now();
  vi.spyOn(Date, 'now').mockReturnValue(now + 300_000);
  comeBack();
  await vi.waitFor(() => expect(asked).toHaveLength(2));
});

test('says it when the first count fails, and never shows an empty part', async () => {
  await open({ segments: [{ data: null, age: null, old: false, failed: true }] }, { bar: false });
  await expect.element(page.getByText(/It took too long or something went wrong/)).toBeVisible();
  await expect.element(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect.element(page.getByText('There are no segments yet.')).not.toBeInTheDocument();
});

test('a new installation starts with adding or importing contacts', async () => {
  await open({ 'new-contacts': [{ ...fresh, data: { ...newContacts, some: false } }] });
  await expect.element(page.getByRole('button', { name: 'New contact' })).toBeVisible();
  await expect
    .element(page.getByRole('link', { name: 'Import contacts' }))
    .toHaveAttribute('href', '/contacts/import');
});

test('on a phone the whole line opens what needs attention', async () => {
  await open(
    { attention: [{ ...fresh, data: { rows: [{ ...row, detail: 'Today' }], more: 0 } }] },
    { bar: false, width: 390 },
  );
  await expect
    .element(page.getByRole('link', { name: 'segment:update failed' }))
    .toHaveAttribute('href', '/settings/server/commands');
  await expect.element(page.getByText('Open commands')).not.toBeInTheDocument();
});

test('form entries link to the entry, and say who sent it when that is known', async () => {
  const entry = { at: '2027-01-14T10:00:00Z', form: { id: 'f', name: 'Open day' } };
  const data = [
    { ...entry, id: 'e1', contact: 'Ada' },
    { ...entry, id: 'e2', contact: null },
  ];
  await open({ 'form-entries': [{ ...fresh, data }] }, { bar: false });
  const links = page.getByRole('link', { name: 'Open day' });
  await expect.element(links.first()).toHaveAttribute('href', '/forms/f/entries/e1');
  expect(links.elements()).toHaveLength(2);
  expect(page.getByText(/Ada/).elements()).toHaveLength(1);
  await expect.element(page.getByRole('link', { name: 'All forms' })).toBeVisible();
});

const nothing = { ...fresh, data: { rows: [], more: 0 } };
const three = {
  attention: [nothing],
  segments: [{ ...fresh, data: [] }],
  imports: [{ ...fresh, data: { imports: [], total: 0 } }],
};
/** The titles in the left and in the right column. */
const inColumns = () =>
  [...document.querySelectorAll('[data-column]')].map((column) =>
    [...column.querySelectorAll('h2')].map(({ textContent }) => textContent),
  );
const arrange = () => page.getByRole('button', { name: 'Arrange' }).click();
const saves = (asked: string[]) => asked.filter((line) => /^(PUT|DELETE|POST)/.test(line));
const put = (columns: Columns) => `PUT /layout ${JSON.stringify({ columns })}`;

test('nothing can move until someone chooses Arrange', async () => {
  await open(three);
  await expect.element(page.getByText('Needs attention')).toBeVisible();
  const handle = page.getByRole('button', { name: /^Move / });
  await expect.element(handle).not.toBeInTheDocument();
  await arrange();
  await expect.element(handle).toHaveLength(3);
  await expect.element(page.getByRole('button', { name: 'New contact' })).not.toBeInTheDocument();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect.element(handle).not.toBeInTheDocument();
  await expect.element(page.getByRole('button', { name: 'Arrange' })).toHaveFocus();
});

test('the arrow keys move a part, also to the other column', async () => {
  const asked = await open(three);
  await arrange();
  const handle = page.getByRole('button', { name: 'Move \u2068Needs attention\u2069' });
  (handle.element() as HTMLElement).focus();
  await userEvent.keyboard('{Enter}{ArrowRight}');
  expect(inColumns()).toEqual([['Recent imports'], ['Needs attention', 'Segments']]);
  await userEvent.keyboard('{ArrowDown}');
  await expect
    .element(page.getByText('\u2068Needs attention\u2069 is now number 2 in the right column'))
    .toBeInTheDocument();
  await expect.element(handle).toHaveFocus();
  expect(saves(asked)).toEqual([]);
  await userEvent.keyboard('{Escape}');
  expect(inColumns()).toEqual([['Needs attention', 'Recent imports'], ['Segments']]);
  await expect.element(handle).toHaveFocus();

  await userEvent.keyboard('{Enter}{ArrowRight}{Enter}');
  await vi.waitFor(() =>
    expect(saves(asked)).toEqual([put([['imports'], ['attention', 'segments']])]),
  );
  await expect.element(handle).toHaveFocus();
  // A part that moves does not count again.
  expect(asked.filter((line) => line.startsWith('attention {'))).toEqual([]);
});

test('dragging puts a part in the column under the pointer', async () => {
  const asked = await open(three);
  await arrange();
  const handle = page.getByRole('button', { name: 'Move \u2068Recent imports\u2069' }).element();
  const target = sure(document.querySelector('[data-part=segments]')).getBoundingClientRect();
  const from = handle.getBoundingClientRect();
  const send = (type: string, clientX: number, clientY: number) =>
    handle.dispatchEvent(
      new PointerEvent(type, { ...{ clientX, clientY, pointerId: 1 }, bubbles: true }),
    );
  send('pointerdown', from.x + 5, from.y + 5);
  send('pointermove', target.x + 50, target.y + 5);
  send('pointerup', target.x + 50, target.y + 5);
  await vi.waitFor(() =>
    expect(saves(asked)).toEqual([put([['attention'], ['imports', 'segments']])]),
  );
  expect(inColumns()).toEqual([['Needs attention'], ['Recent imports', 'Segments']]);
});

test('the menu of a part moves it too, without dragging', async () => {
  const asked = await open(three);
  await arrange();
  const more = page.getByRole('button', { name: 'More for \u2068Segments\u2069' });
  await more.click();
  // It is the only one in its column.
  await expect.element(page.getByRole('menuitem', { name: 'Move up' })).toBeDisabled();
  await page.getByRole('menuitem', { name: 'Move to the other column' }).click();
  await vi.waitFor(() =>
    expect(saves(asked)).toEqual([put([['segments', 'attention', 'imports'], []])]),
  );
  await expect.element(page.getByText('There are no parts in this column.')).toBeVisible();
  await expect.element(more).toHaveFocus();
});

test('someone removes a part, adds it again and goes back to the default', async () => {
  const asked = await open(three, { others: [{ id: 'activity', isNew: true }] });
  await arrange();
  await expect
    .element(page.getByRole('button', { name: 'Back to default' }))
    .not.toBeInTheDocument();
  await page.getByRole('button', { name: 'Remove \u2068Segments\u2069' }).click();
  await vi.waitFor(() => expect(inColumns()[1]).toEqual([]));
  const add = page.getByRole('button', { name: 'Add a part' });
  await add.click();
  await expect.element(page.getByText('The largest segments and how they grow.')).toBeVisible();
  await page.getByRole('button', { name: 'Add \u2068Segments\u2069' }).click();
  await vi.waitFor(() => expect(inColumns()[1]).toEqual(['Segments']));
  await expect
    .element(page.getByRole('button', { name: 'Move \u2068Segments\u2069' }))
    .toHaveFocus();

  await page.getByRole('button', { name: 'Back to default' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Back to default' }).click();
  await vi.waitFor(() => expect(saves(asked).at(-1)).toBe('DELETE /layout'));
  await expect.element(page.getByRole('group', { name: 'Arrange the dashboard' })).toHaveFocus();
});

test('a new part has a label until someone saw it', async () => {
  const asked = await open(three, { arranged: true, others: [{ id: 'activity', isNew: true }] });
  await arrange();
  const add = page.getByRole('button', { name: 'Add a part' });
  await add.click();
  const label = page.getByText('New', { exact: true });
  await expect.element(label).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).last().click();
  await add.click();
  await expect.element(page.getByText('What people did in Vocator.')).toBeVisible();
  await expect.element(label).not.toBeInTheDocument();
  expect(saves(asked)).toEqual(['POST /layout/seen']);
});

test('a change that is not saved goes back', async () => {
  await open(three);
  await arrange();
  const answer = sure(vi.mocked(window.fetch).getMockImplementation());
  vi.mocked(window.fetch).mockImplementation(async (url, options) =>
    options?.method === 'PUT' ? Promise.reject(new TypeError('offline')) : answer(url, options),
  );
  await page.getByRole('button', { name: 'Remove \u2068Segments\u2069' }).click();
  await vi.waitFor(() => expect(inColumns()[1]).toEqual(['Segments']));
});

test('someone can add the new form entries, with a line about them', async () => {
  await open(
    { ...three, 'form-entries': [{ ...fresh, data: [] }] },
    { others: [{ id: 'form-entries', isNew: false }] },
  );
  await arrange();
  await page.getByRole('button', { name: 'Add a part' }).click();
  await expect.element(page.getByText('What people sent with your forms.')).toBeVisible();
  await page.getByRole('button', { name: 'Add \u2068New form entries\u2069' }).click();
  await vi.waitFor(() => expect(inColumns().flat()).toContain('New form entries'));
});

test('the views show the pages, and a landing page has a link', async () => {
  const days = Array.from({ length: 30 }, (_, index) => ({
    ...{ day: `2027-01-${String(index + 1).padStart(2, '0')}`, views: index ? 0 : 1200 },
  }));
  const pages = [
    { id: 'one', website: null, address: '/spring', title: 'Spring', views: 1199 },
    { id: 'two', website: 'example.com', address: '/mugs', title: '', views: 1 },
  ];
  await open({ views: [{ ...fresh, data: { days, pages } }] });
  await expect
    .element(page.getByRole('figure', { name: 'Views per day: 1,200 in the last 30 days' }))
    .toBeInTheDocument();
  await expect
    .element(page.getByRole('link', { name: 'Spring' }))
    .toHaveAttribute('href', '/pages/one');
  await expect.element(page.getByText('example.com/mugs')).toBeVisible();
  await expect.element(page.getByText('1 view', { exact: true })).toBeVisible();
});

test('without a view, the part says so', async () => {
  await open({ views: [{ ...fresh, data: { days: [], pages: [] } }] });
  await expect.element(page.getByText(/^Nobody has opened your websites/)).toBeVisible();
});
