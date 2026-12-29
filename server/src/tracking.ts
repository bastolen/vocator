import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import express, { Router, type Request, type Response } from 'express';
import { sql, type Generated, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database } from '@vocator/plugin-kit/server';

import { rangesCover } from './addresses.ts';
import type { Devices } from './devices.ts';
import { readWebsite } from './form-place.ts';
import { campaign, networkOf } from './form-visits.ts';
import type { Movers } from './merge-contacts.ts';
import { countView, isBrowser, today } from './page-views.ts';
import { isCode } from './personal-pages.ts';
import {
  cookies,
  isTracked,
  scriptPath,
  trackingModes,
  type TrackingMode,
} from './tracking-place.ts';
import type { TrackingSettings } from './tracking-settings.ts';
import { hashOf, visitorCode, withVisitor } from './visitors.ts';
import { follow, withdraw } from './website-visits.ts';

/**
 * Website tracking: the script at `/vo.js` for websites and landing pages, and the views that it sends
 * to that same address. Without permission it only counts, and stores nothing about who looks.
 */

declare module '@vocator/plugin-kit/server' {
  interface Database {
    /** The pages of websites with the script. */
    websitePages: {
      id: Generated<string>;
      /** Such as `shop.example.com`, without `www.`. */
      website: string;
      address: string;
      title: string;
      lastViewAt: Generated<Date>;
    };
    /** How often visitors opened them, for every day in the time zone of Vocator. */
    websitePageViews: { pageId: string; day: string; views: number };
  }
}

/** So many pages of a website count. Anyone can make up addresses, and they would fill the database. */
export const mostPages = 10_000;

const source = readFileSync(join(import.meta.dirname, 'vo.js'), 'utf8');

/** What the script knows from the start. */
interface ScriptSettings {
  on: boolean;
  mode: TrackingMode;
  /** Where it sends the views. */
  address: string;
  cookies: typeof cookies;
  /** What the code from an email is called in the address. */
  code: string;
}
/** Everything is inside a function, so the website cannot have the same names. */
export const writeScript = (settings: ScriptSettings) => `;(() => {
'use strict'
const settings = ${JSON.stringify(settings)}
${source}
})()
`;

/** How many new visitors one IP address can add in a minute. Anyone can make up numbers of browsers. */
export const mostNewVisitors = 60;

const Code = z.string().regex(/^[\da-f]{32}$/);
const View = z.object({
  type: z.literal('view'),
  address: z.string().max(4000),
  title: z.string().max(4000).default(''),
  /** The script did it by itself. */
  automatic: z.boolean().default(false),
  /** It counted already, and only the visit is new. */
  counted: z.boolean().default(false),
  /** The number in the cookie of a browser that may be followed. */
  visitor: Code.optional(),
  /** Whether the person said yes. */
  agreed: z.boolean().default(false),
  /** The website that they came from, such as `www.google.com`. */
  source: z.string().max(300).optional(),
  utm: z.partialRecord(z.enum(campaign), z.string().trim().min(1).max(200)).default({}),
  /** The code from the link in an email. */
  code: z.string().refine(isCode).optional(),
  /** Whether it has a touch screen. */
  touch: z.boolean().default(false),
  /** Where the script put the cookie. */
  domain: z.string().max(300).optional(),
});
const Message = z.discriminatedUnion('type', [
  View,
  z.object({ type: z.literal('withdraw'), visitor: Code }),
]);

/**
 * The address of a page, without what comes after a question mark, because that can be about a person.
 * Nothing when it is far too long.
 */
