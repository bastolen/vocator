import { Router, type Request, type RequestHandler } from 'express';
import { sql, type ColumnType, type Generated, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext } from '@vocator/plugin-kit/server';

import { record, type Kind } from './activity.ts';
import { putInBin, type BinKind } from './bin.ts';
import { byPerson } from './by.ts';
import { copyCategories } from './category-links.ts';
import { Words, type KnownFields, type Person, type Problem } from './email-content.ts';
import { escape, fillHtml, type Pieces } from './email-render.ts';
import { fail, isTaken } from './errors.ts';
import { lockHtml } from './finished-html.ts';
import {
  pageHeaders,
  pagePreviewHeaders,
  personalHeaders,
  taggedHeaders,
  type PageNeeds,
} from './headers.ts';
import { readPageKnown } from './merge-sources.ts';
import { visibleContact } from './merge-values.ts';
import {
  addressFrom,
  addressProblem,
  pageLanguages,
  findPageProblems,
  mostAddress,
  newPage,
  PageContent,
} from './page-content.ts';
import { findMissingForms, formScript, formsPath } from './page-forms.ts';
import { findPagePluginProblems, isOnlyForEmails, pluginPath } from './page-plugins.ts';
import { renderPage, type MadePage } from './page-render.ts';
import type { PageSite } from './page-site.ts';
import { countView, isPerson, readViews, recentViews } from './page-views.ts';
import { findBlocks, readContent, withPatterns } from './pattern-blocks.ts';
import { codeName, personalIn, readForPage, readVisitor } from './personal-pages.ts';
import { findGone, keepPagePictures, picturesOf } from './pictures.ts';
import type { Maker, PluginBlocks } from './plugin-blocks.ts';
import { sure } from './sure.ts';
import { defaultTheme, themeOf } from './themes.ts';
import { scriptPath } from './tracking-place.ts';
import type { Tracker } from './tracking.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    pages: {
      id: Generated<string>;
      name: string;
      /** What comes behind the domain, without the first slash. */
      address: string;
      /** The page on the bare domain. There is at most one. */
      isHome: Generated<boolean>;
      draft: PageContent;
      revision: string;
      /** What visitors get. */
      published: PageContent | null;
      publishedRevision: string | null;
      publishedAt: Date | null;
      /** The HTML of what visitors get. */
      made: MadePage | null;
      /** Since when it is in the bin. */
      deletedAt: ColumnType<Date | null, never, Date | null>;
      createdBy: string | null;
      createdAt: Generated<Date>;
      changedBy: string | null;
      changedAt: Generated<Date>;
    };
    pageAddresses: { address: string; pageId: string };
    pagePictures: { pageId: string; pictureId: string };
  }
}

const Id = z.object({ id: z.uuid() });
const Name = Words(200).pipe(z.string().trim().min(1));
const Named = z.object({ name: Name });
const Address = z
  .string()
  .max(mostAddress)
  .transform((address) => address.trim().replace(/^\/+|\/+$/g, ''));
const NewPage = z.object({
  name: Name,
  address: Address.optional(),
  language: z.enum(pageLanguages).default('en'),
});
const Revision = z.string().regex(/^[0-9a-f]{32}$/);
const ofRevision = z.object({ revision: Revision });
/** The same as for the draft of an email. */
const Draft = z.object({
  content: PageContent,
  from: z.array(Revision).min(1).max(100),
  to: Revision,
});
const Period = z.object({ days: z.coerce.number().int().min(1).max(366).default(30) });
const Shown = z.object({
  version: z.literal('live').optional(),
  /** Shows the page as this contact gets it from an email. */
  contact: z.uuid().optional(),
});

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  maker: Maker;
  pageSite: PageSite;
  /** For which day a view counts. */
  timeZone: () => Promise<string>;
}

