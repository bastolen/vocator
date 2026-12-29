import { wantedPage } from '../session.tsx';

/**
 * Where to go after signing in with the developer tools. From a screen for signing in that is the page
 * someone wanted to see, just like after a normal login. Any other page only has to load again.
 */
export const pageAfterSignIn = () =>
  /^\/(setup|auth\/(login|forgot-password|choose-password|setup))(\/|$)/.test(location.pathname)
    ? wantedPage()
    : undefined;
