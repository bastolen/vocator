import { sql, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { linkProblem, websiteField, type Content } from './email-content.ts';
import { fieldsIn, piecesOf } from './email-render.ts';
import { fail } from './errors.ts';
import { placesIn, type LinkPlace } from './link-places.ts';
import { linksInPatterns, type InPattern } from './pattern-links.ts';
import type { Maker } from './plugin-blocks.ts';
import { sure } from './sure.ts';

/** Who fixes a link: a colleague, or a plugin by itself. */
export interface By {
  userId?: string;
  name: string;
  plugin?: string;
  ip?: string;
}

export interface Place extends LinkPlace {
  htmlId: string;
  /** Where it goes now. */
  now: string;
}

/** Everything that contacts got or can get of this email, with what someone fixed in it. The live one is first. */
export async function findPlaces(db: Kysely<Database>, id: string) {
  const { rows: html } = await sql<Html>`
    select email_html.id, html, plain, contents from email_html join (
      select html_id, max(email_version_html.id) as newest,
        jsonb_agg(content order by number desc) as contents
      from email_version_html join email_versions on email_versions.id = version_id
      where email_id = ${id} group by html_id
    ) versions on html_id = email_html.id
    order by newest desc`.execute(db);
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
export interface Html {
  id: string;
  html: Parameters<typeof placesIn>[0]['html'];
  plain: Parameters<typeof placesIn>[0]['plain'];
  /** Of the versions with this HTML, with the newest one first. */
  contents: Content[];
}

/** The places of one link, and which of them are in a synced pattern. */
export async function findLink(db: Kysely<Database>, id: string, now: string, maker: Maker) {
  const { html, places: all } = await findPlaces(db, id);
  const places = all.filter((place) => place.now === now);
  const inPattern = new Map<Place, InPattern>();
  for (const { id: htmlId, contents } of html) {
    const own = places.filter((place) => place.htmlId === htmlId);
    if (!own.length) {
      continue;
    }
    const here = all.filter((place) => place.htmlId === htmlId);
    const found = await linksInPatterns(db, sure(contents[0]), here, maker);
    for (const place of own) {
      const pattern = found.get(place.number);
      if (pattern) {
        inPattern.set(place, pattern);
      }
    }
  }
  return { html, places, inPattern };
}

/**
 * The merge tags that every version with this link has. Only their values are kept with what someone
 * got. The links that Vocator makes for one person are never a part of another address.
 */
export function tagsFor(html: Html[], places: Place[]) {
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

/** For what went out already. The address that is in the HTML itself needs no fix. */
export async function saveFixes(
  transaction: Kysely<Database>,
  wrong: Place[],
  { id, address, by, inDraft }: { id: string; address: string; by: By; inDraft?: boolean },
) {
  for (const { htmlId, number, link } of wrong) {
    if (link === address) {
      await transaction
        .deleteFrom('emailLinkFixes')
        .where((is) => is.and({ emailId: id, htmlId, number }))
        .execute();
      continue;
    }
    const fix = {
      address,
      userId: by.userId ?? null,
      name: by.name,
      at: sql<Date>`now()`,
      inDraft,
    };
    await transaction
      .insertInto('emailLinkFixes')
      .values({ ...fix, emailId: id, htmlId, number, link })
      .onConflict((row) => row.columns(['emailId', 'htmlId', 'number']).doUpdateSet(fix))
      .execute();
  }
}

export function checkAddress(address: string, wrong: Place[], fields: string[]) {
  if (wrong.every(({ link }) => link === address)) {
    return;
  }
  const problem = linkProblem(address, { ids: new Set(fields), complete: true });
  if (problem === 'tag' && !linkProblem(address)) {
    throw fail(400, 'This merge tag is not in the email that was sent.', 'link-tag');
  }
  if (problem === 'link-field') {
    throw fail(400, 'A merge tag cannot be a part of the domain.', 'link-field');
  }
  if (problem === 'link-default') {
    throw fail(400, 'The merge tag needs the address of a website as default.', 'link-default');
  }
  // A link to an email address does not go through Vocator, so it is never the way out of one that does.
  if (problem || !(/^https?:/i.test(address) || websiteField(address))) {
    throw fail(400, 'This is not the address of a website.', 'link-wrong');
  }
}