/** The routes to work on landing pages, at `/auth/api/pages`. */
export function pagesRouter({ db, allow, maker, pageSite, timeZone }: Options) {
  const { plugins } = maker;
  const router = Router();

  router.get('/', allow('pages.view'), async (_request, response) => {
    const pages = await db
      .selectFrom('pages')
      .leftJoin('users', 'users.id', 'pages.changedBy')
      .select(['pages.id', 'pages.name', 'address', 'isHome', 'changedAt'])
      .select('users.name as changedBy')
      .select(recentViews(30, await timeZone()).as('views'))
      .select(sql<boolean>`published_revision is distinct from revision`.as('changed'))
      .select(sql<boolean>`published is not null`.as('published'))
      .where('pages.deletedAt', 'is', null)
      .orderBy((row) => row.fn('lower', ['pages.name']))
      .orderBy('pages.id')
      .execute();
    response.json({ pages, publicUrl: (await pageSite.current()).address });
  });

  router.post('/', allow('pages.edit'), async (request, response) => {
    const { name, address, language } = NewPage.parse(request.body);
    const id = await change(async (transaction) => {
      const draft = { ...newPage(name, language), ...(await defaultTheme(transaction)) };
      const at = address ? await take(transaction, address) : await findFree(transaction, name);
      const id = await add(transaction, request, name, at, draft);
      await write(transaction, request, 'page.made', { id, name }, { address: at });
      return id;
    });
    response.status(201).json({ id });
  });

  router.get('/:id', allow('pages.view'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const page = await db
      .selectFrom('pages')
      .leftJoin('users', 'users.id', 'pages.changedBy')
      .select(['pages.id', 'pages.name', 'address', 'isHome', 'draft', 'revision'])
      .select(['published', 'publishedRevision', 'publishedAt'])
      .select(['changedAt', 'changedBy as changedById', 'users.name as changedBy'])
      .where('pages.id', '=', id)
      .where('pages.deletedAt', 'is', null)
      .executeTakeFirst();
    if (!page) {
      throw noPage();
    }
    const draft = await readContent(db, page.draft);
    const { address: publicUrl, tagCode } = await pageSite.current();
    const problems = await problemsOf(db, draft, plugins);
    response.json({ ...page, draft, publicUrl, hasTagCode: Boolean(tagCode), problems });
  });

  /** The page as visitors get it, or as it will be, for in a frame. */
  router.get('/:id/preview', allow('pages.view'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { version, contact } = Shown.parse(request.query);
    const page = await db
      .selectFrom('pages')
      .select(['address', 'isHome', 'draft', 'made'])
      .where('id', '=', id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    if (!page || (version && !page.made)) {
      throw noPage();
    }
    const made = version ? sure(page.made) : await makePage(db, page.draft, plugins);
    const contactId = contact && (await visibleContact(db, contact, request.user));
    const person = contactId
      ? await readForPage(db, contactId, personalIn(made.html), { plugins, timeZone })
      : {};
    // Without this, a link would open inside the frame.
    const shown = fillPage(made.html, (await pageSite.current()).address, page, person)
      .replace('<head>', '<head>\n<base target="_blank">')
      // Someone can try a form here, and Vocator does not save what they send.
      .replaceAll(' data-vocator-form="', ' data-preview data-vocator-form="');
    const headers = pagePreviewHeaders(needsOf(made, maker, maker.publicUrl));
    response.set(headers).type('html').send(shown);
  });

  /** How often visitors got the page on each of the last days. */
  router.get('/:id/views', allow('pages.view'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { days } = Period.parse(request.query);
    const page = await db
      .selectFrom('pages')
      .select('id')
      .where('id', '=', id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    if (!page) {
      throw noPage();
    }
    response.json(await readViews(db, id, { days, timeZone: await timeZone() }));
  });

  // The draft saves by itself, so this is not in the activity log.
  router.put('/:id', allow('pages.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { content, from, to } = Draft.parse(request.body);
    await db.transaction().execute(async (transaction) => {
      const page = await transaction
        .selectFrom('pages')
        .select('revision')
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!page) {
        throw noPage();
      }
      if (!from.includes(page.revision)) {
        throw draftChanged();
      }
      await transaction
        .updateTable('pages')
        .set({ draft: content, revision: to })
        .set({ changedBy: request.user.id, changedAt: sql`now()` })
        .where('id', '=', id)
        .execute();
    });
    response.json({ problems: await problemsOf(db, content, plugins) });
  });

  router.put('/:id/name', allow('pages.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { name } = Named.parse(request.body);
    await db.transaction().execute(async (transaction) => {
      const old = await transaction
        .selectFrom('pages')
        .select('name')
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!old) {
        throw noPage();
      }
      if (old.name === name) {
        return;
      }
      await transaction
        .updateTable('pages')
        .set({ name, changedBy: request.user.id, changedAt: sql`now()` })
        .where('id', '=', id)
        .execute();
      await write(transaction, request, 'page.renamed', { id, name }, { name: [old.name, name] });
    });
    response.json({ id });
  });

  /** Works right away, also for a published page. The old address goes on to the new one. */
  router.put('/:id/address', allow('pages.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { address: wanted } = z.object({ address: Address }).parse(request.body);
    await change(async (transaction) => {
      const old = await transaction
        .selectFrom('pages')
        .select(['name', 'address', 'published'])
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!old) {
        throw noPage();
      }
      if (old.address === wanted) {
        return;
      }
      const address = await take(transaction, wanted);
      await transaction
        .updateTable('pages')
        .set({ address, changedBy: request.user.id, changedAt: sql`now()` })
        .where('id', '=', id)
        .execute();
      // Nobody can know the address of a page that was never there.
      if (old.published) {
        await transaction
          .insertInto('pageAddresses')
          .values({ address: old.address, pageId: id })
          // It can have been the old address of one in the bin.
          .onConflict((conflict) => conflict.column('address').doUpdateSet({ pageId: id }))
          .execute();
      }
      const details = { address: [old.address, address] };
      await write(transaction, request, 'page.moved', { id, name: old.name }, details);
    });
    response.json({ id });
  });

  /** Visitors get the home page on the bare domain, as soon as it is published. */
  router.put('/:id/home', allow('pages.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { isHome } = z.object({ isHome: z.boolean() }).parse(request.body);
    await db.transaction().execute(async (transaction) => {
      // Two people can choose a home page at the same moment, and the last one wins.
      await sql`select pg_advisory_xact_lock(hashtext('home page'))`.execute(transaction);
      const page = await transaction
        .selectFrom('pages')
        .select(['name', 'address', 'isHome'])
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .executeTakeFirst();
      if (!page) {
        throw noPage();
      }
      if (page.isHome === isHome) {
        return;
      }
      if (isHome) {
        // One in the bin still knows that it was the home page, until another one is.
        await transaction
          .updateTable('pages')
          .set({ isHome: false })
          .where('isHome', '=', true)
          .execute();
      }
      await transaction.updateTable('pages').set({ isHome }).where('id', '=', id).execute();
      const { name, address } = page;
      const kind = isHome ? 'page.home' : 'page.not-home';
      await write(transaction, request, kind, { id, name }, { address });
    });
    response.json({ id });
  });

  /** The copy starts as a draft, with what is in the draft of this one. */
  router.post('/:id/copy', allow('pages.edit'), async (request, response) => {
    const { id: from } = Id.parse(request.params);
    const { name } = Named.parse(request.body);
    const id = await change(async (transaction) => {
      const page = await transaction
        .selectFrom('pages')
        .select(['name', 'draft'])
        .where('id', '=', from)
        .where('deletedAt', 'is', null)
        .executeTakeFirst();
      if (!page) {
        throw noPage();
      }
      const address = await findFree(transaction, name);
      const id = await add(transaction, request, name, address, page.draft);
      await copyCategories(transaction, 'pages', from, id);
      await write(transaction, request, 'page.copied', { id, name }, { from: page.name, address });
      return id;
    });
    response.status(201).json({ id });
  });

  /** Of two people who publish at the same time, the second hears that nothing is new. */
  router.post('/:id/publish', allow('pages.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { revision } = ofRevision.parse(request.body);
    await db.transaction().execute(async (transaction) => {
      // So nobody publishes a synced pattern of this page halfway.
      await lockHtml(transaction, 'one');
      const page = await transaction
        .selectFrom('pages')
        .select(['name', 'address', 'draft', 'revision', 'publishedRevision'])
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!page) {
        throw noPage();
      }
      if (page.revision !== revision) {
        throw draftChanged();
      }
      if (page.publishedRevision === revision) {
        throw fail(409, 'Nothing changed since you published it.', 'nothing-new');
      }
      if ((await problemsOf(transaction, page.draft, plugins)).length) {
        throw fail(400, 'This landing page is not finished.', 'page-not-finished');
      }
      const full = await withPatterns(transaction, page.draft);
      if (!PageContent.safeParse(full).success) {
        throw fail(400, 'This landing page is too long.', 'page-too-large');
      }
      // First, so nobody deletes a picture before the HTML is there.
      await keepPagePictures(transaction, id, full);
      await transaction
        .updateTable('pages')
        .set({ published: page.draft, publishedRevision: revision, publishedAt: new Date() })
        .set({ made: await makePage(transaction, page.draft, plugins) })
        .where('id', '=', id)
        .execute();
      const { name, address } = page;
      await write(transaction, request, 'page.published', { id, name }, { address });
    });
    response.json({ id });
  });

  /** Takes it offline. The draft stays as it is. */
  router.post('/:id/unpublish', allow('pages.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    await db.transaction().execute(async (transaction) => {
      const page = await transaction
        .updateTable('pages')
        .set(offline)
        .set({ changedBy: request.user.id, changedAt: sql`now()` })
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .where('published', 'is not', null)
        .returning(['name', 'address'])
        .executeTakeFirst();
      if (!page) {
        throw fail(409, 'This landing page is not published.', 'page-not-published');
      }
      await keepPagePictures(transaction, id);
      const { name, address } = page;
      await write(transaction, request, 'page.unpublished', { id, name }, { address });
    });
    response.json({ id });
  });

  /** Throws the draft away, and starts again from what visitors get. */
  router.post('/:id/discard', allow('pages.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { revision } = ofRevision.parse(request.body);
    await db.transaction().execute(async (transaction) => {
      const page = await transaction
        .selectFrom('pages')
        .select(['name', 'published', 'revision', 'publishedRevision'])
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .forUpdate()
        .executeTakeFirst();
      if (!page?.published) {
        throw noPage();
      }
      if (page.revision !== revision) {
        throw draftChanged();
      }
      if (page.publishedRevision === revision) {
        return;
      }
      // A new one for both, so an editor that is still open cannot save over it without knowing.
      const next = newRevision();
      await transaction
        .updateTable('pages')
        .set({ draft: page.published, revision: next, publishedRevision: next })
        .set({ changedBy: request.user.id, changedAt: sql`now()` })
        .where('id', '=', id)
        .execute();
      await write(transaction, request, 'page.discarded', { id, name: page.name });
    });
    response.json({ id });
  });

  router.delete('/:id', allow('pages.delete'), async (request, response) => {
    const { id } = Id.parse(request.params);
    await db.transaction().execute(async (transaction) => {
      const page = await transaction
        .updateTable('pages')
        .set({ deletedAt: sql`now()` })
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .returning(['name', 'address', 'createdBy'])
        .executeTakeFirst();
      if (!page) {
        return;
      }
      const { name, address, createdBy } = page;
      const item = { kind: 'page', id, name, ownerId: createdBy };
      await putInBin(transaction, item, byPerson(request));
      await write(transaction, request, 'page.deleted', { id, name }, { address });
    });
    response.json({ id });
  });

  /** Two people can want the same address at the same moment. */
  async function change<T>(work: (transaction: Kysely<Database>) => Promise<T>) {
    try {
      return await db.transaction().execute(work);
    } catch (error) {
      throw isTaken(error) ? addressTaken() : error;
    }
  }

  return router;
}