export function pathOf(address: string) {
  const path = address.split(/[?#]/, 1)[0];
  if (!path?.startsWith('/') || !URL.canParse(`http://localhost${path}`)) {
    return;
  }
  // Almost every website has the same page with and without the last slash.
  const { pathname } = new URL(`http://localhost${path}`);
  const short = pathname.replace(/(?!^)\/+$/, '');
  return short.length <= 1000 ? short : undefined;
}

const tidyTitle = (title: string) =>
  title
    .replace(/[\p{Cc}\s]+/gu, ' ')
    .trim()
    .slice(0, 300)
    .toWellFormed();

/** Counts per minute, only in memory. After that minute, the addresses are forgotten. */
function createLimit() {
  let minute = 0;
  let counted = new Map<string, number>();
  /** Whether there is room for one more. */
  return (address: string, most: number) => {
    const now = Math.floor(Date.now() / 60_000);
    if (now !== minute) {
      minute = now;
      counted = new Map();
    }
    const count = (counted.get(address) ?? 0) + 1;
    counted.set(address, count);
    return count <= most;
  };
}

interface Options {
  db: Kysely<Database>;
  publicUrl: string;
  settings: TrackingSettings;
  devices: Devices;
  movers: Movers;
  timeZone: () => Promise<string>;
  /** Whether someone who is logged in here looks. What they open does not count. */
  isColleague: (request: Request, response: Response) => Promise<boolean>;
}
export type Tracker = ReturnType<typeof createTracker>;

export function createTracker({
  db,
  publicUrl,
  settings,
  devices,
  movers,
  timeZone,
  isColleague,
}: Options) {
  const router = Router();
  const own = new URL(publicUrl);
  const hasRoom = createLimit();
  const hasRoomForVisitor = createLimit();
  const mayAddVisitor = createLimit();

  /** Whether what this browser opens does not count. */
  const isLeftOut = async (request: Request, response: Response, ignored: string[]) =>
    rangesCover(ignored, request.ip) || isColleague(request, response);

  router.get('/', async (_request, response) => {
    const { on, mode } = await settings.current();
    const address = new URL(scriptPath, publicUrl).href;
    response
      .set({
        // Short, because a website should soon notice another setting.
        'Cache-Control': 'public, max-age=300',
        'Cross-Origin-Resource-Policy': 'cross-origin',
      })
      .type('js')
      .send(writeScript({ on, mode, address, cookies, code: visitorCode }));
  });

  // The script sends it as plain text, so a browser does not ask first whether that is allowed.
  router.post('/', express.text({ limit: '20kb' }), async (request, response) => {
    const origin = request.get('Origin') ?? '';
    response.set({ 'Cache-Control': 'no-store', Vary: 'Origin' });
    if (URL.canParse(origin)) {
      // With the login of a colleague, when the website has the same domain as Vocator. The answer never
      // says anything about who looks.
      response.set({
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Credentials': 'true',
      });
    }
    const tracking = await settings.current();
    const website = readWebsite(origin);
    const isOwn = origin === own.origin;
    const { data: message } = Message.safeParse(readJson(request.body));
    const network = networkOf(request.ip) ?? '';
    // Also from a website that is not in the list any more.
    if (message?.type === 'withdraw') {
      if (hasRoom(network, tracking.perAddress)) {
        await withdraw(db, message.visitor, website ?? own.host);
      }
      return void response.status(204).end();
    }
    if (!tracking.on) {
      return void response.status(403).json({ error: 'Website tracking is off in Vocator.' });
    }
    if (!isOwn && !(website && isTracked(tracking.websites, website))) {
      const error = 'This website is not in the list of websites in the settings of Vocator.';
      return void response.status(403).json({ error });
    }
    const view = message;
    const address = view && pathOf(view.address);
    if (!view || !address) {
      return void response.status(400).json({ error: 'This is not a view.' });
    }
    // From here on the answer is always the same, whether it counts or not.
    response.status(204);
    const sendsOwn = view.automatic && website && isTracked(tracking.ownViews, website);
    if (
      sendsOwn ||
      !isBrowser(request) ||
      !hasRoom(network, tracking.perAddress) ||
      (view.visitor && !hasRoomForVisitor(view.visitor, tracking.perVisitor)) ||
      (await isLeftOut(request, response, tracking.ignored))
    ) {
      return void response.end();
    }
    const title = tidyTitle(view.title);
    const page = isOwn ? await findOwn(address) : undefined;
    if (isOwn && !page) {
      return void response.end();
    }
    if (!view.counted) {
      await (page
        ? countView(db, page.id, await timeZone())
        : countOther(website ?? '', address, title));
    }
    const mayFollow = view.agreed || (tracking.mode === 'follow' && !refuses(request));
    if (view.visitor && mayFollow) {
      const code = view.visitor;
      const place = website ?? own.host;
      const isFollowed = await follow(db, {
        ...{ code, website: place, address, title, agreed: view.agreed },
        ...{ source: sourceOf(view.source, place), utm: view.utm },
        ...{ devices, request, hasTouch: view.touch, movers, from: view.code },
        mayAdd: () => mayAddVisitor(network, mostNewVisitors),
      });
      if (isFollowed) {
        keepCookie(response, { code, domain: view.domain, website: place });
      }
    }
    response.end();
  });

  /**
   * Safari keeps a cookie of a script for a week. One from a server under the same domain stays longer, so
   * then the answer sets it again.
   */
  function keepCookie(
    response: Response,
    { code, domain, website }: { code: string; domain?: string; website: string },
  ) {
    const isBelow = (host: string) => host === domain || host.endsWith(`.${domain}`);
    const isShared = domain && isBelow(own.hostname) && isBelow(website.replace(/:\d+$/, ''));
    if (isShared) {
      response.cookie(cookies.visitor, code, {
        ...{ domain, path: '/', maxAge: 365 * 24 * 60 * 60 * 1000, sameSite: 'lax' },
        secure: own.protocol === 'https:',
      });
    }
  }

  /** A landing page. Anything else at the address of Vocator is not for visitors. */
  function findOwn(path: string) {
    const address = path.slice(1).toLowerCase();
    return db
      .selectFrom('pages')
      .select('id')
      .where((is) => (address ? is('address', '=', address) : is('isHome', '=', true)))
      .where('published', 'is not', null)
      .where(sql<boolean>`published -> 'untracked' is null`)
      .executeTakeFirst();
  }

  async function countOther(website: string, address: string, title: string) {
    const page = (await seen(website, address, title)) ?? (await add(website, address, title));
    if (page) {
      await db
        .insertInto('websitePageViews')
        .values({ pageId: page.id, day: today(await timeZone()), views: 1 })
        .onConflict((row) =>
          row.columns(['pageId', 'day']).doUpdateSet({ views: sql`website_page_views.views + 1` }),
        )
        .execute();
    }
  }

  const seen = (website: string, address: string, title: string) =>
    db
      .updateTable('websitePages')
      .set({ lastViewAt: sql`now()`, ...(title && { title }) })
      .where('website', '=', website)
      .where('address', '=', address)
      .returning('id')
      .executeTakeFirst();

  /** Nothing when the website has too many already. */
  const add = (website: string, address: string, title: string) =>
    db
      .insertInto('websitePages')
      .columns(['website', 'address', 'title'])
      .expression(
        sql`select ${website}, ${address}, ${title} where (
          select count(*) from website_pages where website = ${website}
        ) < ${mostPages}`,
      )
      .onConflict((row) =>
        row.columns(['website', 'address']).doUpdateSet({ lastViewAt: sql`now()` }),
      )
      .returning('id')
      .executeTakeFirst();

  return {
    router,
    /**
     * The address of a link in an email, with a code that says who clicked. Only for websites with the
     * script, which uses it after permission.
     */
    async forLink(address: string, person: { contactId: string; sentId: string }) {
      const { on, websites } = await settings.current();
      const { origin, pathname } = new URL(address);
      const website = readWebsite(address);
      const hasScript =
        on &&
        (origin === own.origin
          ? await findOwn(pathOf(pathname) ?? pathname)
          : website && isTracked(websites, website));
      return hasScript ? withVisitor(db, address, person) : address;
    },
    /**
     * The browser that sends a form. The script on the website gives the number. A page of Vocator itself
     * gets the cookie, when it has the same domain as the website.
     */
    async findBrowser(request: Request, given?: string) {
      const code = Code.safeParse(given ?? cookieIn(request, cookies.visitor)).data;
      if (!code || !(await settings.current()).on) {
        return;
      }
      const browser = await db
        .selectFrom('websiteBrowsers')
        .select('id')
        .where('codeHash', '=', hashOf(code))
        .where('withdrawnAt', 'is', null)
        .executeTakeFirst();
      return browser?.id;
    },
    /**
     * What a landing page gets, and whether the server counts this view. When the script starts off, the
     * server counts nothing either, and the script does it once the website says that it may.
     */
    async forPage(request: Request, response: Response, untracked: boolean) {
      const { on, mode, ignored } = await settings.current();
      if (!on) {
        return { counts: true };
      }
      // The answer that someone gave on a page before this one wins.
      const isOff = (choiceOf(request) ?? mode) === 'off';
      const counts =
        !isOff &&
        !(await isLeftOut(request, response, ignored).catch((error) => {
          console.error('Vocator could not find out who opened a landing page.', error);
          return false;
        }));
      const counted = isOff ? '' : ' data-counted';
      const script = `<script async src="${scriptPath}"${counted}></script>`;
      return { counts, ...(!untracked && { script }) };
    },
  };
}

/** Another website than this one. */
function sourceOf(host: string | undefined, website: string) {
  const source = readWebsite(host ?? '');
  return source === website ? undefined : source;
}

const cookieIn = (request: Request, name: string) =>
  request.headers.cookie?.match(new RegExp(`(?:^|; )${name}=(\\w+)`))?.[1];

/** What the website said last, when it shares its cookies with the landing pages. */
function choiceOf(request: Request) {
  const choice = cookieIn(request, cookies.choice);
  return trackingModes.find((mode) => mode === choice);
}

/** Whether the browser says that this person does not want to be followed. */
const refuses = (request: Request) => request.get('Sec-GPC') === '1' || request.get('DNT') === '1';

function readJson(body: unknown): unknown {
  try {
    return JSON.parse(String(body));
  } catch {
    return undefined;
  }
}
