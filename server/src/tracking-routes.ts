import { randomBytes } from 'node:crypto';

import { Router, type RequestHandler } from 'express';
import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext } from '@vocator/plugin-kit/server';

import { record, type Kind } from './activity.ts';
import { fail } from './errors.ts';
import type { PageSite } from './page-site.ts';
import { today } from './page-views.ts';
import { notAllowed } from './permissions.ts';
import { inEnv } from './settings.ts';
import { scriptPath, type TrackingMode } from './tracking-place.ts';
import {
  readRanges,
  trackingRules,
  type Tracking,
  type TrackingSettings,
} from './tracking-settings.ts';

/** Saved in one way, so what someone pasted around a website is gone. */
const written = <T>(rule: z.ZodType<T, string>) =>
  z.object({ value: rule.transform((value) => write(value)), version: z.int() }).optional();
const write = (value: unknown) =>
  Array.isArray(value)
    ? value.join(', ')
    : typeof value === 'boolean'
      ? value
        ? 'on'
        : 'off'
      : String(value);

const Change = z.object({
  on: written(trackingRules.on),
  websites: written(trackingRules.websites),
  ownViews: written(trackingRules.ownViews),
  mode: written(trackingRules.mode),
  ignored: written(trackingRules.ignored),
  perAddress: written(trackingRules.perAddress),
  perVisitor: written(trackingRules.perVisitor),
  visitDays: written(trackingRules.visitDays),
  visitorDays: written(trackingRules.visitorDays),
  bottom: written(trackingRules.bottom),
  links: written(trackingRules.links),
  downloads: written(trackingRules.downloads),
  searches: written(trackingRules.searches),
  searchWords: written(trackingRules.searchWords),
});
/** Before the rules, so a wrong IP address gets an answer that the screen can translate. */
const Typed = z.object({ ignored: z.object({ value: z.string() }).optional() });
const OneValue = z.object({ value: z.string(), version: z.int() });
type Key = keyof typeof trackingRules;
const keys = Object.keys(trackingRules) as Key[];

const Period = z.object({ days: z.coerce.number().int().min(1).max(366).default(30) });
/** So many pages are in the list. The totals are of all of them. */
const mostShown = 50;

export interface TrackingSetting {
  value: string;
  version: number;
  /** Whether it comes from .env. */
  inEnv: boolean;
}
export type TrackingData = Record<Exclude<Key, 'ignored' | 'mode'>, TrackingSetting> & {
  mode: TrackingSetting & { value: TrackingMode };
  /** Only for administrators, because IP addresses are personal. */
  ignored?: TrackingSetting;
  /** Whether there is a key to sign who a customer is. Only for administrators. */
  key?: { isThere: boolean; inEnv: boolean };
  /** Where the landing pages are, and the tag manager on them. */
  pages: {
    /** The address of the screens. */
    publicUrl: string;
    /** Whether landing pages have another one, which a tag manager needs. */
    isApart: boolean;
    address: TrackingSetting;
    /** Only for administrators, who can change it. */
    tagCode?: TrackingSetting;
  };
  /** Where websites get the script. */
  script: string;
  /** The websites that sent a view, the last one first. `working` is for one in the last day. */
  seen: { website: string; lastViewAt: string; working: boolean }[];
};
export interface WebsiteViews {
  /** Every day from old to new, also those without a view. */
  days: { day: string; views: number }[];
  /** The most viewed ones in these days. */
  pages: { id: string; website: string; address: string; title: string; views: number }[];
}

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  publicUrl: string;
  pageSite: PageSite;
  tracking: TrackingSettings;
  timeZone: () => Promise<string>;
  /** Asks for the password again when that was a while ago. */
  confirmChanges: RequestHandler;
}