interface PageTools {
  pageSite: PageSite;
  timeZone: () => Promise<string>;
  tracker: Tracker;
}

/** Sends the landing page at an address, to everyone. The HTML is there already. */
export function publicPages(
  db: Kysely<Database>,
  maker: Maker,
  { pageSite, timeZone, tracker }: PageTools,
): RequestHandler {
  const { publicUrl, plugins } = maker;
  return async (request, response, next) => {
    if (!['GET', 'HEAD'].includes(request.method)) {
      return next();
    }
    const address = request.path.replace(/^\/|\/+$/g, '').toLowerCase();
    if (address && addressProblem(address)) {
      return next();
    }
    const page = await db
      .selectFrom('pages')
      .select(['id', 'address', 'isHome', 'made'])
      .select(sql<boolean>`published -> 'untracked' is not null`.as('untracked'))
      .select(sql<boolean>`published -> 'untagged' is not null`.as('untagged'))
      .where((is) => (address ? is('address', '=', address) : is('isHome', '=', true)))
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    if (page) {
      if (!page.made) {
        return next();
      }
      const { address: site, isApart, tagCode } = await pageSite.current();
      if (isApart && !(await pageSite.isHere(request))) {
        // The address can change in the settings, so a browser may not remember this.
        response.set({ 'Cache-Control': 'no-cache', 'Referrer-Policy': 'no-referrer' });
        return response.redirect(302, site + request.originalUrl);
      }
      const { html, styles } = page.made;
      const code = request.query[codeName];
      const person = await readVisitor(db, code, html, { plugins, timeZone }).catch((error) => {
        // Then it is the page for everyone.
        console.error('Vocator could not fill in a landing page.', error);
        return {};
      });
      const { counts, script } = await tracker.forPage(request, response, page.untracked);
      const needs = needsOf(page.made, maker, site);
      const shown = fillPage(html, site, page, person);
      // With a personal link, a page can have the details of someone, and every script could read them.
      const tags = page.untagged || code !== undefined ? undefined : tagCode;
      const added = [
        ...(tags ? [openVo] : []),
        ...(script ? [script] : []),
        ...(tags ? [tags] : []),
      ];
      response
        .set(pageHeaders(styles, script ? withTracking(needs, { publicUrl, site }) : needs))
        .set(tags ? taggedHeaders(publicUrl) : {})
        .set(code === undefined ? {} : personalHeaders)
        .type('html')
        // The first one is the real one, because text in the page is escaped.
        .send(
          added.length ? shown.replace('</head>', () => [...added, '</head>'].join('\n')) : shown,
        );
      // After the answer, so nobody waits for it and a mistake does not take the page away.
      if (counts && isPerson(request)) {
        try {
          await countView(db, page.id, await timeZone());
        } catch (error) {
          console.error('Vocator could not count a view.', error);
        }
      }
      return;
    }
    if (!address) {
      return next();
    }
    const moved = await db
      .selectFrom('pageAddresses')
      .innerJoin('pages', 'pages.id', 'pageId')
      .select('pages.address')
      .where('pageAddresses.address', '=', address)
      .where('pages.deletedAt', 'is', null)
      .where('published', 'is not', null)
      .executeTakeFirst();
    if (!moved) {
      return next();
    }
    const { search } = new URL(request.originalUrl, publicUrl);
    // Another page can take the old address, so a browser may not remember this.
    response.set('Cache-Control', 'no-cache').redirect(301, `/${moved.address}${search}`);
  };
}

