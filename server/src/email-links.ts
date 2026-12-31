import { Router } from 'express';
import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, FixedLink, PluginContext } from '@vocator/plugin-kit/server';

import { record } from './activity.ts';
import { linkProblem, Words, type Content } from './email-content.ts';
import { fieldsIn, linkName, piecesOf } from './email-render.ts';
import { noEmail } from './emails.ts';
import { fail } from './errors.ts';
import { lockHtml } from './finished-html.ts';
import { placesIn, type LinkPlace } from './link-places.ts';
import { linksInPatterns } from './pattern-links.ts';
import type { Maker } from './plugin-blocks.ts';
import { sure } from './sure.ts';

const Id = z.object({ id: z.uuid() });
const Address = Words(2000).pipe(z.string().trim().min(1));
/** The address in the email, and the one that it opens now. They are the same until someone fixes it. */
const Which = z.object({ link: Address, now: Address });
const Fix = Which.extend({
  address: Address,
  /** The keys of the places. */
  places: z.array(z.string().max(300)).min(1).max(1000),
});

/** What the window to fix a link shows. */
export interface LinkToFix {
  places: (Pick<LinkPlace, 'key' | 'kind' | 'label'> & { inPattern: boolean })[];
  /** The merge tags that the new address can have. */
  fields: string[];
  /** How many people opened the address that it has now. */
  people: number;
  /** In how many emails that went out the link goes through Vocator, and in how many it does not. */
  followed: number;
  notFollowed: number;
}

interface Place extends LinkPlace {
  htmlId: string;
  /** Where it goes now. */
  now: string;
}

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  maker: Maker;
}

/** Other addresses for links in emails that went out already, at `/auth/api/emails/<id>/links`. */
export function emailLinksRouter({ db, allow, maker }: Options) {
  const router = Router();

  router.get('/:id/links/fix', allow('emails.edit'), async ({ params, query }, response) => {
    const { id } = Id.parse(params);
    const which = Which.parse(query);
    const { html, places, inPattern } = await findLink(db, id, which, maker);
    const own = Map.groupBy(places, ({ key }) => key);
    const counts = await countEmails(db, id, [...new Set(places.map(({ htmlId }) => htmlId))]);
    const { people } = await db
      .selectFrom('emailClicks')
      .innerJoin('sentEmails', 'sentEmails.id', 'sentId')
      .select(sql<number>`count(distinct sent_id)::int`.as('people'))
      .where('emailId', '=', id)
      .where('automatic', '=', false)
      .where('link', '=', which.link)
      .where(sql<boolean>`coalesce(opened, link) = ${which.now}`)
      .executeTakeFirstOrThrow();
    response.json({
      ...{ ...counts, people, fields: tagsFor(html, places) },
      places: [...own].map(([key, all]) => ({
        ...{ key, kind: sure(all[0]).kind, label: sure(all[0]).label },
        inPattern: all.some((place) => inPattern.has(place)),
      })),
    } satisfies LinkToFix);
  });

  router.post('/:id/links/fix', allow('emails.edit'), async (request, response) => {
    const { id } = Id.parse(request.params);
    const { address, places, ...which } = Fix.parse(request.body);
    const { user, ip } = request;
    const by = { userId: user.id, name: user.name, ip };
    const { fixed } = await fixLink(db, maker, { id, which, address, places, by });
    if (!fixed) {
      throw fail(409, 'This link is another one by now.', 'link-changed');
    }
    response.json({ id });
  });

  return router;
}

/** Everything that contacts got or can get of this email, with what someone fixed in it. */
async function findPlaces(db: Kysely<Database>, id: string) {
  const { rows: html } = await sql<Html>`
    select email_html.id, html, plain, contents from email_html join (
      select html_id, jsonb_agg(content order by number desc) as contents
      from email_version_html join email_versions on email_versions.id = version_id
      where email_id = ${id} group by html_id
    ) versions on html_id = email_html.id
    order by email_html.id desc`.execute(db);
  const fixes = await db
    .selectFrom('emailLinkFixes')
    .select(['htmlId', 'number', 'address'])
    .where('emailId', '=', id)
    .execute();
  const fixed = new Map(
    fixes.map(({ htmlId, number, address }) => [`${htmlId} ${number}`, address]),
  );
  const places = html.flatMap((made) =>
    placesIn(made).map((place): Place => {
      const now = fixed.get(`${made.id} ${place.number}`) ?? place.link;
      return { ...place, htmlId: made.id, now };
    }),
  );
  return { html, places };
}
interface Html {
  id: string;
  html: Parameters<typeof placesIn>[0]['html'];
  plain: Parameters<typeof placesIn>[0]['plain'];
  /** Of the versions with this HTML, with the newest one first. */
  contents: Content[];
}

/** The places of one link, and which of them are in a synced pattern. */
async function findLink(
  db: Kysely<Database>,
  id: string,
  /** Without `link`, it is every link that goes to `now`. */
  { link, now }: { link?: string; now: string },
  maker: Maker,
) {
  const { html, places: all } = await findPlaces(db, id);
  const places = all.filter(
    (place) => place.now === now && (link === undefined || place.link === link),
  );
  const inPattern = new Set<Place>();
  for (const { id: htmlId, contents } of html) {
    const own = places.filter((place) => place.htmlId === htmlId);
    if (!own.length) {
      continue;
    }
    const here = all.filter((place) => place.htmlId === htmlId);
    const numbers = await linksInPatterns(db, sure(contents[0]), here, maker);
    own.filter(({ number }) => numbers.has(number)).forEach((place) => inPattern.add(place));
  }
  return { html, places, inPattern };
}

