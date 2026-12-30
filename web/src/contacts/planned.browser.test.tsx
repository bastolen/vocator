import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import '../style.css';
import { Planned } from './planned.tsx';

const hour = 60 * 60_000;
const ahead = (hours: number) => new Date(Date.now() + hours * hour).toISOString();
const choices = {
  ...{ emails: [{ id: 'hello', name: 'Your first evening', published: true }], forms: [] },
  ...{ segments: [], campaigns: [], users: [], tags: [], starts: [], contact: [] },
  timeZone: 'Europe/Amsterdam',
};
const item = (name: string, more: object) => ({
  type: 'campaign',
  ...{ run: name, campaign: { id: 'c', name }, version: 2, state: 'planned', at: ahead(48) },
  paused: false,
  step: { id: 'one', type: 'email', settings: { email: 'hello' } },
  ...more,
});

let stop = () => {};
afterEach(() => stop());

function open(items: object[] | number) {
  vi.spyOn(window, 'fetch').mockImplementation(async (path) => {
    if (String(path).endsWith('/choices')) {
      return Response.json(choices);
    }
    return typeof items === 'number'
      ? Response.json({ error: 'No' }, { status: items })
      : Response.json(items);
  });
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  const user = { may: () => true } as unknown as CurrentUser;
  const router = createMemoryRouter([
    { path: '/', element: <Planned contact={{ id: 'ada' }} /> },
    { path: '*', element: <p>Somewhere else</p> },
  ]);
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
  return { router, place };
}

test('each item is one link to the step in the campaign', async () => {
  const { router } = open([item('Welcome new students', {})]);
  const link = page.getByRole('link', {
    name: /Your first evening.*Email · Welcome new students.*In 48 hours/,
  });
  await expect.element(link).toBeVisible();
  expect(page.getByRole('link').elements()).toHaveLength(1);
  await page.getByRole('button', { name: /^More for .*Your first evening/ }).click();
  await expect.element(page.getByRole('menuitem', { name: 'Go to campaign' })).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await page.getByText('Welcome new students').click();
  expect(router.state.location).toMatchObject({
    ...{ pathname: '/campaigns/c', search: '?version=2&step=one' },
  });
});

test('says what there is to say when it is not just a time', async () => {
  const until = { for: 'email', step: 'one', did: 'clicked', amount: 3, unit: 'days' };
  open([
    item('Passed', { at: ahead(-1) }),
    item('Click', {
      ...{ state: 'waiting', step: { id: 'two', type: 'until', settings: until } },
      about: { id: 'one', type: 'email', settings: { email: 'hello' } },
    }),
    item('Limit', { state: 'full' }),
    item('Again', { state: 'retry', at: ahead(0.5) }),
    item('Pause', { state: 'paused', paused: true, at: null }),
    item('Problem', { state: 'failed', at: null, failingSince: '2024-12-28T12:00:00Z' }),
    item('Both', { state: 'failed', paused: true, at: null, failingSince: ahead(-1) }),
    item('Quiet', { state: 'hidden', paused: true, at: null, step: null }),
    item('Date', { at: null, timeHidden: true }),
    item('Secret', { state: 'hidden', at: null, step: null }),
  ]);
  const link = (name: string) => page.getByRole('link', { name: new RegExp(name) });
  await expect.element(link('Passed.*Now$')).toBeVisible();
  await expect.element(link('Your first evening.*Click.*at the latest')).toBeVisible();
  await expect.element(link('Limit.*Waits until')).toBeVisible();
  await expect.element(link('Again.*In 30 minutes.*Tries again')).toBeVisible();
  await expect.element(link('Pause.*Paused$')).toBeVisible();
  await expect.element(link('Problem.*Needs attention.*Since Dec 28, 2024$')).toBeVisible();
  await expect.element(link('Both.*Needs attention.*Since .*Campaign paused$')).toBeVisible();
  await expect.element(link('Quiet.*Paused$')).toBeVisible();
  await expect.element(link('Date.*depends on a sensitive field$')).toBeVisible();
  await expect.element(link('Secret')).toHaveAttribute('href', '/campaigns/c?version=2');
});

const newsletter = {
  ...{ type: 'broadcast', id: 'b', email: { id: 'e', name: 'January newsletter' } },
  ...{ state: 'planned', paused: false, at: ahead(48), hasStarted: false },
};

test('a broadcast has a line too, and its menu goes to it', async () => {
  // Whoever may not see campaigns cannot ask for what is in them.
  const { router } = open([newsletter]);
  const link = page.getByRole('link', {
    name: /January newsletter.*Broadcast · Gets this if nothing changes.*In 48 hours/,
  });
  await expect.element(link).toBeVisible();
  expect(
    vi.mocked(window.fetch).mock.calls.some(([path]) => String(path).includes('choices')),
  ).toBe(false);
  await page.getByRole('button', { name: /^More for/ }).click();
  await page.getByRole('menuitem', { name: 'Go to broadcast' }).click();
  expect(router.state.location).toMatchObject({
    ...{ pathname: '/emails/e', search: '?tab=send&broadcast=b' },
  });
});

test('a broadcast that is paused or started says so', async () => {
  open([
    { ...newsletter, id: 'one', state: 'paused', paused: true, at: null },
    { ...newsletter, id: 'two', email: { id: 'f', name: 'Going out' }, hasStarted: true },
  ]);
  await expect.element(page.getByRole('link', { name: /January.*Paused$/ })).toBeVisible();
  const started = page.getByRole('link', { name: /Going out.*Broadcast/ });
  await expect.element(started).toBeVisible();
  expect(started.element().textContent).not.toContain('nothing changes');
});

test('with nothing planned, there is no list', async () => {
  const { place } = open([]);
  await vi.waitFor(() => expect(window.fetch).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(place.textContent).toBe('');
});
