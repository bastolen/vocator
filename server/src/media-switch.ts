import { createHash } from 'node:crypto';

import { sql, type Kysely } from 'kysely';

import type { Database, User } from '@vocator/plugin-kit/server';

import { recordBy, type By } from './by.ts';
import type { CampaignContent, CampaignStep } from './campaign-content.ts';
import { allSteps } from './campaign-paths.ts';
import type { Content } from './email-content.ts';
import { newRevision } from './emails.ts';
import { fail } from './errors.ts';
import { findNewestHtml, keepHtml, lockHtml } from './finished-html.ts';
import { placesIn } from './link-places.ts';
import { replaceAddress } from './media-address.ts';
import { addressFor, hiddenAddress, lockAddresses, sitesOf } from './media-files.ts';
import type { MadePage } from './page-render.ts';
import type { Maker } from './plugin-blocks.ts';
import { sure } from './sure.ts';

interface Move {
  from: string;
  to: string;
}
interface Work {
  move: Move;
  sites: string[];
  maker: Maker;
  by: By & { user: Pick<User, 'may' | 'reach'>; name: string };
  note: string;
}

/**
 * Hides the address of a file, or shows it again. It gets another address, and everything that people
 * work on or that is published gets that one too. What went out already keeps the old one.
 */
export const switchHidden = (
  db: Kysely<Database>,
  id: string,
  hidden: boolean,
  { maker, by, note }: Pick<Work, 'maker' | 'by' | 'note'>,
) =>
  db.transaction().execute(async (transaction) => {
    // So nobody publishes something with the old address halfway.
    await lockHtml(transaction, 'all');
    await lockAddresses(transaction);
    const file = await transaction
      .selectFrom('mediaFiles')
      .select(['name', 'address', 'type', 'hidden'])
      .where('id', '=', id)
      .where('deletedAt', 'is', null)
      .forUpdate()
      .executeTakeFirst();
    if (!file) {
      return false;
    }
    if (file.hidden === hidden) {
      return true;
    }
    const address = hidden
      ? hiddenAddress(file.type)
      : await addressFor(transaction, file.name, file.type);
    await transaction
      .updateTable('mediaFiles')
      .set({ address, hidden })
      .where('id', '=', id)
      .execute();
    // Blocks with the ID of an older file at this address show this one, and go on doing that.
    await transaction
      .updateTable('mediaOldIds')
      .set({ address })
      .where('address', '=', file.address)
      .execute();
    const move = { from: file.address, to: address };
    const work = { ...{ move, maker, by, note }, sites: await sitesOf(maker) };
    await moveInEmails(transaction, work);
    await moveInDrafts(transaction, work);
    await moveInPages(transaction, work);
    await moveInCampaigns(transaction, work);
    await recordBy(transaction, by, hidden ? 'file.hidden' : 'file.shown', { id, name: file.name });
    return true;
  });

/** Finds rows quickly. What is really in there comes after that. */
const mayHave = (column: string, { from }: Move) =>
  sql<boolean>`${sql.raw(column)}::text like ${`%/media/${from.replace(/\.\w+$/, '')}%`}`;

function mustMay({ by }: Work, permission: string) {
  if (!by.user.may(permission)) {
    throw fail(
      403,
      'This file is in something that your role cannot change.',
      'file-in-other-things',
    );
  }
}

/** What people work on, and what visitors get of a form or a pattern, because that is made from the same. */
async function moveInDrafts(db: Kysely<Database>, work: Work) {
  const { move, sites } = work;
  for (const [table, column, permission] of [
    ['email_templates', 'content', 'emails.edit'],
    ['theme_patterns', 'content', 'emails.edit'],
  ] as const) {
    const { rows } = await sql<{ id: string; content: unknown }>`
      select id, ${sql.ref(column)} as content from ${sql.table(table)}
      where ${mayHave(column, move)} for update`.execute(db);
    for (const { id, content } of rows) {
      const next = replaceAddress(content, move, sites);
      if (next !== content) {
        mustMay(work, permission);
        await sql`
          update ${sql.table(table)} set ${sql.ref(column)} = ${JSON.stringify(next)}::jsonb
          where id = ${id}`.execute(db);
      }
    }
  }
  for (const [table, permission] of [
    ['patterns', 'patterns.edit'],
    ['forms', 'forms.edit'],
  ] as const) {
    const { rows } = await sql<Worked & { published: unknown }>`
      select id, draft, published, revision, published_revision from ${sql.table(table)}
      where ${mayHave('draft', move)} or ${mayHave('published', move)} for update`.execute(db);
    for (const row of rows) {
      const published = replaceAddress(row.published, move, sites);
      if (published !== row.published) {
        mustMay(work, permission);
        await sql`
          update ${sql.table(table)} set published = ${JSON.stringify(published)}::jsonb
          where id = ${row.id}`.execute(db);
      }
      await moveDraft(db, table, row, work, permission);
    }
  }
}

