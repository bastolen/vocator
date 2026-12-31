import { useEffect, useState, type ReactNode } from 'react';

import { api, ApiError, useApi, type CurrentUser } from '@vocator/plugin-kit/screen';
import { Content, type Mode } from '@vocator/ui-kit';

import type { SetupStep } from '../../server/src/setup.ts';
import { Away } from './error-screen.tsx';
import type { Terminal } from './terminal.ts';

type User = Omit<CurrentUser, 'may'> & { permissions: Record<string, string> };

export interface Session {
  mode: Mode | null;
  user: User | null;
  /** An administrator who can only set up a second step now. `user` is empty then. */
  settingUp: User | null;
  needsSetup: boolean;
  /** The steps of the setup, for the first visitor and for administrators until it is finished. */
  setup: SetupStep[] | null;
  /** An administrator opened the finished setup again, and can leave it at any time. */
  setupReopened: boolean;
  canEmail: boolean;
  /** Only allowed addresses get email. */
  testMode: boolean;
  /** Only for a user. */
  terminal: Terminal | null;
}

/**
 * After a right password, code or passkey. Without this check, the login would stay as it is and say
 * nothing when the browser refuses the cookie, or when the server does not count the login.
 */
export async function checkLoggedIn() {
  const { user, settingUp } = await api<Session>('/session');
  if (!user && !settingUp) {
    throw new ApiError('You are not signed in.', 401, 'not-signed-in');
  }
}

/** Asks who is logged in, and shows the screen when that is known. */
export function WithSession({
  children,
}: {
  children: (session: Session, reload: () => void) => ReactNode;
}) {
  const session = useApi<Session>('/session');
  const [isAway, setAway] = useState(false);
  if (session.data) {
    return children(session.data, session.reload);
  }
  if (session.state === 'failed' || (session.state === 'loading' && isAway)) {
    const retry = () => {
      setAway(true);
      session.onRetry();
    };
    return <Away busy={session.state === 'loading'} onRetry={retry} />;
  }
  return (
    <main className="p-14 max-sm:p-4">
      <Content {...session}>{() => null}</Content>
    </main>
  );
}

/** Whether an address is a screen after the login. The setup is apart from those, without the menu. */
export const isWorkspace = (path: string) =>
  /^\/auth(\/|$)/.test(path) &&
  !/^\/auth\/(login|forgot-password|choose-password|setup)(\/|$)/.test(path);

/** Goes between the screens after the login and the ones for logging in, which are two apps. */
export function Leave({ to }: { to: string }) {
  useEffect(() => location.replace(to), [to]);
  return null;
}

/**
 * The login, which remembers the page that is open now. What is after the `#` stays there, because it
 * can have a name in it that should not go to the server.
 */
export const loginAddress = () =>
  `/auth/login?to=${encodeURIComponent(location.pathname + location.search)}${location.hash}`;

/** The page someone wanted to see before the login. */
export function wantedPage() {
  const to = new URLSearchParams(location.search).get('to') ?? '';
  // Only a screen of Vocator itself, because anyone can make a link to the login.
  const known = URL.canParse(to, location.origin) && new URL(to, location.origin);
  const own = known && known.origin === location.origin && isWorkspace(known.pathname);
  return own ? known.pathname + known.search + location.hash : '/auth';
}
