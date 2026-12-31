import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import { noCategories } from '../categories/testing.ts';
import '../style.css';
import { SegmentPage } from './segment-page.tsx';
import { SegmentsPage } from './segments-page.tsx';
import type { Segment } from './use-segments.ts';

const at = '2027-01-09T09:00:00Z';
const city = {
  ...{ on: 'contact:city', kind: 'text', title: 'City', titles: {}, options: [], sensitive: false },
};
const about = { subjects: [city], tags: [], owners: [], segments: [] };
const history = {
  unit: 'week',
  points: [
    { at: '2026-12-28', people: 1180, joined: 0, left: 0 },
    { at: '2027-01-04', people: 1204, joined: 31, left: 7 },
  ],
};
let segment: Segment;
let sent: unknown[];
let answer: () => Response;
let stop = () => {};
afterEach(() => stop());

async function open(start: string, change: Partial<Segment> = {}, may = (_: string) => true) {
  await page.viewport(1280, 800);
  segment = {
    ...{ id: 'one', name: 'Ceramics', description: 'For the newsletter', closed: false },
    ...{ rules: { match: 'all', rules: [] }, rulesChangedAt: at, updatedAt: at },
    ...{ people: 1204, withEmail: 1100, withPhone: 300, all: 5000, joined: 31, left: 7 },
    ...change,
  } as Segment;
  sent = [];
  answer = () => Response.json({ id: 'one' });
  vi.spyOn(window, 'fetch').mockImplementation(async (url, options) => {
    if (String(url).includes('/categories/')) {
      return Response.json(noCategories);
    }
    if (options?.method === 'PATCH') {
      sent.push(JSON.parse(options.body as string));
      const said = answer();
      if (said.ok) {
        Object.assign(segment, sent.at(-1));
      }
      return said;
    }
    const path = new URL(String(url), location.href).pathname.split('/segments')[1];
    if (path === '') {
      return Response.json([{ ...segment, hasRules: false }]);
    }
    if (path === '/one') {
      return Response.json(segment);
    }
    if (path === '/one/history') {
      return Response.json(history);
    }
    if (path === '/about') {
      return Response.json(about);
    }
    return Response.json({ people: [], total: 0, pageSize: 50 });
  });
  const router = createMemoryRouter(
    [
      { path: '/segments', element: <SegmentsPage /> },
      { path: '/segments/:id', element: <SegmentPage /> },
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
  return router;
}

const name = page.getByRole('textbox', { name: 'Name' });
const title = (name: string) => page.getByRole('heading', { level: 1, name });
const see = (words: string | RegExp) => expect.element(page.getByText(words)).toBeVisible();
async function edit() {
  await page.getByRole('button', { name: /Ceramics/ }).click();
  await page.getByRole('menuitem', { name: 'Edit segment' }).click();
}

test('the overview shows the name and the description, and the menu changes them', async () => {
  await open('/segments/one');
  await expect.element(title('Ceramics')).toBeVisible();
  await see('For the newsletter');
  await expect.element(name).not.toBeInTheDocument();

  await edit();
  await expect.element(name).toHaveFocus();
  answer = () => Response.json({ error: '', code: 'segment-name-taken' }, { status: 409 });
  await name.fill('Taken');
  await userEvent.keyboard('{Enter}');
  await see('There is already a segment with this name.');

  answer = () => Response.json({ id: 'one' });
  await name.fill('Pottery');
  await page.getByRole('textbox', { name: 'Description' }).fill('For the course');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect.element(title('Pottery')).toBeVisible();
  await see('For the course');
  expect(sent.at(-1)).toEqual({ name: 'Pottery', description: 'For the course' });
});

test('the graph says how many people were in it, joined and left', async () => {
  await open('/segments/one');
  const graph = page.getByRole('slider', { name: /Now: 1,204/ });
  await expect
    .element(graph)
    .toHaveAttribute('aria-valuetext', 'Week of Jan 4, 2027, People: 1,204, Joined: 31, Left: 7');
  (graph.element() as HTMLElement).focus();
  await userEvent.keyboard('{ArrowLeft}');
  await expect
    .element(graph)
    .toHaveAttribute('aria-valuetext', 'Week of Dec 28, 2026, People: 1,180, Joined: 0, Left: 0');
  await userEvent.keyboard('{ArrowLeft}{End}');
  await expect.element(graph).toHaveAttribute('aria-valuenow', '1');
  await page.getByText('Show the numbers').click();
  const row = page.getByRole('row', { name: /Week of Jan 4, 2027/ });
  await expect.element(row).toHaveTextContent('Week of Jan 4, 20271,204317');
});

test('a new segment shows where the rules are', async () => {
  await open('/segments/one', { updatedAt: null, people: 0 });
  await see('Nobody is in it yet');
  await page.getByRole('button', { name: 'Go to the rules' }).click();
  await see(/^Add a rule to choose people/);
});

test('someone who can only look sees the description, and has no menu', async () => {
  await open('/segments/one', {}, (right) => right === 'segments.view');
  await see('For the newsletter');
  await expect.element(page.getByRole('figure')).toBeVisible();
  await expect.element(page.getByRole('button', { name: /Ceramics/ })).not.toBeInTheDocument();
  await expect.element(page.getByRole('tab', { name: 'People' })).not.toBeInTheDocument();
});

test('going back shows the list again, with the arrow and with the browser', async () => {
  const router = await open('/segments');
  for (const back of ['arrow', 'browser', 'arrow']) {
    await page.getByRole('link', { name: 'Ceramics' }).click();
    await expect.element(title('Ceramics')).toBeVisible();
    if (back === 'arrow') {
      await page.getByRole('link', { name: /back/i }).click();
    } else {
      await router.navigate(-1);
    }
    await expect.element(title('Segments')).toBeVisible();
    await expect.element(page.getByRole('cell', { name: '1,204' })).toBeVisible();
  }
});

test('someone changes the rules and saves them, and can go on from there', async () => {
  const rule = { on: 'contact:city', is: 'is', value: 'Utrecht' };
  await open('/segments/one?tab=rules', { rules: { match: 'all', rules: [rule] } } as never);
  const value = page.getByRole('textbox', { name: 'Value' });
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await expect.element(save).toBeDisabled();
  await value.fill('Ede');
  answer = () => Response.json({ code: 'other', message: 'Not now' }, { status: 500 });
  await save.click();
  await see('Not now');
  await expect.element(value).toHaveValue('Ede');
  answer = () => Response.json({ id: 'one' });
  await save.click();
  await expect.element(save).toHaveAttribute('aria-disabled', 'true');
  await expect.element(save).toHaveFocus();
  expect(sent.at(-1)).toEqual({ rules: { match: 'all', rules: [{ ...rule, value: 'Ede' }] } });
  expect(sent).toHaveLength(2);
});

test('a rule that is not finished is not saved, and gets the focus', async () => {
  await open('/segments/one?tab=rules');
  await page.getByRole('button', { name: 'Add a rule' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.element(page.getByRole('button', { name: /What the rule is about/ })).toHaveFocus();
  expect(sent).toHaveLength(0);
});