/** So a tag manager can already use `vo` before the script is there. */
const openVo =
  '<script>window.vo = window.vo || function () { (vo.q = vo.q || []).push(arguments) }</script>';

/** The home page has two addresses. Search engines hear that the bare domain is the one to show. */
const pathOf = ({ address, isHome }: { address: string; isHome: boolean }) =>
  isHome ? '/' : `/${address}`;

/** What search engines ask for: which addresses there are, and which they can skip. */
export function forSearchEngines(db: Kysely<Database>, pageSite: PageSite) {
  const router = Router();

  router.get('/robots.txt', async (_request, response) => {
    const { address: site } = await pageSite.current();
    response.type('text').send(`User-agent: *\nDisallow: /auth\n\nSitemap: ${site}/sitemap.xml\n`);
  });

  router.get('/sitemap.xml', async (_request, response) => {
    const { address: site } = await pageSite.current();
    const pages = await db
      .selectFrom('pages')
      .select(['address', 'isHome', 'publishedAt'])
      .where('published', 'is not', null)
      .where('deletedAt', 'is', null)
      .where(sql<boolean>`published -> 'hidden' is null`)
      .orderBy('isHome', 'desc')
      .orderBy('address')
      // More than this is not allowed in one sitemap.
      .limit(50_000)
      .execute();
    const lines = pages.map(
      (page) =>
        `<url><loc>${escape(site + pathOf(page))}</loc>` +
        `<lastmod>${sure(page.publishedAt).toISOString()}</lastmod></url>`,
    );
    response
      .set('Cache-Control', 'no-cache')
      .type('application/xml')
      .send(
        [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
          ...lines,
          '</urlset>\n',
        ].join('\n'),
      );
  });
  return router;
}

