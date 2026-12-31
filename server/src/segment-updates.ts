import { sql, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { endLeft, startJoined } from './campaign-segments.ts';
import { sensitiveSegments } from './rule-access.ts';
import {
  makeRoom,
  readSubjects,
  toCondition,
  UnknownRule,
  type PluginRules,
} from './rule-query.ts';
import { movedDetails, segmentsIn } from './segment-uses.ts';
import { sure } from './sure.ts';

export type Updated = { id: string; name: string } & (
  | { people: number; joined: number; left: number }
  /** Nothing changed: the rule is of a plugin that is off, or another update is busy with it. */
  | { problem: 'unknown-rule'; rule: string }
  | { problem: 'busy' }
);

/**
 * Finds out for each segment who is in it now, and writes in the timelines who joined and who left. A
 * segment comes after the ones that it has a rule about. With `only`, just that segment and those are updated.
 */
export async function* updateAll(
  db: Kysely<Database>,
  plugins: PluginRules,
  timeZone: string,
  only?: string,
): AsyncGenerator<Updated> {
  for (const { id, name } of await inOrder(db, only)) {
    const result = await withRetry(() => update(db, plugins, timeZone, id));
    // Someone deleted it since the start.
    if (result) {
      yield { id, name, ...result };
    }
  }
}

async function inOrder(db: Kysely<Database>, only?: string) {
  const segments = await db
    .selectFrom('segments')
    .select(['id', 'name', 'rules'])
    .where('deletedAt', 'is', null)
    .orderBy((row) => row.fn('lower', ['name']))
    .execute();
  const order = new Map<string, { id: string; name: string }>();
  const seen = new Set<string>();
  function add(id: string) {
    const segment = segments.find((segment) => segment.id === id);
    if (!segment || seen.has(id)) {
      return;
    }
    seen.add(id);
    segmentsIn(segment.rules).forEach(add);
    order.set(id, segment);
  }
  if (only) {
    add(only);
  } else {
    segments.forEach(({ id }) => add(id));
  }
  return order.values();
}

const counted = ['people', 'withEmail', 'withPhone', 'joined', 'left'] as const;

const update = (db: Kysely<Database>, plugins: PluginRules, timeZone: string, id: string) =>
  db.transaction().execute(async (transaction) => {
    // When a cron job starts again before the last one is done, the new one goes on without waiting.
    const { rows: locks } = await sql<{ free: boolean }>`
      select pg_try_advisory_xact_lock(hashtext('segments.update'), hashtext(${id})) as free`.execute(
      transaction,
    );
    if (!sure(locks[0]).free) {
      return { problem: 'busy' as const };
    }
    // Someone who is just being added by hand comes first.
    const segment = await transaction
      .selectFrom('segments')
      .select(['id', 'name', 'rules', 'people', 'updatedAt'])
      .where('id', '=', id)
      .where('deletedAt', 'is', null)
      .forUpdate()
      .executeTakeFirst();
    if (!segment) {
      return;
    }
    let condition;
    try {
      const subjects = await readSubjects(transaction, plugins);
      condition = toCondition(segment.rules, subjects, plugins, timeZone, new Date(), {
        everyone: true,
      });
    } catch (error) {
      if (error instanceof UnknownRule) {
        return { problem: 'unknown-rule' as const, rule: error.on };
      }
      throw error;
    }
    await makeRoom(transaction);
    // The clock of the database, like for a change by hand, so their order is always right.
    const { rows: clock } = await sql<{ at: Date }>`select clock_timestamp() as at`.execute(
      transaction,
    );
    const { at } = sure(clock[0]);
    const sensitive = await sensitiveSegments(transaction, plugins);
    const details = JSON.stringify(movedDetails(segment, sensitive, 'rules'));
    // One statement, so everything in it looks at the same moment.
    const { rows } = await sql<Record<(typeof counted)[number], string>>`
      with wanted as materialized (
        select contacts.id, email, phone from contacts
        left join segment_choices choice
          on choice.contact_id = contacts.id and choice.segment_id = ${id}
        where contacts.known and coalesce(choice.included, ${condition})
      ), gone as (
        -- A list first. PostgreSQL knows little about a new segment, and could otherwise compare
        -- everyone in it with everyone who fits, which hardly ends for a large one.
        delete from segment_members where segment_id = ${id} and contact_id = any(array(
          select contact_id from segment_members where segment_id = ${id}
          except select id from wanted
        ))
        returning contact_id
      ), added as (
        insert into segment_members (segment_id, contact_id, joined_at)
        select ${id}, wanted.id, ${at} from wanted
        where not exists (
          select from segment_members where segment_id = ${id} and contact_id = wanted.id
        )
        returning contact_id
      ), moved as (
        insert into contact_events (contact_id, at, kind, user_id, user_name, details)
        select someone.contact_id, ${at}::timestamptz,
          case when joined then 'segment.joined' else 'segment.left' end, users.id, users.name,
          ${details}::jsonb || case when choice.included is null then '{}' else '{"cause": "user"}' end::jsonb
            || case when choice.chosen_app is null then '{}' else jsonb_build_object('app', choice.chosen_app) end
        from (
          select contact_id, true as joined from added
          union all select contact_id, false from gone
        ) someone
        -- A choice by hand that a copy of a segment brought along.
        left join segment_choices choice on choice.segment_id = ${id}
          and choice.contact_id = someone.contact_id and choice.included = joined
        left join users on users.id = choice.chosen_by
      )
      select count(*) as people, count(email) as with_email, count(phone) as with_phone,
        (select count(*) from added) as joined, (select count(*) from gone) as "left"
      from wanted`.execute(transaction);
    const [people, withEmail, withPhone, joined, left] = counted.map((name) =>
      Number(sure(rows[0])[name]),
    ) as [number, number, number, number, number];
    await transaction
      .updateTable('segments')
      .set({ updatedAt: at, people, withEmail, withPhone, joined, left })
      .where('id', '=', id)
      .execute();
    if (joined) {
      await startJoined(transaction, id, { at });
    }
    if (left) {
      await endLeft(transaction, id);
    }
    // A line in the graph stays flat by itself, so only a change is worth a point.
    if (!segment.updatedAt || people !== segment.people || joined || left) {
      await transaction
        .insertInto('segmentCounts')
        .values({ segmentId: id, at, people, joined, left })
        .execute();
    }
    return { people, joined, left };
  });

/** A contact that someone deletes at the same moment can no longer join, so it looks again. */
async function withRetry<Result>(work: () => Promise<Result>, left = 5): Promise<Result> {
  try {
    return await work();
  } catch (error) {
    if ((error as { code?: string }).code !== '23503' || !left) {
      throw error;
    }
    return withRetry(work, left - 1);
  }
}
