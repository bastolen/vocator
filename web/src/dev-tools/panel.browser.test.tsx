import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import '../style.css';
import type { About } from './api.ts';
import { DevTools } from './panel.tsx';

const about: About = {
  database: 'vocator_test',
  address: 'http://localhost:4100',
  inbox: 'http://localhost:4103',
  branch: 'main',
  user: 'ada',
  users: [
    { id: 'ada', name: 'Ada', email: 'ada@example.com', role: 'Administrator', admin: true },
    { id: 'grace', name: 'Grace', email: 'grace@example.com', role: 'Editor', admin: false },
  ],
  hasOwnData: false,
  tools: [{ key: 'contacts', title: 'Contacts', description: 'With a timeline.', count: 100 }],
};

let root: Root;
let box: HTMLElement;
/** Answers the request that adds something. */
let added: (response: Response) => void;

const show = async (now: About) => {
  vi.stubGlobal('fetch', (path: string) =>
    path === '/dev-tools'
      ? Promise.resolve(Response.json(now))
      : new Promise<Response>((resolve) => (added = resolve)),
  );
  root.render(<DevTools about={now} />);
  await page.getByRole('button', { name: 'Developer tools' }).click();
};

beforeEach(() => {
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});
afterEach(() => {
  root.unmount();
  box.remove();
  vi.unstubAllGlobals();
});

const signIn = page.getByRole('button', { name: 'Sign in as Grace' });
const count = page.getByRole('spinbutton', { name: 'Contacts' });

test('signing in starts open and adding examples starts closed, each time', async () => {
  await show(about);
  await expect.element(signIn).toBeVisible();
  await expect.element(count).not.toBeInTheDocument();

  await page.getByText('Sign in as', { exact: true }).click();
  await expect.element(signIn).not.toBeInTheDocument();
  // The next one with the keyboard.
  await userEvent.keyboard('{Tab}{Enter}');
  await expect.element(count).toBeVisible();

  await page.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Developer tools' }).click();
  await expect.element(signIn).toBeVisible();
  await expect.element(count).not.toBeInTheDocument();
});

test('adding goes on when its part is closed', async () => {
  await show(about);
  const title = page.getByText('Add example data', { exact: true });
  await title.click();
  await page.getByRole('button', { name: 'Add contacts' }).click();
  await title.click();
  await expect.element(count).not.toBeInTheDocument();
  added(Response.json({ added: 100 }));
  await title.click();
  await expect.element(page.getByRole('status')).toHaveTextContent('100 added.Reload page');
});

test('an empty database shows its button right away', async () => {
  await show({ ...about, user: null, users: [] });
  await expect
    .element(page.getByRole('button', { name: 'Add example users and contacts, and sign in' }))
    .toBeVisible();
});
