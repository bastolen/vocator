import type { Request, RequestHandler } from 'express';

import type { Auth } from './auth.ts';

/** The screens for people who are not logged in yet. */
const loginScreens = ['/auth/login', '/auth/forgot-password', '/auth/choose-password'];

/** Whether a browser wants to open a page, and not to load data or a file. */
export const isPage = ({ method, headers }: Request) =>
  ['GET', 'HEAD'].includes(method) && Boolean(headers.accept?.includes('text/html'));

/**
 * Decides which addresses are screens. Everything under /auth needs a login, except the screens
 * above. All other addresses are for landing pages, see pages.ts. Without one, `notFound` answers.
 * The bare domain has the home page, or goes to the login when there is none. While there are no
 * users everyone goes to the setup. After that, /setup is an address like any other.
 * `web/src/session.tsx` does the same for what changes on an open page.
 */
export function createRedirects(auth: Auth, notFound: RequestHandler): RequestHandler {
  return async (request, response, next) => {
    if (!isPage(request)) {
      return next();
    }
    const path = request.path.replace(/(.)\/+$/, '$1');
    const redirect = (to: string) => response.set('Cache-Control', 'no-store').redirect(302, to);

    if (!(await auth.hasUsers())) {
      return path === '/setup' ? next() : redirect('/setup');
    }
    if (path === '/') {
      return redirect('/auth');
    }
    if (loginScreens.includes(path)) {
      return next();
    }
    if (path !== '/auth' && !path.startsWith('/auth/')) {
      return notFound(request, response, next);
    }
    if ((await auth.findUser(request, response)).user) {
      return next();
    }
    const to = path === '/auth' ? '' : `?to=${encodeURIComponent(request.originalUrl)}`;
    redirect(`/auth/login${to}`);
  };
}
