import { Router } from 'express';
import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, FixedLink, PluginContext } from '@vocator/plugin-kit/server';

import { record } from './activity.ts';
import { openCovers } from './email-blocks/old-cover.ts';
import { Words, type Content } from './email-content.ts';
import { linkName, piecesOf } from './email-render.ts';
import { ownLook } from './email-style.ts';
import { newRevision, noEmail } from './emails.ts';
import { fail } from './errors.ts';
import { finish, keepHtml, lockHtml } from './finished-html.ts';
import { changeLinks } from './link-content.ts';
import { matchPlaces, placesIn, type LinkPlace } from './link-places.ts';
import { withSources } from './old-fields.ts';
import { readContent } from './pattern-blocks.ts';
import { fixPattern, readPattern, type PatternToFix } from './pattern-fixes.ts';
import type { InPattern } from './pattern-links.ts';
import { notAllowed } from './permissions.ts';
import { keepPictures } from './pictures.ts';
import type { Maker } from './plugin-blocks.ts';
import { checkAddress, findLink, saveFixes, tagsFor, type By, type Place } from './sent-links.ts';
import { sure } from './sure.ts';
import { themeOf } from './themes.ts';

const Id = z.object({ id: z.uuid() });
const Address = Words(2000).pipe(z.string().trim().min(1));
/** The address that a link opens now, which is another one than in the email after a fix. */
const Which = z.object({ now: Address });
const Fix = Which.extend({
  address: Address,
  /** The keys of the places. */
  places: z.array(z.string().max(300)).min(1).max(1000),
  /** Also in the draft when that has other changes. Without other changes, it always gets it. */
  draft: z.boolean().default(false),
  /** The synced patterns that change too, which someone agreed to, and whether their draft does. */
  patterns: z
    .array(z.object({ id: z.uuid(), draft: z.boolean().default(false) }))
    .max(100)
    .default([]),
  /** What the new version says about itself, in the language of who does it. */
  note: Words(500).default(''),
});

/** What the window to fix a link shows. */
export interface LinkToFix {
  places: (Pick<LinkPlace, 'key' | 'kind' | 'label'> & {
    /** The synced patterns that it is in, maybe in one version only. */
    patterns: string[];
    /** Whether someone fixed it before. */
    wasFixed: boolean;
  })[];
  /** The synced patterns with this link. */
  patterns: { id: string; name: string }[];
  /** The address before the last fix. */
  old?: string;
  /** The places in the live version. */
  live: string[];
  /** The places in a draft with other changes, where someone chooses whether it changes there too. */
  draft: string[];
  /** The merge tags that the new address can have. */
  fields: string[];
  /** How many people opened the address that it has now. */
  people: number;
  /** In how many emails that went out the link goes through Vocator, and in how many it does not. */
  followed: number;
  notFollowed: number;
}

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  maker: Maker;
}

/** Other addresses for links in emails that went out already, at `/auth/api/emails/<id>/links`. */
export function emailLinksRouter({ db, allow, maker }: Options) {
  const router = Router();
  /** What is in the bin still has its links, for the people who got it. */
  async function mustBeThere(id: string) {
    const email = db.selectFrom('emails').select('id').where('id', '=', id);
    if (!(await email.where('deletedAt', 'is', null).executeTakeFirst())) {
      throw noEmail();
    }
  }

  router.get('/:id/links/fix', allow('emails.edit'), async ({ params, query }, response) => {
    const { id } = Id.parse(params);
    const which = Which.parse(query);
    await mustBeThere(id);
    const { html, places, inPattern } = await findLink(db, id, which.now, maker);
    const own = Map.groupBy(places, ({ key }) => key);
    const counts = await countEmails(db, id, [...new Set(places.map(({ htmlId }) => htmlId))]);
    const { people } = await db
      .selectFrom('emailClicks')
      .innerJoin('sentEmails', 'sentEmails.id', 'sentId')
      .select(sql<number>`count(distinct sent_id)::int`.as('people'))
      .where('emailId', '=', id)
      .where('automatic', '=', false)
      .where(sql<boolean>`coalesce(opened, link) = ${which.now}`)
      .executeTakeFirstOrThrow();
    const [live] = html;
    const inLive = places.filter(({ htmlId }) => htmlId === live?.id);
    const before = places.find(({ link, now }) => link !== now);
    response.json({
      ...{ ...counts, people, fields: tagsFor(html, places) },
      ...(before && { old: before.link }),
      live: inLive.map(({ key }) => key),
      draft: await findInDraft(
        db,
        id,
        inLive.filter((place) => !inPattern.has(place)),
        maker,
      ),
      patterns: await namesOf(db, [...inPattern.values()]),
      places: [...own].map(([key, all]) => ({
        ...{ key, kind: sure(all[0]).kind, label: sure(all[0]).label },
        patterns: [...new Set(all.flatMap((place) => inPattern.get(place)?.id ?? []))],
        wasFixed: all.some(({ link, now }) => link !== now),
      })),
    } satisfies LinkToFix);
  });

  /** What else changes with the patterns, before someone agrees to it. */
  router.post('/:id/links/patterns', allow('emails.edit'), async ({ params, body }, response) => {
    const { id } = Id.parse(params);
    const { now, places: keys } = Which.extend({ places: Fix.shape.places }).parse(body);
    await mustBeThere(id);
    const { places, inPattern } = await findLink(db, id, now, maker);
    const chosen = places.filter(({ key }) => keys.includes(key));
    const found: PatternToFix[] = [];
    for (const link of linksOf(chosen, places, inPattern)) {
      const pattern = await readPattern(db, { ...link, now, emailId: id }, maker);
      if (pattern) {
        found.push(pattern);
      }
    }
    response.json(found);
  });

  router.post('/:id/links/fix', allow('emails.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const fix = Fix.parse(request.body);
    const { user, ip } = request;
    if (fix.patterns.length && !user.may('patterns.edit')) {
      throw notAllowed();
    }
    const by = { userId: user.id, name: user.name, ip };
    const mayPages = user.may('pages.edit');
    const { fixed } = await fixLink(db, maker, { ...fix, id, by, mayPages });
    if (!fixed) {
      throw fail(409, 'This link is another one by now.', 'link-changed');
    }
    response.json({ id });
  });

  return router;
}

