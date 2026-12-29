import { sql, type Kysely, type RawBuilder } from 'kysely';
import { z } from 'zod';

import type { Database } from '@vocator/plugin-kit/server';

import type { Rule, Subject } from './rules.ts';
import { emailKinds } from './unsubscribing.ts';

/**
 * Who did something and when: a query that gives a `contact_id` and an `at` for each time. It gets what
 * the rule chose, by the key of each detail.
 */
export type FindEvents = (where: NonNullable<Rule['where']>) => RawBuilder<unknown>;

/** What people do with emails, by what is in `on` of a rule. */
export const emailEvents: Record<string, FindEvents> = {
  // As far as Vocator knows. Nobody received an email that came back later.
  'email:received': ({ email }) => sql`
    select contact_id, ended_at as at from sent_emails
    where status in ('sent', 'unclear') and bounced_at is null and ${ofEmails(email?.value)}`,
};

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
    .orderBy((row) => row.fn('lower', ['name']))
    .execute();
  const options = [
    // The screens have their own words for these.
    { value: 'marketing', label: 'Any marketing email', whole: true as const },
    { value: 'service', label: 'Any service email', whole: true as const },
    ...emails.map(({ id, name }) => ({ value: id, label: name })),
  ];
  return Object.keys(emailEvents).map((on) => ({
    ...{ on, kind: 'event', title: '', titles: {}, options: [], sensitive: false },
    ...{ details: [{ key: 'email', title: '', titles: {}, options }], permission: 'emails.view' },
  }));
}