const nothingHere = {
  en: {
    title: 'Page not found',
    text: 'There is no page at this address. It may have moved, or the link has a mistake.',
    home: 'Go to the home page',
  },
  nl: {
    title: 'Pagina niet gevonden',
    text: 'Er is geen pagina op dit adres. Misschien is die verhuisd, of klopt de link niet.',
    home: 'Naar de homepage',
  },
};

/** How long a page that was not found stays in memory. Robots ask for a lot that is not there. */
const keepNotFound = 60_000;

/** Tells a visitor that nothing is at an address, in the look of the default theme. */
export function notFoundPage(db: Kysely<Database>, pageSite: PageSite): RequestHandler {
  const kept = new Map<string, { until: number; made: Promise<MadePage> }>();
  async function make(language: keyof typeof nothingHere) {
    const { address: site } = await pageSite.current();
    const { title, text, home } = nothingHere[language];
    const homePage = await db
      .selectFrom('pages')
      .select('id')
      .where('isHome', '=', true)
      .where('deletedAt', 'is', null)
      .where('published', 'is not', null)
      .executeTakeFirst();
    const words = (text: string) => [{ type: 'text' as const, text }];
    return makePage(db, {
      ...{ format: 1, title, description: '', language, hidden: true },
      ...(await defaultTheme(db)),
      blocks: [
        { id: 'title', type: 'heading', level: 1, text: words(title) },
        { id: 'text', type: 'text', lines: [{ text: words(text) }] },
        ...(homePage
          ? [
              {
                ...{ id: 'home', type: 'button' as const, text: words(home) },
                ...{ link: `${site}/`, align: 'start' as const },
              },
            ]
          : []),
      ],
    });
  }
  return async (request, response) => {
    const language = request.acceptsLanguages('en', 'nl') === 'nl' ? 'nl' : 'en';
    let page = kept.get(language);
    if (!page || page.until < Date.now()) {
      page = { until: Date.now() + keepNotFound, made: make(language) };
      kept.set(language, page);
      page.made.catch(() => kept.delete(language));
    }
    const { html, styles } = await page.made;
    response
      .status(404)
      .set(pageHeaders(styles, { scripts: [], data: [], frames: [] }))
      .vary('Accept-Language')
      .type('html')
      .send(fillPage(html, (await pageSite.current()).address, { address: '', isHome: true }));
  };
}

