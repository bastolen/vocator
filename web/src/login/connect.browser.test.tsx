import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import type { Json } from '../../../server/src/testing-json.ts';
import { ConnectedApps } from '../settings/connected-apps.tsx';
import '../style.css';
import { ConnectPage } from './connect.tsx';

const permission = (key: string, title: string, mayYou: boolean) => ({
  ...{ key, title, titles: {}, mayYou },
});
const question = {
  ...{ app: { id: 'one', name: 'Agenda' }, returnTo: 'agenda.example.com', query: 'signed=1' },
  groups: [
    {
      ...{ id: 'contacts', title: 'Contacts', titles: {} },
      permissions: [
        permission('contacts.view', 'View', true),
        permission('contacts.edit', 'Edit', false),
      ],
    },
  ],
};

let stop = () => {};
afterEach(() => stop());

async function open(
  element: React.ReactNode,
  answer: (path: string, body: Json, method: string) => Response,
  width = 1280,
) {
  await page.viewport(width, 900);
  const fetch = vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
    const path = new URL(String(input), location.href).pathname.replace('/auth/api', '');
    return answer(path, init?.body && JSON.parse(String(init.body)), init?.method ?? 'GET');
  });
  const user = { name: 'Noor', email: 'noor@example.com' } as CurrentUser;
  const router = createMemoryRouter([{ path: '*', element }]);
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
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
  return fetch;
}

test('someone sees what an app can do for them, and allows or refuses it', async () => {
  for (const [name, allow, width] of [
    ['Allow', true, 1280],
    ['Do not allow', false, 390],
  ] as const) {
    const go = vi.fn();
    let answered: unknown;
    await open(
      <ConnectPage go={go} />,
      (path, body) => {
        if (path === '/connect') {
          return Response.json(question);
        }
        answered = body;
        return Response.json({ url: 'https://agenda.example.com/back?x=1' });
      },
      width,
    );
    await expect.element(page.getByRole('heading', { name: 'Allow Agenda?' })).toBeVisible();
    await expect.element(page.getByText('It can do this')).toBeVisible();
    await expect.element(page.getByText(/your role does not allow it/)).toBeVisible();
    await expect.element(page.getByText('agenda.example.com')).toBeVisible();
    await expect.element(page.getByText('noor@example.com')).toBeVisible();
    await page.getByRole('button', { name, exact: true }).click();
    await vi.waitFor(() => expect(go).toHaveBeenCalledWith('https://agenda.example.com/back?x=1'));
    expect(answered).toEqual({ query: 'signed=1', allow });
    stop();
  }
});

test('goes back at once when someone allowed the app before', async () => {
  const go = vi.fn();
  await open(<ConnectPage go={go} />, () => Response.json({ url: 'https://agenda.example.com/' }));
  await vi.waitFor(() => expect(go).toHaveBeenCalledTimes(1));
  await expect.element(page.getByRole('button', { name: 'Allow' })).not.toBeInTheDocument();
});

test('never goes back to an address that Vocator does not know', async () => {
  const go = vi.fn();
  await open(<ConnectPage go={go} />, () =>
    Response.json({ message: 'No.', code: 'connect-return' }, { status: 400 }),
  );
  await expect.element(page.getByText(/an address that Vocator does not know/)).toBeVisible();
  expect(go).not.toHaveBeenCalled();
});

test('someone disconnects an app in their account', async () => {
  const app = {
    appId: 'one',
    app: 'Agenda',
    userId: 'me',
    user: 'Noor',
    since: '2026-12-01T09:00:00Z',
  };
  let apps = [{ ...app, lastUsedAt: null }];
  await open(<ConnectedApps />, (path, _body, method) => {
    if (method !== 'DELETE') {
      return Response.json(apps);
    }
    expect(path).toBe('/connect/apps/one');
    apps = [];
    return Response.json({ id: 'one' });
  });
  await page.getByRole('button', { name: 'Disconnect Agenda' }).click();
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click();
  await expect.element(page.getByText('You have not connected any apps.')).toBeVisible();
});