interface Worked {
  id: string;
  draft: unknown;
  revision: string;
  publishedRevision: string | null;
}

/** An editor that is still open hears that the draft changed. Without other changes, nothing is new. */
async function moveDraft(
  db: Kysely<Database>,
  table: 'emails' | 'patterns' | 'forms' | 'pages',
  { id, draft, revision, publishedRevision }: Worked,
  work: Work,
  permission: string,
) {
  const next = replaceAddress(draft, work.move, work.sites);
  if (next === draft) {
    return;
  }
  mustMay(work, permission);
  const now = newRevision();
  await sql`
    update ${sql.table(table)} set draft = ${JSON.stringify(next)}::jsonb, revision = ${now},
      published_revision = ${revision === publishedRevision ? now : publishedRevision}
    where id = ${id}`.execute(db);
}

/**
 * The live version of an email gets new finished HTML. When the address is in the email itself, such as
 * in a link, it is a new version, because a version never changes.
 */
async function moveInEmails(db: Kysely<Database>, work: Work) {
  const { move, sites, maker, by, note } = work;
  const { rows: live } = await sql<{ emailId: string; id: string; number: number }>`
    select email_id, id, number from (
      select distinct on (email_id) email_id, id, number from email_versions
      order by email_id, number desc
    ) newest where exists (
      select from email_html_files where address = ${move.from} and html_id = (
        select html_id from email_version_html where version_id = newest.id order by id desc limit 1
      )
    ) order by email_id`.execute(db);
  const { rows: drafts } = await sql<Worked>`
    select id, draft, revision, published_revision from emails
    where ${mayHave('draft', move)} or id = any(${live.map(({ emailId }) => emailId)}::uuid[])
    order by id for update`.execute(db);

  for (const { emailId, id, number } of live) {
    mustMay(work, 'emails.edit');
    const { content, theme } = await db
      .selectFrom('emailVersions')
      .select(['content', 'theme'])
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    const { htmlId: _, ...before } = await findNewestHtml(db, id);
    const next: Content = replaceAddress(content, move, sites);
    const versionId =
      next === content
        ? id
        : (
            await db
              .insertInto('emailVersions')
              .values({
                ...{ emailId, number: number + 1, content: next, theme, note },
                ...{ makerId: by.userId, makerName: by.name },
              })
              .returning('id')
              .executeTakeFirstOrThrow()
          ).id;
    const made = replaceAddress(before, move, sites);
    const places = placesIn(made);
    // Every place stays where it was, so what someone fixed before stays too.
    await keepHtml(db, versionId, made, maker, new Set(places.map(({ number }) => number)));
    const { htmlId } = await findNewestHtml(db, versionId);
    await keepLinks(db, { emailId, htmlId, old: placesIn(before), places }, work);
  }
  for (const row of drafts) {
    await moveDraft(db, 'emails', row, work, 'emails.edit');
  }
}

/**
 * Remembers that a link in the new HTML is the same one as before. So the results count both together,
 * and a rule about the old address still finds who clicked.
 */