/**
 * What the plugins of this page may load now. It is not stored, so a plugin that is gone gets
 * nothing any more, and its block shows what it has without a script.
 */
function needsOf(
  { plugins: names = [], forms }: MadePage,
  { plugins }: Maker,
  site: string,
): PageNeeds {
  const known = names.flatMap((name) => plugins.findPage(name) ?? []);
  const all = (list: string[]) => [...new Set(list)];
  const { origin } = new URL(site);
  return {
    scripts: all([
      ...(forms ? [origin + formScript] : []),
      ...known.flatMap(({ script, plugin }) => (script ? origin + pluginPath(plugin) : [])),
    ]),
    // Only the forms, and nothing else of Vocator.
    data: all([
      ...(forms ? [origin + formsPath] : []),
      ...known.flatMap(({ websites }) => websites.data),
    ]),
    frames: all([
      ...(forms ? [origin + formsPath] : []),
      ...known.flatMap(({ websites }) => websites.frames),
    ]),
  };
}

/** The script of website tracking, which always sends views to the address of Vocator itself. */
function withTracking(
  { scripts, data, frames }: PageNeeds,
  { publicUrl, site }: { publicUrl: string; site: string },
): PageNeeds {
  return {
    scripts: [...scripts, new URL(scriptPath, site).href],
    data: [...data, new URL(scriptPath, publicUrl).href],
    frames,
  };
}

/**
 * Fills in what someone only knows at a visit. The address of the landing pages can change. Without a person,
 * it has the words for an empty field.
 */
function fillPage(
  html: Pieces,
  site: string,
  page: { address: string; isHome: boolean },
  person: Person = {},
) {
  return fillHtml(html, { ...person, 'page:site': site, 'page:url': site + pathOf(page) });
}

