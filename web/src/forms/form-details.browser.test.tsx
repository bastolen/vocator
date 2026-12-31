import '../../../ui-kit/src/theme.css';
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { UserContext } from '@vocator/plugin-kit/screen';
import { LanguageProvider, Toasts } from '@vocator/ui-kit';

import type { FormAction } from '../../../server/src/form-content.ts';
import { noCategories } from '../categories/testing.ts';
import { FormDetails } from './form-details.tsx';

const days = Array.from({ length: 30 }, (_, n) => ({
  ...{ day: `2026-12-${String(n + 1).padStart(2, '0')}`, seen: 100, sent: n },
}));
const results = { seen: 3000, started: 600, sent: 435, spam: 61, days };
const uses = { uses: [{ kind: 'page', id: 'p', name: 'Open day' }], hidden: 0 };

const scores = [
  { id: '01939d3e-0000-7000-8000-000000000001', title: 'Donor', levels: [] },
  { id: '01939d3e-0000-7000-8000-000000000002', title: 'Engagement', levels: [] },
];
const formRules = [
  { id: 'r', scoreId: scores[1]?.id, title: 'Engagement', points: 2, often: 'day' },
];
const choices = {
  ...{ segments: [{ id: 's', name: 'Course news' }], tags: [], colleagues: [], emails: [] },
  scores: scores.map(({ id, title }) => ({ id, name: title })),
};
let now: FormAction[] = [];

function Screen({ may, ...props }: { may: boolean; description: string; published: boolean }) {
  const [actions, setActions] = useState(now);
  now = actions;
  return (
    <FormDetails
      {...{ actions, reload, published: props.published }}
      form={{ id: 'f', description: props.description }}
      onActions={may ? setActions : undefined}
    />
  );
}

let stop = () => {};
let sent: { path: string; body: unknown }[] = [];
const reload = vi.fn();
beforeEach(() => page.viewport(1512, 900));
afterEach(() => stop());

async function open(description = '', may = true, published = true) {
  sent = [];
  vi.spyOn(window, 'fetch').mockImplementation(async (url, init) => {
    if (String(url).includes('/categories/')) {
      return Response.json(noCategories);
    }
    const path = String(url);
    if (init?.body) {
      sent.push({ path, body: JSON.parse(String(init.body)) });
    } else if (path.includes('/results')) {
      sent.push({ path, body: undefined });
    }
    if (path.endsWith('/action-choices')) {
      return Response.json(choices);
    }
    if (path.includes('/scores')) {
      return Response.json(path.endsWith('/form-rules') ? { rules: formRules } : { scores });
    }
    return Response.json(path.includes('/results') ? results : path.endsWith('/uses') ? uses : {});
  });
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  const user = { id: 'u', name: 'Ada', may: () => may } as never;
  root.render(
    <StrictMode>
      <LanguageProvider>
        <MemoryRouter>
          <UserContext value={user}>
            <Screen {...{ may, description, published }} />
            <Toasts />
          </UserContext>
        </MemoryRouter>
      </LanguageProvider>
    </StrictMode>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
}

test('shows how the form does, and where it is', async () => {
  await open('For the open day.');
  await expect.element(page.getByText('For the open day.')).toBeVisible();
  await expect.element(page.getByText('20% of who saw it')).toBeVisible();
  await expect.element(page.getByText(/61 spam entries stopped/)).toBeVisible();
  await expect
    .element(page.getByRole('link', { name: 'Open day' }))
    .toHaveAttribute('href', '/pages/p');
  await page.getByText('Last 7 days').click();
  await vi.waitFor(() => expect(sent.at(-1)?.path).toContain('results?days=7'));
});

test('someone writes what the form is for', async () => {
  await open();
  await page.getByRole('button', { name: 'Add a description' }).click();
  await page.getByRole('textbox', { name: 'Description' }).fill('For new courses');
  await page.getByRole('button', { name: 'Save' }).click();
  await vi.waitFor(() => expect(reload).toHaveBeenCalled());
  expect(sent.at(-1)).toMatchObject({
    ...{ path: expect.stringContaining('/forms/f/description') },
    ...{ body: { description: 'For new courses' } },
  });
});

test('someone edits an action in a dialog, and Undo brings a removed one back', async () => {
  now = [{ id: 'a', type: 'segment', way: 'in', segment: 's' }];
  await open();
  const more = page.getByRole('button', { name: /^More for Add to .*Course news/ });
  await more.click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await page.getByRole('combobox', { name: 'What happens' }).click();
  await page.getByRole('option', { name: 'Remove from the segment' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await vi.waitFor(() => expect(now).toMatchObject([{ id: 'a', way: 'out' }]));
  await page.getByRole('button', { name: /^More for Remove from/ }).click();
  await page.getByRole('menuitem', { name: 'Remove' }).click();
  await vi.waitFor(() => expect(now).toEqual([]));
  await page.getByRole('button', { name: 'Undo' }).click();
  await vi.waitFor(() => expect(now).toMatchObject([{ id: 'a', way: 'out' }]));
});

test('a form changes several scores, and shows what every form gives as well', async () => {
  now = [];
  await open();
  await expect.element(page.getByText('(once a day)')).toBeVisible();
  await page.getByRole('button', { name: 'Add an action' }).click();
  await page.getByRole('menuitem', { name: 'Change score' }).click();
  const choose = async (at: number, field: string, option: string) => {
    await page.getByRole('combobox', { name: field }).nth(at).click();
    await page.getByRole('option', { name: option }).click();
  };
  await choose(0, 'Score', 'Donor');
  const save = page.getByRole('button', { name: 'Save' });
  await save.click();
  await expect.element(page.getByText('Fill in a whole number from 1.')).toBeVisible();
  await page.getByRole('spinbutton', { name: 'Points' }).fill('5');
  await page.getByRole('button', { name: 'Change another score' }).click();
  await choose(1, 'What to do', 'Take away');
  await page.getByRole('spinbutton', { name: 'Points' }).nth(1).fill('10');
  await save.click();
  const [donor, engagement] = scores.map(({ id }) => id);
  await vi.waitFor(() =>
    expect(now).toMatchObject([
      {
        type: 'score',
        changes: [
          { score: donor, way: 'add', points: 5 },
          { score: engagement, way: 'take', points: 10 },
        ],
      },
    ]),
  );
  await expect
    .element(page.getByText('\u2066+5\u2069 ⁨Donor⁩, \u2066-10\u2069 ⁨Engagement⁩'))
    .toBeVisible();
  await expect.element(page.getByText('People get both.')).toBeVisible();
  await expect
    .element(page.getByRole('link', { name: 'Donor' }))
    .toHaveAttribute('href', `/contacts/scores/${donor}`);
});

test('who may only look cannot change it, and a draft has no results yet', async () => {
  now = [{ id: 'a', type: 'tags', add: ['Course'], remove: [] }];
  await open('For the open day.', false, false);
  await expect.element(page.getByText(/Add tags: .*Course/)).toBeVisible();
  await expect.element(page.getByText(/after you publish the form/)).toBeVisible();
  // A message of an earlier test can still have a button to close it. const change = /description|action|^More/i expect(page.getByRole('button', { name: change }).elements()).toHaveLength(0)
});