/** The settings of website tracking and the views of websites, at `/auth/api/tracking`. */
export function trackingRouter({
  db,
  allow,
  publicUrl,
  pageSite,
  tracking,
  timeZone,
  confirmChanges,
}: Options) {
  const { groups, key: signingKey } = tracking;
  const { groups: site } = pageSite;
  const router = Router();

  const textOf = (now: Tracking, key: Key) => write(now[key]);

  const shownOf = async (group: (typeof site)[keyof typeof site]) => {
    const { version } = await group.saved();
    const { value = '' } = (await group.read()) ?? {};
    return { value, version, inEnv: Boolean(group.env) };
  };

  router.get('/', allow('general.view'), async ({ user }, response) => {
    const now = await tracking.read();
    const shown = keys.filter((key) => key !== 'ignored' || user.admin);
    const found = await Promise.all(
      shown.map(async (key) => {
        const { version } = await groups[key].saved();
        return [key, { value: textOf(now, key), version, inEnv: Boolean(groups[key].env) }];
      }),
    );
    const seen = await db
      .selectFrom('websitePages')
      .select(['website', (row) => row.fn.max('lastViewAt').as('lastViewAt')])
      .select(sql<boolean>`max(last_view_at) > now() - interval '1 day'`.as('working'))
      .groupBy('website')
      .orderBy('lastViewAt', 'desc')
      .limit(50)
      .execute();
    const script = new URL(scriptPath, publicUrl).href;
    const key = user.admin && {
      isThere: Boolean(await signingKey.read()),
      inEnv: Boolean(signingKey.env),
    };
    const pages = {
      publicUrl,
      isApart: (await pageSite.current()).isApart,
      address: await shownOf(site.address),
      // Only for who can change it.
      tagCode: user.admin ? await shownOf(site.tagCode) : undefined,
    };
    response.json({ ...Object.fromEntries(found), script, seen, pages, ...(key && { key }) });
  });

  const onlyAdmins: RequestHandler = ({ user }, _response, next) => {
    if (!user.admin) {
      throw notAllowed();
    }
    next();
  };
  const notInEnv: (group: { env?: unknown }) => RequestHandler =
    (group) => (_request, _response, next) => {
      if (group.env) {
        throw inEnv();
      }
      next();
    };

  router.put(
    '/pages-address',
    allow('signed-in'),
    onlyAdmins,
    notInEnv(site.address),
    confirmChanges,
    async (request, response) => {
      const { user, ip, body } = request;
      const { value: typed, version } = OneValue.parse(body);
      const value = pageSite.readAddress(typed);
      const { value: from = '' } = (await site.address.saved()).values ?? {};
      if (value && value !== from) {
        await pageSite.check(value, request);
      }
      await db.transaction().execute(async (transaction) => {
        await site.address.save(transaction, { value }, version);
        if (from !== value) {
          const details = { from, to: value };
          await record(transaction, {
            ...{ kind: 'pages.address', userId: user.id, address: ip, details },
          });
        }
      });
      pageSite.forget();
      response.json({});
    },
  );

  // Its scripts run for every visitor of a landing page.
  router.put(
    '/tag-manager',
    allow('signed-in'),
    onlyAdmins,
    notInEnv(site.tagCode),
    confirmChanges,
    async ({ user, ip, body }, response) => {
      const { value: typed, version } = OneValue.parse(body);
      const value = typed.trim();
      if (value && !(await pageSite.current()).isApart) {
        throw fail(409, 'Landing pages need an address of their own first.', 'pages-not-apart');
      }
      const { value: from = '' } = (await site.tagCode.saved()).values ?? {};
      await db.transaction().execute(async (transaction) => {
        await site.tagCode.save(transaction, { value }, version);
        if (from !== value) {
          await record(transaction, {
            kind: value ? 'pages.tag-manager' : 'pages.tag-manager-deleted',
            ...{ userId: user.id, address: ip },
          });
        }
      });
      pageSite.forget();
      response.json({});
    },
  );

  // Who has the key can say who a visitor is, so only administrators make one. This is the only time
  // that anyone sees it.
  router.post(
    '/key',
    allow('signed-in'),
    onlyAdmins,
    notInEnv(signingKey),
    confirmChanges,
    async ({ user, ip }, response) => {
      const value = randomBytes(32).toString('base64url');
      await db.transaction().execute(async (transaction) => {
        await signingKey.save(transaction, { value });
        await record(transaction, { kind: 'tracking.key', userId: user.id, address: ip });
      });
      response.status(201).json({ key: value });
    },
  );

  router.delete(
    '/key',
    allow('signed-in'),
    onlyAdmins,
    notInEnv(signingKey),
    confirmChanges,
    async ({ user, ip }, response) => {
      await db.transaction().execute(async (transaction) => {
        const { numDeletedRows } = await transaction
          .deleteFrom('settings')
          .where('name', '=', 'tracking.key')
          .executeTakeFirst();
        if (numDeletedRows) {
          await record(transaction, { kind: 'tracking.key-deleted', userId: user.id, address: ip });
        }
      });
      response.json({});
    },
  );

  router.put('/', allow('general.edit'), async (request, response) => {
    const { ignored } = Typed.parse(request.body);
    if (ignored) {
      readRanges(ignored.value);
    }
    const change = Change.parse(request.body);
    const wanted = keys.flatMap((key) => {
      const setting = change[key];
      return setting ? [{ key, ...setting }] : [];
    });
    if (wanted.some(({ key }) => key === 'ignored') && !request.user.admin) {
      throw notAllowed();
    }
    if (wanted.some(({ key }) => groups[key].env)) {
      throw inEnv();
    }
    const before = await tracking.read();
    await db.transaction().execute(async (transaction) => {
      for (const { key, value, version } of wanted) {
        await groups[key].save(transaction, { value }, version);
        const from = textOf(before, key);
        if (from !== value) {
          await record(transaction, {
            kind: kindOf(key, value),
            userId: request.user.id,
            address: request.ip,
            // The log is also for people who may not see IP addresses here.
            details: ['on', 'ignored'].includes(key) ? {} : { from, to: value },
          });
        }
      }
    });
    tracking.forget();
    response.json({});
  });

  router.get('/views', allow('general.view'), async (request, response) => {
    const { days } = Period.parse(request.query);
    const now = today(await timeZone());
    const { rows } = await sql<WebsiteViews['days'][number]>`
      select to_char(day, 'YYYY-MM-DD') as day, coalesce(views, 0)::int as views
      from (select ${now} - ago as day from generate_series(0, ${days - 1}::int) ago) every_day
      left join (
        select day, sum(views) as views from website_page_views
        where day > ${now} - ${days}::int group by day
      ) counted using (day)
      order by day`.execute(db);
    const pages = await db
      .selectFrom('websitePages')
      .innerJoin('websitePageViews', 'websitePageViews.pageId', 'websitePages.id')
      .select(['id', 'website', 'address', 'title'])
      .select(sql<number>`sum(views)::int`.as('views'))
      .where(sql<boolean>`day > ${now} - ${days}::int`)
      .groupBy('websitePages.id')
      .orderBy('views', 'desc')
      .orderBy('website')
      .orderBy('address')
      .limit(mostShown)
      .execute();
    response.json({ days: rows, pages } satisfies WebsiteViews);
  });

  return router;
}

const kinds = {
  websites: 'tracking.websites',
  ownViews: 'tracking.own-views',
  mode: 'tracking.mode',
  ignored: 'tracking.ignored',
  perAddress: 'tracking.per-address',
  perVisitor: 'tracking.per-visitor',
  visitDays: 'tracking.visit-days',
  visitorDays: 'tracking.visitor-days',
  bottom: 'tracking.bottom',
  links: 'tracking.links',
  downloads: 'tracking.downloads',
  searches: 'tracking.searches',
  searchWords: 'tracking.search-words',
} as const satisfies Record<Exclude<Key, 'on'>, Kind>;
const kindOf = (key: Key, value: string): Kind =>
  key === 'on' ? (value === 'on' ? 'tracking.on' : 'tracking.off') : kinds[key];
