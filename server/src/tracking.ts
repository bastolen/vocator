import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import express, { Router, type Request, type Response } from 'express';
import { sql, type Generated, type Kysely } from 'kysely';
import { z } from 'zod';

import type { ContactVisit, Database, NewContactVisit } from '@vocator/plugin-kit/server';

import { rangesCover } from './addresses.ts';
import { currentId } from './contacts.ts';
import type { Devices } from './devices.ts';
import { readWebsite } from './form-place.ts';
import { campaign, networkOf } from './form-visits.ts';
import type { Movers } from './merge-contacts.ts';
import type { PageSite } from './page-site.ts';
import { countView, isBrowser, today } from './page-views.ts';
import { isCode } from './personal-pages.ts';
import type { ScoreRules } from './point-rules.ts';
import { findSigned, readSigned, type FindTools } from './signed-in.ts';
import {
  cookies,
  eventKinds,
  eventLimits,
  isTracked,
  noticed,
  scriptPath,
  trackingModes,
  type EventKind,
  type Noticed,
  type TrackingMode,
} from './tracking-place.ts';
import type { Tracking, TrackingSettings } from './tracking-settings.ts';
import { tidyPage } from './visit-events.ts';
import { hasAgreed, hashOf, keepLink, visitorCode, withVisitor } from './visitors.ts';
import { addToVisit, follow, lockCode, signIn, withdraw } from './website-visits.ts';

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
  /** What it notices by itself, for people who are followed. */
  notices: Record<Noticed, boolean>;
  /** The websites where someone stays the same visitor. */
  websites: string[];
  /** Where the landing pages are, which can be another address than the one of the script. */
  pages: string;
  /** What the code from an email or another website is called in the address. */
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
const Happened = z
  .object({
    ...{ type: z.literal('event'), kind: z.enum(eventKinds) },
    /** The page where it happened. */
    address: z.string().max(4000),
    name: z.string().max(4000).trim().default(''),
    details: z
      .record(z.string().min(1).max(eventLimits.name), z.string().max(eventLimits.value))
      .refine((details) => Object.keys(details).length <= eventLimits.details)
      .default({}),
    // Only for a browser that may be followed.
    ...{ visitor: Code, agreed: z.boolean().default(false), touch: z.boolean().default(false) },
    domain: z.string().max(300).optional(),
  })
  .refine(({ kind, name }) => kind !== 'event' || (name && name.length <= eventLimits.name));