/** With the picture for social media, which is not in a block. */
const withShared = ({ blocks, picture }: PageContent) => ({
  blocks: picture ? [...blocks, { id: 'picture', type: 'image' as const, picture }] : blocks,
});

export async function makePage(db: Kysely<Database>, draft: PageContent, plugins?: PluginBlocks) {
  const content = await withPatterns(db, draft);
  // One mistake in a block of a plugin would leave no page at all, so such a block is left out.
  const wrong = plugins ? findPagePluginProblems(content.blocks, plugins, 'drawing') : [];
  const leftOut = new Set(wrong.map(({ at }) => at));
  const { theme, css } = await themeOf(db, content);
  const pictures = await picturesOf(db, withShared(content));
  return renderPage(content, { ...theme, css }, pictures, plugins && { plugins, leftOut });
}

/** The published pages that miss something now, which was there when someone published them. */
export async function brokenPages(db: Kysely<Database>, plugins: PluginBlocks) {
  const pages = await db
    .selectFrom('pages')
    .select(['id', 'name', 'published'])
    .where('published', 'is not', null)
    .where('deletedAt', 'is', null)
    .orderBy((row) => row.fn('lower', ['name']))
    .execute();
  const broken: { id: string; name: string }[] = [];
  for (const { id, name, published } of pages) {
    if ((await problemsOf(db, sure(published), plugins)).length) {
      broken.push({ id, name });
    }
  }
  return broken;
}

const problemsOf = async (
  db: Kysely<Database>,
  content: PageContent,
  plugins: PluginBlocks,
): Promise<Problem[]> => {
  const known = await readPageKnown(db, plugins.sources);
  return [
    ...findPageProblems(content, known),
    ...(await findGone(db, withShared(content))),
    ...findPagePluginProblems(content.blocks, plugins),
    ...(await findPatternsNotForPages(db, content, plugins, known)),
    ...(await findMissingForms(db, content.blocks)),
  ];
};

/** The synced patterns that are gone, or that have something a page cannot have. */
async function findPatternsNotForPages(
  db: Kysely<Database>,
  { blocks }: PageContent,
  plugins: PluginBlocks,
  known: KnownFields,
) {
  const patterns = await findBlocks(db, blocks);
  return blocks.flatMap((block): Problem[] => {
    if (block.type !== 'pattern') {
      return [];
    }
    const inside = patterns.get(block.pattern);
    if (!inside) {
      return [{ at: block.id, problem: 'pattern' }];
    }
    if (isOnlyForEmails(inside, plugins, known)) {
      return [{ at: block.id, problem: 'only-emails' }];
    }
    const [first] = findPagePluginProblems(inside, plugins, 'drawing');
    return first ? [{ ...first, at: block.id }] : [];
  });
}

/**
 * Makes the published pages with this synced pattern again, after someone published it. Gives how
 * many there are. The draft of a page says for itself when the pattern does not fit any more.
 */
export async function renewPages(
  transaction: Kysely<Database>,
  pattern: string,
  plugins: PluginBlocks,
) {
  const place = JSON.stringify([{ type: 'pattern', pattern }]);
  const pages = await transaction
    .selectFrom('pages')
    .select(['id', 'published', 'deletedAt'])
    .where(sql<boolean>`published -> 'blocks' @> ${place}::jsonb`)
    .orderBy('id')
    .forUpdate()
    .execute();
  const known = await readPageKnown(transaction, plugins.sources);
  for (const { id, published, deletedAt } of pages) {
    const full = await withPatterns(transaction, sure(published));
    // One in the bin never stops someone. It then keeps what it had.
    const fits = () =>
      PageContent.safeParse(full).success &&
      !isOnlyForEmails(full.blocks, plugins, known) &&
      !findPagePluginProblems(full.blocks, plugins, 'drawing').length;
    if (deletedAt && !fits()) {
      continue;
    }
    if (isOnlyForEmails(full.blocks, plugins, known)) {
      throw fail(
        409,
        'This pattern has something that only an email can have, and it is on a landing page.',
        'pattern-on-pages',
      );
    }
    if (!PageContent.safeParse(full).success) {
      throw fail(400, 'A landing page with this pattern gets too long.', 'pattern-too-large');
    }
    // Its live version still has the block, so the new one would lose it.
    if (findPagePluginProblems(full.blocks, plugins, 'drawing').length) {
      throw fail(
        409,
        'A landing page with this pattern has a block of a plugin that does not work now.',
        'pattern-plugin-gone',
      );
    }
    await keepPagePictures(transaction, id, full);
    await transaction
      .updateTable('pages')
      .set({ made: await makePage(transaction, full, plugins) })
      .where('id', '=', id)
      .execute();
  }
  return pages.filter(({ deletedAt }) => !deletedAt).length;
}