/**
 * The merge tags that every version with this link has. Only their values are kept with what someone
 * got. The links that Vocator makes for one person are never a part of another address.
 */
function tagsFor(html: Html[], places: Place[]) {
  const used = new Set(places.map(({ htmlId }) => htmlId));
  const inEach = html
    .filter(({ id }) => used.has(id))
    .flatMap(({ html, plain, contents }) =>
      contents.map(({ subject = [] }) => {
        const inSubject = subject.map((part) => (part.type === 'text' ? part.text : part));
        return new Set([html, plain, inSubject].flatMap(fieldsIn));
      }),
    );
  const [first = new Set<string>(), ...others] = inEach;
  // What is in the address already was filled in too, also after a later version.
  const inAddress = places.flatMap(({ now }) => fieldsIn(piecesOf(now)));
  const all = [...first].filter((field) => others.every((fields) => fields.has(field)));
  return [...new Set([...all, ...inAddress])].filter((field) => !/^email:\w+_link$/.test(field));
}

async function countEmails(db: Kysely<Database>, id: string, htmlIds: string[]) {
  const { rows } = await sql<Pick<LinkToFix, 'followed' | 'notFollowed'>>`
    select (count(*) filter (where follows_clicks))::int as followed,
      (count(*) filter (where not follows_clicks))::int as not_followed
    from sent_emails where email_id = ${id} and html_id = any(${htmlIds}::uuid[])
      and status in ('sent', 'unclear')`.execute(db);
  return sure(rows[0]);
}

interface NewFix {
  id: string;
  which: { link?: string; now: string };
  address: string;
  /** The keys of the places. Without it, these are all of them. */
  places?: string[];
  by: { userId?: string; name: string; plugin?: string; ip?: string };
}

/**
 * Gives a link another address in everything that was sent of an email. The way back is the same, to
 * the address that is in the email.
 */
export const fixLink = (
  db: Kysely<Database>,
  maker: Maker,
  { id, which, address: written, places: keys, by }: NewFix,
): Promise<FixedLink> =>
  db.transaction().execute(async (transaction) => {
    await lockHtml(transaction, 'one');
    const address = linkName({ address: piecesOf(written) });
    // Publishing waits for this, so a new version always gets the fixes.
    const email = await transaction
      .selectFrom('emails')
      .select('name')
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();
    if (!email) {
      throw noEmail();
    }
    const { html, places, inPattern } = await findLink(transaction, id, which, maker);
    const chosen = places.filter(({ key }) => !keys || keys.includes(key));
    const patterns = new Set([...inPattern].map(({ key }) => key));
    if (keys && chosen.some(({ key }) => patterns.has(key))) {
      throw fail(409, 'This link is in a synced pattern.', 'link-in-pattern');
    }
    const wrong = chosen.filter((place) => !patterns.has(place.key) && place.now !== address);
    const inPatterns = new Set(chosen.filter(({ key }) => patterns.has(key)).map(({ key }) => key));
    const result = { inPattern: inPatterns.size };
    if (!wrong.length) {
      return { ...result, fixed: 0 };
    }
    // The address in the email itself is always allowed.
    checkAddress(address, wrong, tagsFor(html, places));
    for (const { htmlId, number, link } of wrong) {
      if (link === address) {
        await transaction
          .deleteFrom('emailLinkFixes')
          .where((is) => is.and({ emailId: id, htmlId, number }))
          .execute();
        continue;
      }
      const fix = { address, userId: by.userId ?? null, name: by.name, at: sql<Date>`now()` };
      await transaction
        .insertInto('emailLinkFixes')
        .values({ ...fix, emailId: id, htmlId, number, link })
        .onConflict((row) => row.columns(['emailId', 'htmlId', 'number']).doUpdateSet(fix))
        .execute();
    }
    const fixed = new Set(wrong.map(({ key, link }) => JSON.stringify([key, link]))).size;
    await record(transaction, {
      kind: 'email.link-fixed',
      userId: by.userId,
      subject: { id, name: email.name },
      details: {
        link: [which.now, address],
        ...(fixed > 1 && { places: fixed }),
        ...(by.plugin && { plugin: by.plugin }),
      },
      address: by.ip,
    });
    return { ...result, fixed };
  });

function checkAddress(address: string, wrong: Place[], fields: string[]) {
  if (wrong.every(({ link }) => link === address)) {
    return;
  }
  const problem = linkProblem(address, { ids: new Set(fields), complete: true });
  if (problem === 'tag' && !linkProblem(address)) {
    throw fail(400, 'This merge tag is not in the email that was sent.', 'link-tag');
  }
  if (problem === 'link-field') {
    throw fail(400, 'A merge tag can only come after the domain.', 'link-field');
  }
  // A link to an email address does not go through Vocator, so it is never the way out of one that does.
  if (problem || !/^https?:/i.test(address)) {
    throw fail(400, 'This is not the address of a website.', 'link-wrong');
  }
}
