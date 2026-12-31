/// <reference types="vite/client" />
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';

import { LanguageProvider, Toasts } from '@vocator/ui-kit';

import { App } from './app.tsx';
import { CategoryToolsProvider } from './categories/tools.tsx';
import { CatchAll } from './error-screen.tsx';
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
      // The router catches what crashes inside it with a page of its own, so this comes first.
      element: (
        <CatchAll>
          {loggedIn ? (
            <CategoryToolsProvider>
              <App />
            </CategoryToolsProvider>
          ) : (
            <LoginApp />
          )}
          <Toasts />
        </CatchAll>
      ),
    },
  ],
  { basename: loggedIn ? basename : undefined },
);

// The text of an email or a page in the editor can be smaller than a field. An iPhone zooms in when someone
// taps in it, and then the sides of the screen are gone. This stops that, and two fingers still zoom there.
// Other browsers would stop those too, so it is only for iOS, the only one that knows this property.
if (CSS.supports('-webkit-touch-callout', 'none')) {
  const viewport = sure(document.querySelector<HTMLMetaElement>('meta[name=viewport]'));
  viewport.content += ', maximum-scale=1';
}

createRoot(sure(document.getElementById('root'))).render(
  <StrictMode>
    <CatchAll>
      <LanguageProvider>
        <RouterProvider router={router} />
      </LanguageProvider>
    </CatchAll>
  </StrictMode>,
);

// Only for `pnpm dev`, see vite.config.ts. A build leaves this out, with everything that it imports.
if (import.meta.env.VITE_DEV_TOOLS) {
  void import('./dev-tools/main.tsx');
}