/** Which places in which patterns are chosen. When these are all of them, no key has to be the same. */
function linksOf(chosen: Place[], all: Place[], inPattern: Map<Place, InPattern>) {
  const keysOf = (places: Place[]) =>
    Map.groupBy(
      places.flatMap((place) => inPattern.get(place) ?? []),
      ({ id }) => id,
    );
  const every = keysOf(all);
  return [...keysOf(chosen)].map(([id, some]) => ({
    id,
    ...(some.length < sure(every.get(id)).length && { keys: new Set(some.map(({ key }) => key)) }),
  }));
}

const namesOf = (db: Kysely<Database>, patterns: InPattern[]) =>
  db
    .selectFrom('patterns')
    .select(['id', 'name'])
    .where((is) => is('id', '=', is.fn.any(is.val(patterns.map(({ id }) => id)))))
    .orderBy('name')
    .execute();

async function countEmails(db: Kysely<Database>, id: string, htmlIds: string[]) {
  const { rows } = await sql<Pick<LinkToFix, 'followed' | 'notFollowed'>>`
    select (count(*) filter (where follows_clicks))::int as followed,
      (count(*) filter (where not follows_clicks))::int as not_followed
    from sent_emails where email_id = ${id} and html_id = any(${htmlIds}::uuid[])
      and status in ('sent', 'unclear')`.execute(db);
  return sure(rows[0]);
}

/** The keys of the places in a draft with other changes, which are the same as in the live version. */
async function findInDraft(db: Kysely<Database>, id: string, live: LinkPlace[], maker: Maker) {
  const email = await db
    .selectFrom('emails')
    .select(['draft', 'revision', 'publishedRevision'])
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  if (!live.length || email.revision === email.publishedRevision) {
    return [];
  }
  const draft = await readContent(db, email.draft);
  const places = placesIn(await finish(db, draft, await themeOf(db, draft), maker));
  const pairs = matchPlaces(live, places);
  return live.filter(({ number }) => pairs.has(number)).map(({ key }) => key);
}

interface NewFix {
  id: string;
  now: string;
  address: string;
  /** The keys of the places. Without it, these are all of them. */
  places?: string[];
  /** Also in a draft with other changes. */
  draft?: boolean;
  /** The synced patterns that change too. Links in other ones stay as they are. */
  patterns?: { id: string; draft: boolean }[];
  /** Whether landing pages with such a pattern can change. */
  mayPages?: boolean;
  note?: string;
  by: By;
}

/**
 * Gives a link another address in everything that was sent of an email, in the live version and in the
 * draft. A link in a synced pattern changes everywhere that the pattern is. The way back is the same, to
 * the old address.
 */