/** Checks an address that someone chose. It can have been the old one of another page. */
async function take(db: Kysely<Database>, address: string) {
  const problem = addressProblem(address);
  if (problem === 'address-reserved') {
    throw fail(400, 'Vocator uses this address itself.', problem);
  }
  if (problem) {
    throw fail(400, 'An address has small letters, numbers, hyphens and slashes.', problem);
  }
  const other = await db
    .selectFrom('pages')
    .select('id')
    .where('address', '=', address)
    .where('deletedAt', 'is', null)
    .executeTakeFirst();
  if (other) {
    throw addressTaken();
  }
  await db.deleteFrom('pageAddresses').where('address', '=', address).execute();
  return address;
}

/** An address that fits the name. */
const findFree = (db: Kysely<Database>, name: string) => freeAddress(db, addressFrom(name));

/** The address itself, or with a number behind it when another page has or had it. */
async function freeAddress(db: Kysely<Database>, first: string) {
  const { rows } = await sql<{ address: string }>`
    select address from pages where starts_with(address, ${first}) and deleted_at is null
    union all
    select page_addresses.address from page_addresses join pages on pages.id = page_id
    where starts_with(page_addresses.address, ${first}) and deleted_at is null
  `.execute(db);
  const taken = new Set(rows.map(({ address }) => address));
  if (!taken.has(first)) {
    return first;
  }
  let number = 2;
  while (taken.has(`${first}-${number}`)) {
    number++;
  }
  return `${first}-${number}`;
}

/** Whether another page has the address of this one now. */
const takenAddress = async (db: Kysely<Database>, id: string) =>
  db
    .selectFrom('pages')
    .innerJoin('pages as other', 'other.address', 'pages.address')
    .select('pages.address')
    .where('pages.id', '=', id)
    .where('other.id', '!=', id)
    .where('other.deletedAt', 'is', null)
    .executeTakeFirst();

/** Its addresses work again. When another page has its address now, it gets a number and is offline. */
export const pageInBin: BinKind = {
  ...{ id: 'page', permission: 'pages.delete' },
  warn: takenAddress,
  async restore(db, id) {
    // Whoever chooses an address or a home page at the same moment waits.
    await sql`lock table pages in share row exclusive mode`.execute(db);
    const taken = await takenAddress(db, id);
    const { address } = await db
      .selectFrom('pages')
      .select('address')
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    await db
      .updateTable('pages')
      .set({ deletedAt: null })
      .$if(Boolean(taken), (query) => query.set(offline))
      .set({ address: taken ? await freeAddress(db, address) : address })
      .where('id', '=', id)
      .execute();
    if (taken) {
      await keepPagePictures(db, id);
    } else {
      await db.deleteFrom('pageAddresses').where('address', '=', address).execute();
    }
  },
  erase: (db, id) => db.deleteFrom('pages').where('id', '=', id).execute(),
};

const offline = { published: null, publishedRevision: null, publishedAt: null, made: null };

async function add(
  db: Kysely<Database>,
  { user }: Request,
  name: string,
  address: string,
  draft: PageContent,
) {
  const { id } = await db
    .insertInto('pages')
    .values({
      name,
      address,
      draft,
      revision: newRevision(),
      createdBy: user.id,
      changedBy: user.id,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

const newRevision = () => crypto.randomUUID().replaceAll('-', '');

const write = (
  db: Kysely<Database>,
  request: Request,
  kind: Kind,
  subject: { id: string; name: string },
  details = {},
) => record(db, { kind, userId: request.user.id, subject, details, address: request.ip });

export const noPage = () => fail(404, 'This landing page does not exist.', 'no-page');
const draftChanged = () => fail(409, 'Someone else changed this draft.', 'draft-changed');
const addressTaken = () => fail(409, 'Another landing page has this address.', 'address-taken');
