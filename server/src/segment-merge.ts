import { sql, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { endLeft, startJoined } from './campaign-segments.ts';
import { addEvent } from './contact-events.ts';
import { sensitiveSegments } from './rule-access.ts';
import type { PluginRules } from './rule-query.ts';
import { movedDetails, recount } from './segment-uses.ts';

/**
 * Call this before a merge locks the contacts. An update of a segment locks them in this order too, so
 * they never wait for each other.
 */
export const lockSegmentsOf = (db: Kysely<Database>, contactIds: string[]) =>
  sql`
    select id from segments where id in (
      select segment_id from segment_members where contact_id = any(${contactIds}::uuid[])
      union select segment_id from segment_choices where contact_id = any(${contactIds}::uuid[])
    ) order by id for update`.execute(db);

interface Merge {
  oldId: string;
  contactId: string;
  userId: string;
}

/**
 * Gives the contact that stays what someone chose by hand for the two. Removed counts more than added,
 * because then nobody gets back in without anyone wanting that. In a segment without a choice, they stay
 * when one of the two was in it, until the next update looks at the rules.
 */
export async function mergeSegments(
  db: Kysely<Database>,
  { oldId, contactId, userId }: Merge,
  plugins: PluginRules,
) {
  const both = [oldId, contactId];
  const members = await db
    .selectFrom('segmentMembers')
    .select(['segmentId', 'contactId'])
    .where('contactId', 'in', both)
    .execute();
  const choices = await db
    .selectFrom('segmentChoices')
    .selectAll()
    .where('contactId', 'in', both)
    .execute();
  const ids = [...members, ...choices].map(({ segmentId }) => segmentId);
  if (!ids.length) {
    return;
  }
  const segments = await db
    .selectFrom('segments')
    .select(['id', 'name', 'deletedAt'])
    .where('id', 'in', ids)
    .orderBy('id')
    .execute();
  const sensitive = await sensitiveSegments(db, plugins);

  for (const segment of segments) {
    const segmentId = segment.id;
    const isIn = (id: string) =>
      members.some((member) => member.segmentId === segmentId && member.contactId === id);
    const [oldWasIn, wasIn] = [isIn(oldId), isIn(contactId)];
    const chosen = choices.filter((choice) => choice.segmentId === segmentId);
    const choice = chosen.find(({ included }) => !included) ?? chosen[0];
    const staysIn = choice ? choice.included : oldWasIn || wasIn;

    if (choice && choice.contactId === oldId) {
      const { included, chosenBy, chosenAt } = choice;
      const chosenApp = choice.chosenApp && JSON.stringify(choice.chosenApp);
      await db
        .insertInto('segmentChoices')
        .values({ segmentId, contactId, included, chosenBy, chosenApp, chosenAt })
        .onConflict((conflict) =>
          conflict
            .columns(['segmentId', 'contactId'])
            .doUpdateSet({ included, chosenBy, chosenApp, chosenAt }),
        )
        .execute();
    }

    const own = db.updateTable('segmentMembers').where('segmentId', '=', segmentId);
    const takesPlace = staysIn && !wasIn && oldWasIn;
    if (takesPlace) {
      await own.set({ contactId }).where('contactId', '=', oldId).execute();
    } else if (staysIn && !wasIn) {
      await db.insertInto('segmentMembers').values({ segmentId, contactId }).execute();
      await recount(db, contactId, 1, segmentId);
      await startJoined(db, segmentId, { contactIds: [contactId] });
    }
    // They are one person now, or nobody in it.
    for (const id of [oldWasIn && !takesPlace && oldId, wasIn && !staysIn && contactId]) {
      if (!id) {
        continue;
      }
      await recount(db, id, -1, segmentId);
      await db
        .deleteFrom('segmentMembers')
        .where('segmentId', '=', segmentId)
        .where('contactId', '=', id)
        .execute();
    }

    // Their runs are of one person now too.
    if (!staysIn) {
      await endLeft(db, segmentId);
    }

    // The timelines come together, so it also has what the other contact joined.
    const isNews = staysIn ? !wasIn : wasIn || oldWasIn;
    // One in the bin only keeps the choices, for when someone restores it.
    if (!isNews || segment.deletedAt) {
      continue;
    }
    const details = movedDetails(segment, sensitive, 'merge');
    const kind = staysIn ? 'segment.joined' : 'segment.left';
    await addEvent(db, { contactId, kind, userId, details });
  }
}
