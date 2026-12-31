import { sql, type Kysely } from 'kysely';

import type { Database, User } from '@vocator/plugin-kit/server';

import { addressesIn, readAddress } from './media-address.ts';

/** Where a file is used, by the kind of thing. Each kind is only for who may see those. */
export interface MediaUses {
  /** `sent` is to how many people an email with it went, and `live` whether the published version has it. */
  emails: { id: string; name: string; live: boolean; sent: number; inBin?: boolean }[];
  /** Emails with it in the draft only. */
  drafts: Named[];
  templates: Named[];
  patterns: Published[];
  forms: Published[];
  pages: Published[];
  campaigns: Published[];
  /** How many more there are that this person may not see. */
  hidden: number;
}
interface Named {
  id: string;
  name: string;
}
interface Published extends Named {
  /** Of a theme, so it has no page of its own. */
  ofTheme?: boolean;
  /** Whether people see it with this file now. */
  published: boolean;
  inBin?: boolean;
}

/** The IDs with which blocks can point to a file: its own, and those of deleted files that were at its address. */
export async function idsOf(
  db: Kysely<Database>,
  { id, address }: { id: string; address: string },
) {
  const old = await db
    .selectFrom('mediaOldIds')
    .select('id')
    .where('address', '=', address)
    .execute();
  return [id, ...old.map((one) => one.id)];
}

/** Finds a file in any content: by its ID in a block, or by its address in a link or in code. */
export async function finderFor(
  db: Kysely<Database>,
  file: { id: string; address: string },
  sites: string[],
) {
  const ids = await idsOf(db, file);
  const [name = ''] = file.address.split('.');
  // The database only looks for the words. Another website can have the same path.
  const words = [...ids, `/media/${name}`].map((word) => `%${word}%`);
  return {
    maybe: (column: string) =>
      sql<boolean>`${sql.raw(column)}::text ilike any(${words.map((word) => word.replaceAll('_', '\\_'))})`,
    isIn(content: unknown) {
      const text = JSON.stringify(content) ?? '';
      return (
        ids.some((id) => text.includes(id)) ||
        addressesIn(text, sites).some((written) =>
          readAddress(written).addresses.includes(file.address),
        )
      );
    },
  };
}

/** Everything that has a file, also emails that people got and what is in the bin. */
export async function findMediaUses(
  db: Kysely<Database>,
  file: { id: string; address: string },
  { user, sites }: { user: Pick<User, 'may'>; sites: string[] },
): Promise<MediaUses> {
  const { maybe, isIn } = await finderFor(db, file, sites);
  const { rows: emails } = await sql<MediaUses['emails'][number]>`
    select emails.id, name, deleted_at is not null as in_bin,
      bool_or(made.html_id = (
        select html_id from email_version_html join email_versions newest on newest.id = version_id
        where newest.email_id = emails.id order by number desc, email_version_html.id desc limit 1
      )) as live,
      (select count(*)::int from sent_emails where sent_emails.email_id = emails.id
        and status in ('sent', 'unclear') and html_id = any(array_agg(made.html_id))) as sent
    from email_html_files
    join email_version_html made on made.html_id = email_html_files.html_id
    join email_versions on email_versions.id = made.version_id
    join emails on emails.id = email_versions.email_id
    where email_html_files.address = ${file.address}
    group by emails.id order by lower(name), emails.id`.execute(db);
  const published = new Set(emails.map(({ id }) => id));

  const { rows: patternRows } = await sql<{ id: string; published: unknown }>`
    select id, published from patterns where deleted_at is not null
      and published is not null and ${maybe('published')}`.execute(db);
  // What is in a deleted pattern is a part of the drafts that still point to it.
  const gone = patternRows.flatMap(({ id, published }) => (isIn(published) ? [id] : []));
  const has = (content: unknown) => {
    const text = JSON.stringify(content) ?? '';
    return isIn(content) || gone.some((id) => text.includes(id));
  };
  const maybeHas = (column: string) =>
    sql`(${maybe(column)} or ${sql.raw(column)}::text like any(${gone.map((id) => `%${id}%`)}::text[]))`;

  const { rows: drafts } = await sql<Named & { content: unknown }>`
    select id, name, draft as content from emails
    where deleted_at is null and ${maybeHas('draft')} order by lower(name), id`.execute(db);
  const { rows: templates } = await sql<Named & { content: unknown }>`
    select id, name, content from email_templates
    where deleted_at is null and ${maybeHas('content')} order by lower(name), id`.execute(db);
  const { rows: ready } = await sql<Named & { content: unknown }>`
    select theme_patterns.id, about->>'name' as name, content from theme_patterns
    join themes on themes.id = theme_id
    where deleted_at is null and ${maybe('content')} order by 2, 1`.execute(db);

  interface Both extends Named {
    draft: unknown;
    live: unknown;
    inBin: boolean;
  }
  const read = async (table: 'patterns' | 'forms' | 'pages') => {
    const { rows } = await sql<Both>`
      select id, name, draft, published as live, deleted_at is not null as in_bin
      from ${sql.table(table)}
      where ${maybeHas('draft')} or ${maybeHas('published')} order by lower(name), id`.execute(db);
    return rows.flatMap(({ draft, live, ...one }) => {
      const isLive = live !== null && has(live);
      // Nobody sees the draft of something in the bin, but what was published comes back with it.
      return isLive || (!one.inBin && has(draft)) ? [{ ...one, published: isLive }] : [];
    });
  };
  const { rows: campaignRows } = await sql<Both>`
    select campaigns.id, name, draft, content as live, deleted_at is not null as in_bin from campaigns
    left join campaign_versions on campaign_versions.id = live_version
    where deleted_at is null and (${maybe('draft')} or ${maybe('content')})
    order by lower(name), campaigns.id`.execute(db);

  const named = (rows: (Named & { content: unknown })[]) =>
    rows.flatMap(({ content, ...one }) => (has(content) ? [one] : []));
  const patterns = await read('patterns');
  const all = {
    emails,
    drafts: named(drafts).filter(({ id }) => !published.has(id)),
    templates: named(templates),
    patterns: [
      ...patterns.filter(({ inBin }) => !inBin),
      ...named(ready).map((one) => ({ ...one, published: false, ofTheme: true })),
    ],
    forms: await read('forms'),
    pages: await read('pages'),
    campaigns: campaignRows.flatMap(({ draft, live, ...one }) =>
      isIn(draft) || isIn(live) ? [{ ...one, published: isIn(live) }] : [],
    ),
  };
  let hidden = 0;
  const only = <Item>(permission: string, items: Item[]) => {
    if (user.may(permission)) {
      return items;
    }
    hidden += items.length;
    return [];
  };
  return {
    emails: only('emails.view', all.emails),
    drafts: only('emails.view', all.drafts),
    templates: only('emails.view', all.templates),
    patterns: only('patterns.view', all.patterns),
    forms: only('forms.view', all.forms),
    pages: only('pages.view', all.pages),
    campaigns: only('campaigns.view', all.campaigns),
    hidden,
  };
}