const Message = z.discriminatedUnion('type', [
  View,
  Happened,
  z.object({ type: z.literal('withdraw'), visitor: Code }),
  /** Someone clicks on a link to another website of ours. The script made the code. */
  z.object({ type: z.literal('leave'), visitor: Code, code: z.string().refine(isCode) }),
  /** Someone signed in on the website, and its server signed who that is. */
  z.object({
    ...{ type: z.literal('identify'), visitor: Code, agreed: z.boolean().default(false) },
    ...{ person: z.string().max(4000), signature: z.string().max(200) },
  }),
  /** Someone came to a landing page with such a link. */
  z.object({ type: z.literal('arrive'), code: z.string().refine(isCode) }),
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

/** What this browser did, as Vocator stores it. Nothing when nobody wants to know. */
function readEvent({ kind, name, details, address }: z.infer<typeof Happened>, tracking: Tracking) {
  const wanted: Record<EventKind, boolean> = {
    ...{ bottom: tracking.bottom, link: tracking.links, download: tracking.downloads },
    ...{ search: tracking.searches, event: true },
  };
  if (!wanted[kind]) {
    return;
  }
  const isAddress = kind === 'link' || kind === 'download';
  const isLeftOut = kind === 'bottom' || (kind === 'search' && !tracking.searchWords);
  const tidy = (text: string) => tidyTitle(text).slice(0, eventLimits.value).toWellFormed();
  return {
    ...{ kind, address, name: isLeftOut ? '' : tidy(isAddress ? tidyPage(name) : name) },
    details:
      kind === 'event'
        ? Object.fromEntries(
            Object.entries(details).map(([key, value]) => [tidyTitle(key), tidyTitle(value)]),
          )
        : {},
  };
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

const Website = z.string().transform((text, context) => {
  const website = readWebsite(text);
  if (!website) {
    context.addIssue({
      code: 'custom',
      message: 'has to look like a website, such as example.com',
    });
  }
  return website ?? '';
});
const Address = z.string().transform((text, context) => {
  const address = pathOf(text);
  if (!address) {
    context.addIssue({ code: 'custom', message: 'has to be an address, such as /courses' });
  }
  return address ?? '';
});
const Name = z.string().trim().min(1).max(eventLimits.name);
const AddedVisit = z
  .object({
    contactId: z.uuid(),
    website: Website,
    at: z.date().optional(),
    page: z
      .object({
        address: Address,
        title: z.string().default('').transform(tidyTitle),
        source: z.string().max(200).optional(),
        utm: z.record(z.string().max(50), z.string().max(200)).default({}),
      })
      .optional(),
    event: z
      .object({
        name: Name,
        address: Address.default('/'),
        details: z
          .record(Name, z.string().max(eventLimits.value))
          .refine((details) => Object.keys(details).length <= eventLimits.details, {
            message: `can have at most ${eventLimits.details} values`,
          })
          .default({}),
      })
      .optional(),
  })
  .refine(({ page, event }) => page ?? event, 'Give a page, an event, or both');
const KnownVisitor = z.object({ visitor: Code, website: Website });

type Told = (visit: ContactVisit) => Promise<unknown>;

interface Options {
  db: Kysely<Database>;
  publicUrl: string;
  /** The landing pages can have an address of their own. */
  pageSite: PageSite;
  settings: TrackingSettings;
  devices: Devices;
  movers: Movers;
  scores: ScoreRules;
  /** For finding the contact of someone who signed in on a website. */
  finding: FindTools;
  timeZone: () => Promise<string>;
  /** Whether someone who is logged in here looks. What they open does not count. */
  isColleague: (request: Request, response: Response) => Promise<boolean>;
}
export type Tracker = ReturnType<typeof createTracker>;

export function createTracker({
  db,
  publicUrl,
  pageSite,
  settings,
  devices,
  movers,
  scores,
  finding,
  timeZone,
  isColleague,
}: Options) {
  const router = Router();
  const own = new URL(publicUrl);
  const listeners: Told[] = [];
  const hasRoom = createLimit();
  const hasRoomForVisitor = createLimit();
  const mayAddVisitor = createLimit();

  /** Whether what this browser opens does not count. */
  const isLeftOut = async (request: Request, response: Response, ignored: string[]) =>
    rangesCover(ignored, request.ip) || isColleague(request, response);

  router.get('/', async (_request, response) => {
    const now = await settings.current();
    const { on, mode, websites } = now;
    const notices = Object.fromEntries(noticed.map((name) => [name, now[name]])) as Record<
      Noticed,
      boolean
    >;
    const address = new URL(scriptPath, publicUrl).href;
    const { address: pages } = await pageSite.current();
    response
      .set({
        // Short, because a website should soon notice another setting.
        'Cache-Control': 'public, max-age=300',
        'Cross-Origin-Resource-Policy': 'cross-origin',
      })
      .type('js')
      .send(
        writeScript({ on, mode, address, cookies, notices, websites, pages, code: visitorCode }),
      );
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
    const isOwn = await pageSite.isOwn(origin);
    const sent = readJson(request.body);
    const { data: message } = Message.safeParse(sent);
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
    if (message?.type === 'leave' || message?.type === 'arrive') {
      const has = hasRoom(network, tracking.perAddress);
      if (message.type === 'leave') {
        if (has) {
          await keepLink(db, message.visitor, message.code);
        }
        return void response.status(204).end();
      }
      // Another website asks people itself, so it does not get to know what they said here.
      return void response.json({ agreed: has && isOwn && (await hasAgreed(db, message.code)) });
    }
    if (message?.type === 'identify') {
      const { visitor, person, signature } = message;
      const isIgnored = await isLeftOut(request, response, tracking.ignored);
      if (!hasRoom(network, tracking.perAddress) || !isBrowser(request) || isIgnored) {
        return void response.status(204).end();
      }
      const key = await settings.key.read();
      const signed = key && readSigned(key.value, person, signature);
      if (!signed) {
        const error = key
          ? 'The signature is not right, so Vocator does not know who this is.'
          : 'There is no key for signed-in customers in the settings of Vocator.';
        return void response.status(403).json({ error });
      }
      const contactId = await findSigned(db, signed, finding);
      const mayFollow = message.agreed || (tracking.mode === 'follow' && !refuses(request));
      if (contactId && mayFollow) {
        await signIn(db, {
          ...{
            code: visitor,
            website: website ?? own.host,
            agreed: message.agreed,
            contactId,
            movers,
          },
          mayAdd: () => mayAddVisitor(network, mostNewVisitors),
        });
      }
      // The website signed it, so it may know that Vocator does not have this person yet.
      return void response.json({ found: Boolean(contactId) });
    }
    const address = message && pathOf(message.address);
    if (!message || !address) {
      const { name, details, value } = eventLimits;
      const isEvent = z.object({ type: z.literal('event') }).safeParse(sent).success;
      const error = isEvent
        ? `An event needs a name of at most ${name} characters. It can have ${details} values of at most ${value} characters.`
        : 'This is not a view.';
      return void response.status(400).json({ error });
    }
    const view = message.type === 'view' ? message : undefined;
    const event =
      message.type === 'event' ? readEvent({ ...message, address }, tracking) : undefined;
    // From here on the answer is always the same, whether it counts or not.
    response.status(204);
    const sendsOwn = view?.automatic && website && isTracked(tracking.ownViews, website);
    if (
      !(view ?? event) ||
      sendsOwn ||
      !isBrowser(request) ||
      !hasRoom(network, tracking.perAddress) ||
      (message.visitor && !hasRoomForVisitor(message.visitor, tracking.perVisitor)) ||
      (await isLeftOut(request, response, tracking.ignored))
    ) {
      return void response.end();
    }
    const title = tidyTitle(view?.title ?? '');
    const page = isOwn ? await findOwn(address) : undefined;
    if (isOwn && !page) {
      return void response.end();
    }
    if (view && !view.counted) {
      await (page
        ? countView(db, page.id, await timeZone())
        : countOther(website ?? '', address, title));
    }
    const mayFollow = message.agreed || (tracking.mode === 'follow' && !refuses(request));
    if (message.visitor && mayFollow) {
      const code = message.visitor;
      const place = website ?? own.host;
      const visit = await follow(db, {
        ...{ code, website: place, isLanding: isOwn, agreed: message.agreed, event },
        page: view && {
          address,
          title,
          pageId: page?.id,
          source: sourceOf(view.source, place),
          utm: view.utm,
        },
        ...{ devices, request, hasTouch: message.touch, movers, scores, from: view?.code },
        mayAdd: () => mayAddVisitor(network, mostNewVisitors),
      });
      if (visit) {
        tell(visit);
        keepCookie(response, { code, domain: message.domain, website: place });
      }
    }
    response.end();
  });

  /** Nobody waits for it, and a mistake in one changes nothing for the others. */
  function tell(visit: ContactVisit) {
    for (const run of listeners) {
      Promise.resolve(visit)
        .then(run)
        .catch((error) => console.error('Something could not react to a visit.', error));
    }
  }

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
      .where('deletedAt', 'is', null)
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
    /** Runs after someone who is followed opened a page or did something. */
    whenVisited: (run: Told) => void listeners.push(run),
    /** A page or an event that a plugin tells about. Gives whether it was added. */
    async addVisit(added: NewContactVisit, plugin: { id: string; title: string }) {
      const { page, event, at, ...given } = AddedVisit.parse(added);
      if (!(await settings.current()).on) {
        return false;
      }
      const visit = await db.transaction().execute(async (transaction) => {
        const contactId = await currentId(transaction, given.contactId);
        // Two of them at the same moment are one visit.
        await lockCode(transaction, `${contactId} ${given.website}`);
        return addToVisit(transaction, {
          ...{ contactId, website: given.website, page, at, plugin, scores },
          event: event && { kind: 'event', ...event },
        });
      });
      tell(visit);
      return true;
    },
    /** A plugin knows who uses a browser. Gives whether Vocator may follow it. */
    async recognizeVisitor(
      given: { visitor: string; contactId: string; website: string },
      plugin: string,
    ) {
      const { visitor, website } = KnownVisitor.parse(given);
      if (!(await settings.current()).on) {
        return false;
      }
      const contactId = await currentId(db, given.contactId);
      return signIn(db, {
        ...{ code: visitor, website, contactId, plugin, movers },
        // The script only gives the number when it may follow this person.
        agreed: false,
        mayAdd: () => true,
      });
    },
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
        ((await pageSite.isOwn(origin))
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
