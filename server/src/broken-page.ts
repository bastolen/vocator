import type { Request, Response } from 'express';
import type { Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { formPageHeaders, pageHeaders } from './headers.ts';
import type { PageSite } from './page-site.ts';
import { fillPage, makePage } from './pages.ts';
import { drawPage, languageOf } from './small-page.ts';
import { defaultTheme } from './themes.ts';

/** For who works with Vocator, `drawPage` has the same words without the button. */
const words = {
  en: {
    title: 'This page does not work right now',
    text: 'This is not because of you. Try again in a few minutes.',
    again: 'Try again',
  },
  nl: {
    title: 'Deze pagina werkt nu even niet',
    text: 'Dit ligt niet aan jou. Probeer het over een paar minuten opnieuw.',
    again: 'Opnieuw proberen',
  },
};

/** Stands in the page until it is made. An empty link then opens the same address again. */
const sameAddress = 'https://same-address.invalid/';

/** After this it is made again the next time that someone needs it, for a change from elsewhere. */
const staysNew = 60_000;

export type BrokenPage = ReturnType<typeof createBrokenPage>;

/**
 * What a visitor sees when a landing page, a form or a link in an email does not work, in the look of
 * the default theme. It is made ahead, because the database may be what does not work.
 */
export function createBrokenPage(db: Kysely<Database>, pageSite: PageSite) {
  let kept: Record<keyof typeof words, { html: string; styles: string }> | undefined;
  let madeAt = 0;

  async function make(language: keyof typeof words, theme: { theme?: string }) {
    const { title, text, again } = words[language];
    const say = (text: string) => [{ type: 'text' as const, text }];
    const { html, styles } = await makePage(db, {
      ...{ format: 1, title, description: '', language, hidden: true, ...theme },
      blocks: [
        { id: 'title', type: 'heading', level: 1, text: say(title) },
        { id: 'text', type: 'text', lines: [{ text: say(text) }] },
        { id: 'again', type: 'button', text: say(again), link: sameAddress, align: 'start' },
      ],
    });
    const { address } = await pageSite.current();
    const filled = fillPage(html, address, { address: '', isHome: true });
    return { styles, html: filled.replaceAll(`href="${sameAddress}"`, 'href=""') };
  }

  /** Makes it again. When that does not work, the one from before stays. */
  async function refresh() {
    madeAt = Date.now();
    try {
      const theme = await defaultTheme(db);
      const [en, nl] = await Promise.all([make('en', theme), make('nl', theme)]);
      kept = { en, nl };
    } catch (error) {
      console.error('Could not make the page for when something does not work.', error);
    }
  }

  function send(request: Request, response: Response, status: number) {
    const language = languageOf(request);
    // Under /auth it is for people who work with Vocator, so there it does not look like a website.
    const page = isUnder(request, '/auth') ? undefined : kept?.[language];
    response
      .status(status)
      .set(page ? pageHeaders(page.styles, { scripts: [], data: [], frames: [] }) : formPageHeaders)
      .set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' })
      .vary('Accept-Language')
      .type('html');
    // A form can be in a frame on any website, and the browser would show an empty place there.
    if (isUnder(request, '/e')) {
      const policy = String(response.get('Content-Security-Policy'));
      response.set(
        'Content-Security-Policy',
        policy.replace("frame-ancestors 'none'", 'frame-ancestors *'),
      );
    }
    response.send(page?.html ?? drawPage(language, 'broken'));
    if (madeAt < Date.now() - staysNew) {
      void refresh();
    }
  }

  return { refresh, send };
}

const isUnder = ({ originalUrl }: Request, folder: string) =>
  originalUrl === folder ||
  originalUrl.startsWith(`${folder}/`) ||
  originalUrl.startsWith(`${folder}?`);

/** Whether a person looks at the answer in a browser. An API and a script get JSON. */
export const wantsPage = (request: Request) =>
  Boolean(request.headers.accept?.includes('text/html')) &&
  !request.get('Vocator-Form') &&
  !['/api', '/auth/api', '/webhooks'].some((folder) => isUnder(request, folder));
