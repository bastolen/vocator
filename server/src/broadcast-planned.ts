import { sql, type Kysely, type SqlBool } from 'kysely';

import type { Database, User } from '@vocator/plugin-kit/server';

import { pauseClosed, reasonFor, senderOf } from './broadcast-people.ts';
import type { EmailLimit } from './email-limit.ts';
import { findClosed } from './rule-access.ts';
import type { PluginRules } from './rule-query.ts';

/** A broadcast that a contact probably gets. Who really gets it is only decided when it starts. */
export interface PlannedBroadcast {
  type: 'broadcast';
  id: string;
  email: { id: string; name: string };
  state: 'planned' | 'retry' | 'paused';
  paused: boolean;
  /** When Vocator expects it. */
  at: Date | null;
  /** It started, so this contact gets it for sure. */
  hasStarted: boolean;
}

interface Options {
  rules: PluginRules;
  /** How many marketing emails are too many, counted back from a moment. */
  limit: EmailLimit['today'];
}

export type ReadPlannedBroadcasts = ReturnType<typeof createPlannedBroadcasts>;

export function createPlannedBroadcasts({ rules, limit }: Options) {
  /**
   * The broadcasts for this contact that did not end. One that did not start yet looks at the segments
   * and at everything else that can stop the email, as if it started at its moment. One that started
   * has a list of who gets it, so only that counts.
   */
  return async function readPlanned(
    db: Kysely<Database>,
    user: Pick<User, 'may'>,
    contactId: string,
  ): Promise<PlannedBroadcast[]> {
    await pauseClosed(db);
    const rows = await db
      .selectFrom('broadcasts')
      .innerJoin('emails', 'emails.id', 'emailId')
      .leftJoin('sentEmails', (join) =>
        join
          .onRef('sentEmails.broadcastId', '=', 'broadcasts.id')
          .on('sentEmails.contactId', '=', contactId)
          .on('sentEmails.status', '=', 'waiting'),
      )
      .select(['broadcasts.id', 'emails.id as emailId', 'emails.name', 'emails.kind'])
      .select([
        'segments',
        'without',
        'again',
        'broadcasts.status',
        'startAt',
        'broadcasts.startedAt',
      ])
      .select(['userId', 'app', 'tryAt', 'tries'])
      .where('broadcasts.status', 'in', ['planned', 'sending', 'paused'])
      .where(
        sql<SqlBool>`case when broadcasts.started_at is null then exists (
          select from segment_members member where member.contact_id = ${contactId}
            and broadcasts.segments @> jsonb_build_array(jsonb_build_object('id', member.segment_id))
        ) else sent_emails.id is not null end`,
      )
      .orderBy('broadcasts.id')
      .execute();
    if (!rows.length) {
      return [];
    }
    const closed = await findClosed(db, user, rules);
    const planned: PlannedBroadcast[] = [];
    for (const row of rows) {
      const { id, startAt, startedAt, tryAt, tries } = row;
      const ids = (segments: { id: string }[]) => segments.map(({ id }) => id);
      const [segments, without] = [ids(row.segments), ids(row.without)];
      // Whether someone gets it says who is in these segments, and so what is in a sensitive field.
      if ([...segments, ...without].some((id) => closed.has(id))) {
        continue;
      }
      const isPaused = row.status === 'paused';
      if (!startedAt) {
        const sender = await senderOf(db, row);
        // It then pauses when its moment comes. Whoever continues a paused one becomes the sender.
        if (!sender && !isPaused) {
          continue;
        }
        const start = new Date(Math.max(startAt.getTime(), Date.now()));
        const { emailId, kind, again } = row;
        const audience = { emailId, kind, segments, without, again, limit: await limit(start) };
        const reader = sender ?? { reach: () => sql<SqlBool>`true` };
        const found = await db
          .selectFrom('contacts')
          .select(reasonFor(audience, reader).as('reason'))
          .where('id', '=', contactId)
          .executeTakeFirst();
        if (!found || found.reason) {
          continue;
        }
      }
      const isRetry = Boolean(tries && tryAt && tryAt.getTime() > Date.now());
      planned.push({
        ...{ type: 'broadcast', id, email: { id: row.emailId, name: row.name } },
        ...{ state: isPaused ? 'paused' : isRetry ? 'retry' : 'planned', paused: isPaused },
        at: isPaused ? null : startedAt ? (tryAt ?? startedAt) : startAt,
        hasStarted: Boolean(startedAt),
      });
    }
    return planned;
  };
}