async function keepLinks(
  db: Kysely<Database>,
  {
    emailId,
    htmlId,
    old,
    places,
  }: {
    emailId: string;
    htmlId: string;
    old: ReturnType<typeof placesIn>;
    places: ReturnType<typeof placesIn>;
  },
  { move, sites, by }: Work,
) {
  const fixes = await db
    .selectFrom('emailLinkFixes')
    .select(['number', 'address'])
    .where((is) => is.and({ emailId, htmlId }))
    .execute();
  for (const { number, address } of fixes) {
    const next = replaceAddress(address, move, sites);
    if (next !== address) {
      await db
        .updateTable('emailLinkFixes')
        .set({ address: next })
        .where((is) => is.and({ emailId, htmlId, number }))
        .execute();
    }
  }
  const changed = places.flatMap(({ number, link }) => {
    const before = old.find((place) => place.number === number);
    return before && before.link !== link ? [{ number, link: before.link, address: link }] : [];
  });
  if (changed.length) {
    await db
      .insertInto('emailLinkFixes')
      .values(
        changed.map((one) => ({
          ...{ ...one, emailId, htmlId, inDraft: false },
          ...{ userId: by.userId ?? null, name: by.name },
        })),
      )
      .onConflict((row) => row.doNothing())
      .execute();
  }
}

/** The HTML of a page is there already, so it changes too. Its styles can have a picture, for a cover. */
async function moveInPages(db: Kysely<Database>, work: Work) {
  const { move, sites } = work;
  const { rows } = await sql<Worked & { published: unknown; made: MadePage | null }>`
    select id, draft, published, made, revision, published_revision from pages
    where ${mayHave('draft', move)} or ${mayHave('published', move)} or ${mayHave('made', move)}
    for update`.execute(db);
  for (const row of rows) {
    const published = replaceAddress(row.published, move, sites);
    const made = replaceAddress(row.made, move, sites);
    if (published !== row.published || made !== row.made) {
      mustMay(work, 'pages.edit');
      await sql`
        update pages set published = ${JSON.stringify(published)}::jsonb,
          made = ${JSON.stringify(made && { ...made, styles: hashStyles(made) })}::jsonb
        where id = ${row.id}`.execute(db);
    }
    await moveDraft(db, 'pages', row, work, 'pages.edit');
  }
}

/** The security policy only allows exactly the styles of the page. */
function hashStyles({ html }: MadePage) {
  const text = html.map((piece) => (typeof piece === 'string' ? piece : '')).join('');
  const [, styles] = text.match(/<style>([^]*?)<\/style>/) ?? [];
  return `sha256-${createHash('sha256').update(sure(styles)).digest('base64')}`;
}

/** These steps have a text for people or for another system. Other steps compare addresses. */
export const isWritten = ({ type }: Pick<CampaignStep, 'type'>) =>
  ['colleague', 'system', 'note'].includes(type);

/** Whoever is in a campaign goes on with the version they started in, so all of them change. */
async function moveInCampaigns(db: Kysely<Database>, work: Work) {
  const { move, sites } = work;
  const change = (content: CampaignContent) => {
    const next = structuredClone(content);
    let isChanged = false;
    for (const step of [...allSteps(next.steps), ...allSteps(next.spam ?? [])]) {
      const settings = isWritten(step) ? replaceAddress(step.settings, move, sites) : step.settings;
      isChanged ||= settings !== step.settings;
      step.settings = settings;
    }
    return isChanged ? next : undefined;
  };
  const { rows: versions } = await sql<{ id: string; content: CampaignContent }>`
    select id, content from campaign_versions where ${mayHave('content', move)} for update`.execute(
    db,
  );
  for (const { id, content } of versions) {
    const next = change(content);
    if (next) {
      mustMay(work, 'campaigns.edit');
      await sql`
        update campaign_versions set content = ${JSON.stringify(next)}::jsonb
        where id = ${id}`.execute(db);
    }
  }
  const { rows: drafts } = await sql<{ id: string; draft: CampaignContent }>`
    select id, draft from campaigns where ${mayHave('draft', move)} for update`.execute(db);
  for (const { id, draft } of drafts) {
    const next = change(draft);
    if (next) {
      mustMay(work, 'campaigns.edit');
      const revision = newRevision();
      await sql`
        update campaigns set draft = ${JSON.stringify(next)}::jsonb, revision = ${revision},
          live_revision = case when live_revision = revision then ${revision} else live_revision end
        where id = ${id}`.execute(db);
    }
  }
}
