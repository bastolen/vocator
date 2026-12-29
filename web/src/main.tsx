/// <reference types="vite/client" />
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';

import { LanguageProvider, Toasts } from '@vocator/ui-kit';

import { App } from './app.tsx';
import { LoginApp } from './login/app.tsx';
import { isWorkspace } from './session.tsx';
import './style.css';
import { sure } from './sure.ts';

// Everything for users is under /auth, so all other addresses are free for something else.
// With `basename`, a link to /settings goes to /auth/settings, also in a plugin.
const basename = '/auth';
const loggedIn = isWorkspace(location.pathname);

// One route for all, because the apps have their own. This router can ask before someone leaves a page.
const router = createBrowserRouter(
  [
    {
      path: '*',
      element: (
        <>
          {loggedIn ? <App /> : <LoginApp />}
          <Toasts />
        </>
      ),
    },
  ],
  { basename: loggedIn ? basename : undefined },
);

createRoot(sure(document.getElementById('root'))).render(
  <StrictMode>
    <LanguageProvider>
      <RouterProvider router={router} />
    </LanguageProvider>
  </StrictMode>,
);

// Only for `pnpm dev`, see vite.config.ts. A build leaves this out, with everything that it imports.
if (import.meta.env.VITE_DEV_TOOLS) {
  void import('./dev-tools/main.tsx');
}