export const fixLink = (
  db: Kysely<Database>,
  maker: Maker,
  {
    id,
    now,
    address: written,
    places: keys,
    draft = false,
    patterns: agreed = [],
    mayPages = false,
    note = '',
    by,
  }: NewFix,
): Promise<FixedLink> =>
  db.transaction().execute(async (transaction) => {
    await lockHtml(transaction, agreed.length ? 'all' : 'one');
    const address = linkName({ address: piecesOf(written) });
    // Publishing waits for this, so a new version always gets the fixes.
    const email = await transaction
      .selectFrom('emails')
      .select(['name', 'draft', 'revision', 'publishedRevision'])
      .where('id', '=', id)
      .where('deletedAt', 'is', null)
      .forUpdate()
      .executeTakeFirst();
    if (!email) {
      throw noEmail();
    }
    const { html, places, inPattern } = await findLink(transaction, id, now, maker);
    const chosen = places.filter(({ key }) => !keys || keys.includes(key));
    const left = chosen.filter((place) => {
      const pattern = inPattern.get(place);
      return pattern && !agreed.some(({ id }) => id === pattern.id);
    });
    if (keys && left.length) {
      throw fail(409, 'This link is in a synced pattern.', 'link-in-pattern');
    }
    const leftKeys = new Set(left.map(({ key }) => key));
    const wrong = chosen.filter(({ key, now }) => !leftKeys.has(key) && now !== address);
    const own = wrong.filter((place) => !inPattern.has(place));
    const result = { inPattern: leftKeys.size };
    if (!wrong.length) {
      return { ...result, fixed: 0 };
    }
    // The address in the email itself is always allowed.
    checkAddress(address, wrong, tagsFor(html, places));
    await saveFixes(transaction, own, { id, address, by });
    const inLive = own.filter(({ htmlId }) => htmlId === html[0]?.id);
    const change = { address, by, note, maker };
    const version = await publishFix(transaction, id, inLive, change);
    await fixDraft(transaction, { id, ...email }, inLive, { ...change, draft, version });
    const names: string[] = [];
    for (const link of linksOf(wrong, places, inPattern)) {
      const inDraft = agreed.some((pattern) => pattern.id === link.id && pattern.draft);
      const how = { address, by, mayPages, maker, draft: inDraft };
      names.push(await fixPattern(transaction, { ...link, now }, how));
    }
    const fixed = new Set(wrong.map(({ key }) => key)).size;
    await record(transaction, {
      kind: 'email.link-fixed',
      userId: by.userId,
      subject: { id, name: email.name },
      details: {
        link: [now, address],
        ...(fixed > 1 && { places: fixed }),
        ...(version && { version: version.number }),
        ...(names.length && { patterns: names.join(', ') }),
        ...(by.plugin && { plugin: by.plugin }),
      },
      address: by.ip,
    });
    return { ...result, fixed };
  });

type Change = Pick<NewFix, 'address' | 'by' | 'note'> & { maker: Maker };

/**
 * Publishes the live version again with only this link changed. A place where that is not possible, such
 * as in a block of a plugin that is gone, keeps the old address, and a click still opens the new one.
 */
async function publishFix(
  transaction: Kysely<Database>,
  id: string,
  inLive: Place[],
  { address, by, note = '', maker }: Change,
) {
  if (!inLive.length) {
    return;
  }
  const live = await transaction
    .selectFrom('emailVersions')
    .select(['content', 'theme', 'number'])
    .where('emailId', '=', id)
    .orderBy('number', 'desc')
    .limit(1)
    .executeTakeFirstOrThrow();
  const { content, made, changed } = await changeLinks(transaction, withSources(live.content), {
    ...{ address, maker, theme: live.theme ?? { theme: ownLook, css: '' } },
    find: (places) => new Set(matchPlaces(inLive, places).values()),
  });
  if (!changed.size || made.leftOut.length) {
    return;
  }
  const version = await transaction
    .insertInto('emailVersions')
    .values({
      ...{ emailId: id, number: live.number + 1, content, theme: live.theme, note: note.trim() },
      ...{ makerId: by.userId, makerName: by.name },
    })
    .returning(['id', 'number'])
    .executeTakeFirstOrThrow();
  const same = placesIn(made).filter(({ number }) => !changed.has(number));
  await keepHtml(transaction, version.id, made, new Set(same.map(({ number }) => number)));
  await keepPictures(transaction, version.id, made);
  return { number: version.number, content };
}

/**
 * A draft without other changes stays the same as the live version. Another one only gets the address
 * when someone wants that. Otherwise its next version opens the new address too, see `carryFixes`.
 */
async function fixDraft(
  transaction: Kysely<Database>,
  email: { id: string; draft: Content; revision: string; publishedRevision: string | null },
  inLive: Place[],
  {
    address,
    by,
    maker,
    draft,
    version,
  }: Change & { draft: boolean; version?: { content: Content } },
) {
  const save = async (content: Content, isPublished: boolean) => {
    const revision = newRevision();
    await transaction
      .updateTable('emails')
      .set({ draft: content, revision, ...(isPublished && { publishedRevision: revision }) })
      .set({ changedAt: sql`now()`, ...(by.userId && { changedBy: by.userId }) })
      .where('id', '=', email.id)
      .execute();
  };
  const isSame = email.revision === email.publishedRevision;
  let isFixed = false;
  if (isSame && version) {
    await save(openCovers(version.content), true);
    isFixed = true;
  } else if (!isSame && draft && inLive.length) {
    const content = await readContent(transaction, email.draft);
    const { content: next, changed } = await changeLinks(transaction, content, {
      ...{ address, maker, theme: await themeOf(transaction, content) },
      find: (places) => new Set(matchPlaces(inLive, places).values()),
    });
    if (changed.size) {
      await save(next, false);
      isFixed = true;
    }
  }
  await transaction
    .updateTable('emailLinkFixes')
    .set({ inDraft: !isFixed })
    .where('emailId', '=', email.id)
    .where('address', '=', address)
    .where('at', '=', sql<Date>`now()`)
    .execute();
}
