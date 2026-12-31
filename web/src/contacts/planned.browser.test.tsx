import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { UserContext, type ContactPartProps, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import type { Plugin } from '../app.tsx';
import { PluginPartsProvider } from '../plugin-parts.tsx';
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

function open(
  items: object[] | number,
  { may = (_: string): boolean => true, plugins = [] as Plugin[] } = {},
) {
  const onChanged = vi.fn();
  const contact = { id: 'ada' };
  const forPlugin = { contact, reload: onChanged } as unknown as ContactPartProps;
  vi.spyOn(window, 'fetch').mockImplementation(async (path, init) => {
    if (init?.method === 'DELETE') {
      return Response.json({ wasIn: true });
    }
    if (String(path).endsWith('/choices')) {
      return Response.json(choices);
    }
    return typeof items === 'number'
      ? Response.json({ error: 'No' }, { status: items })
      : Response.json(items);
  });
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  const user = { may } as unknown as CurrentUser;
  const router = createMemoryRouter([
    { path: '/', element: <Planned {...{ contact, forPlugin, name: 'Ada', onChanged }} /> },
    { path: '*', element: <p>Somewhere else</p> },
  ]);
  root.render(
    <LanguageProvider>
      <UserContext value={user}>
        <PluginPartsProvider plugins={plugins}>
          <RouterProvider router={router} />
        </PluginPartsProvider>
      </UserContext>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
  return { router, place, onChanged };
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
  expect(page.getByRole('menuitem').elements()).toHaveLength(1);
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

test('a line of a plugin has its own words and goes to its screen', async () => {
  const line = {
    ...{ type: 'plugin', id: 'planner:class:0', icon: 'calendar', title: 'Pottery class' },
    ...{ detail: 'Class · Planner', action: 'Go to class', to: '/plugins/planner/1' },
    ...{ titles: { nl: 'Les pottenbakken' }, state: 'planned', paused: false, at: ahead(48) },
    choices: [],
  };
  const { router } = open([
    line,
    { ...line, id: 'two', title: 'On hold', state: 'paused', paused: true, at: null },
    // Of a plugin that is newer than this Vocator.
    { ...line, id: 'three', title: 'Someday', icon: 'spaceship', at: null },
  ]);
  const link = (name: RegExp) => page.getByRole('link', { name });
  await expect.element(link(/Pottery class.*Class · Planner.*In 48 hours/)).toBeVisible();
  await expect.element(link(/On hold.*Paused$/)).toBeVisible();
  await expect.element(link(/Someday.*Class · Planner$/)).toBeVisible();
  await page.getByRole('button', { name: /^More for .*Pottery class/ }).click();
  expect(page.getByRole('menuitem').elements()).toHaveLength(1);
  await page.getByRole('menuitem', { name: 'Go to class' }).click();
  expect(router.state.location.pathname).toBe('/plugins/planner/1');
});

test('a choice of a plugin opens its dialog for that line', async () => {
  const code = `export const parts = {
    cancel: { danger: true, Dialog: ({ contact, item, reload, onClose }) => {
      window.closePlugin = () => { reload(); onClose(); };
      return window.draw('p', null, 'Cancel ' + item + ' of ' + contact.id);
    } },
    secret: { Dialog: () => 'Secret' },
  }`;
  Object.assign(window, { draw: createElement });
  const part = (key: string, title: string, permission?: string) => ({
    ...{ place: 'planned.action', key, title, titles: {} },
    ...(permission && { permission }),
  });
  const planner = {
    ...{ id: 'planner', title: 'Planner', error: null, style: null },
    screen: `data:text/javascript,${encodeURIComponent(code)}`,
    parts: [part('cancel', 'Cancel class'), part('secret', 'Secret', 'planner.secret')],
  } as unknown as Plugin;
  const line = (item: string, choices: string[]) => ({
    ...{ type: 'plugin', id: item, item, icon: 'calendar', title: item, detail: 'Class' },
    ...{ action: 'Go to class', to: '/plugins/planner/1', choices },
    ...{ state: 'planned', paused: false, at: ahead(48) },
  });
  const all = ['planner:cancel', 'planner:secret'];
  const { onChanged } = open([line('Bowls', all), line('Vases', [])], {
    may: (permission) => permission !== 'planner.secret',
    plugins: [planner],
  });
  await page.getByRole('button', { name: /^More for .*Vases/ }).click();
  await expect.element(page.getByRole('menuitem', { name: 'Go to class' })).toBeVisible();
  expect(page.getByRole('menuitem').elements()).toHaveLength(1);
  await userEvent.keyboard('{Escape}');
  await page.getByRole('button', { name: /^More for .*Bowls/ }).click();
  await expect.element(page.getByRole('menuitem', { name: 'Cancel class' })).toBeEnabled();
  // Not the one without the permission.
  expect(page.getByRole('menuitem').elements()).toHaveLength(2);
  await page.getByRole('menuitem', { name: 'Cancel class' }).click();
  await expect.element(page.getByText('Cancel Bowls of ada')).toBeVisible();
  (window as unknown as { closePlugin: () => void }).closePlugin();
  await expect.element(page.getByText('Cancel Bowls of ada')).not.toBeInTheDocument();
  expect(onChanged).toHaveBeenCalledOnce();
});

test('takes someone out of a campaign after a question', async () => {
  const { onChanged } = open([item('Welcome', {}), newsletter]);
  const more = page.getByRole('button', { name: /^More for .*Your first evening/ });
  const takeOut = page.getByRole('menuitem', { name: 'Take out of campaign' });
  const dialog = page.getByRole('dialog', { name: /Take Ada out of .*Welcome/ });
  const deleted = () =>
    vi
      .mocked(window.fetch)
      .mock.calls.filter(([, init]) => init?.method === 'DELETE')
      .map(([path]) => String(path));
  await more.click();
  await takeOut.click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(deleted()).toEqual([]);
  await more.click();
  await takeOut.click();
  await dialog.getByRole('button', { name: 'Take out of campaign' }).click();
  await vi.waitFor(() => expect(onChanged).toHaveBeenCalledOnce());
  expect(deleted()).toEqual([expect.stringContaining('/campaigns/c/people/ada')]);
  await expect.element(dialog).not.toBeInTheDocument();
  // The item goes away, so the keyboard goes on in the list.
  expect(document.activeElement).not.toBe(document.body);
  expect(document.activeElement?.contains(page.getByText('January newsletter').element())).toBe(
    true,
  );
});

test('who may not run campaigns cannot take someone out', async () => {
  open([item('Welcome', {})], { may: (permission) => permission !== 'campaigns.run' });
  await page.getByRole('button', { name: /^More for/ }).click();
  await expect.element(page.getByRole('menuitem', { name: 'Go to campaign' })).toBeVisible();
  expect(page.getByRole('menuitem').elements()).toHaveLength(1);
});

test('with nothing planned, there is no list', async () => {
  const { place } = open([]);
  await vi.waitFor(() => expect(window.fetch).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(place.textContent).toBe('');
});
