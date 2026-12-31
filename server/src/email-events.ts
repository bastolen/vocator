import { sql, type Kysely, type RawBuilder } from 'kysely';
import { z } from 'zod';

import type { Database } from '@vocator/plugin-kit/server';

import {
  followingOf,
  usualPatience,
  type EmailFollowing,
  type OpensWay,
} from './email-following.ts';
import { anyAddress } from './link-fixes.ts';
import type { Part, Rule, Subject } from './rules.ts';
import { emailKinds } from './unsubscribing.ts';

/**
 * Who did something and when: a query that gives a `contact_id` and an `at` for each time. It gets what
 * the rule chose, by the key of each detail.
 */
export type FindEvents = (where: NonNullable<Rule['where']>) => RawBuilder<unknown>;

/** What people do with emails, by what is in `on` of a rule. */
export const emailEvents: Record<string, FindEvents> = {
  'email:received': ({ email }) => sql`
    select contact_id, ended_at as at from sent_emails
    where ${arrived} and ${ofEmails(email?.value)}`,
  // The first time for each email. Whoever clicked opened it too, also when opens are not per person.
  'email:opened': ({ email }) => sql`
    select contact_id, min(at) as at from (
      select id, contact_id, opened_at as at from sent_emails
      where opened_at is not null and ${ofEmails(email?.value)}
      union all ${clicks(email?.value)}
    ) opens group by id, contact_id`,
  'email:clicked': ({ email, link }) => sql`
    select contact_id, min(at) as at from (${clicks(email?.value, link)}) clicks
    group by id, contact_id`,
  // Only emails for which Vocator would know it. The moment is when the email went out.
  'email:not-opened': ({ email }) => sql`
    select contact_id, ended_at as at from sent_emails
    where ${arrived} and opens = 'person' and opened_at is null and ${notClicked}
      and ${ofEmails(email?.value)}`,
  'email:not-clicked': ({ email }) => sql`
    select contact_id, ended_at as at from sent_emails
    where ${arrived} and follows_clicks and ${notClicked} and ${ofEmails(email?.value)}`,
};

/** As far as Vocator knows. Nobody received an email that came back later. */
const arrived = sql`status in ('sent', 'unclear') and bounced_at is null`;
/** A click of a moment ago is not sure yet, so it already keeps someone out. */
const notClicked = sql`not exists (
  select from email_clicks where sent_id = sent_emails.id and not automatic
)`;

/** Clicks of people. In the first seconds, it can still turn out that a program did it. */
const clicks = (chosen: unknown, link?: Part) => sql`
  select sent_emails.id, contact_id, email_clicks.at from email_clicks
  join sent_emails on sent_emails.id = sent_id
  where not automatic and email_clicks.at < now() - ${usualPatience} * interval '1 millisecond'
    and ${ofEmails(chosen)} and ${ofLinks(link)}`;

/** The addresses as they are in the email, so with the merge tags still in them, also from before a fix. */
function ofLinks(link?: Part) {
  if (!link) {
    return sql`true`;
  }
  // The path of an address can be different with other capitals, so a whole one has to be the same.
  return anyAddress({ click: 'email_clicks', sent: 'sent_emails' }, (address) =>
    link.is === 'any' ? sql`${address} = any(${link.value}::text[])` : fits(address, link),
  );
}

/** Whether a text is one of these, or starts with this or contains it. Capitals make no difference. */
export function fits(text: RawBuilder<unknown>, { is, value }: Part) {
  if (is === 'any') {
    return sql`lower(${text}) = any(${(value as string[]).map((one) => one.toLowerCase())}::text[])`;
  }
  const place = sql`strpos(lower(${text}), lower(${value}::text))`;
  return is === 'starts' ? sql`${place} = 1` : sql`${place} > 0`;
}

/** One of these emails, or every email of a kind. */
function ofEmails(chosen: unknown) {
  if (!Array.isArray(chosen)) {
    return sql`true`;
  }
  const kinds = chosen.filter((one) => emailKinds.includes(one));
  const ids = chosen.filter((one) => z.uuid().safeParse(one).success);
  const parts = [
    ...(ids.length ? [sql`email_id = any(${ids}::uuid[])`] : []),
    // Emails from before there were kinds were all marketing.
    ...(kinds.length ? [sql`coalesce(kind, 'marketing') = any(${kinds}::text[])`] : []),
  ];
  return parts.length ? sql`(${sql.join(parts, sql` or `)})` : sql`false`;
}

/** What a rule can say about emails, with every email that can have gone out. */
export async function emailSubjects(db: Kysely<Database>): Promise<Subject[]> {
  const emails = await db
    .selectFrom('emails')
    .select(['id', 'name'])
    .where('publishedRevision', 'is not', null)
    .where('deletedAt', 'is', null)
    .orderBy((row) => row.fn('lower', ['name']))
    .execute();
  const options = [
    // The screens have their own words for these.
    { value: 'marketing', label: 'Any marketing email', whole: true as const },
    { value: 'service', label: 'Any service email', whole: true as const },
    ...emails.map(({ id, name }) => ({ value: id, label: name })),
  ];
  const link = { key: 'link', title: '', titles: {}, options: [], free: true as const };
  return Object.keys(emailEvents).map((on) => ({
    ...{ on, kind: 'event', title: '', titles: {}, options: [], sensitive: false },
    details: [
      { key: 'email', title: '', titles: {}, options },
      ...(on === 'email:clicked' ? [link] : []),
    ],
    permission: 'emails.view',
  }));
}

/**
 * Marks the emails for which Vocator does not find out who opened them or clicked, by their newest
 * version. Only the screens need it, because a rule can always be about them.
 */
export async function markUnknown(
  db: Kysely<Database>,
  subjects: Subject[],
  following: EmailFollowing['current'],
): Promise<Subject[]> {
  const usual = await following();
  const versions = await db
    .selectFrom('emailVersions')
    .distinctOn('emailId')
    .select('emailId')
    .select(
      sql<{ clicks?: boolean; opens?: OpensWay }>`
      jsonb_strip_nulls(jsonb_build_object('clicks', content -> 'clicks', 'opens', content -> 'opens'))
    `.as('own'),
    )
    .orderBy('emailId')
    .orderBy('number', 'desc')
    .execute();
  const known = new Map(versions.map(({ emailId, own }) => [emailId, followingOf(own, usual)]));
  const noOpens = (id: string) => known.has(id) && known.get(id)?.opens !== 'person';
  const noClicks = (id: string) => known.get(id)?.clicks === false;
  const isUnknown: Record<string, (id: string) => boolean> = {
    ...{ 'email:opened': noOpens, 'email:not-opened': noOpens },
    ...{ 'email:clicked': noClicks, 'email:not-clicked': noClicks },
  };
  return subjects.map((subject) => {
    const test = isUnknown[subject.on];
    const mark = <One extends { value: string }>(option: One) =>
      test?.(option.value) ? { ...option, unknown: true as const } : option;
    return test
      ? {
          ...subject,
          details: subject.details?.map((detail) => ({
            ...detail,
            options: detail.options.map(mark),
          })),
        }
      : subject;
  });
}
