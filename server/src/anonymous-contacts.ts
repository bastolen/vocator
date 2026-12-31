import { sql, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { startAddress } from './bounces.ts';
import type { ContactChanges } from './contact-events.ts';
import { readFields } from './contact-fields.ts';
import { mainFields, nameOf } from './contacts.ts';
import { lockDuplicates } from './duplicates.ts';
import { moveOwn, type Movers } from './merge-contacts.ts';
import { sure } from './sure.ts';

/**
 * A contact without an email address and an external ID. It comes from a visitor whom Vocator follows, or
 * from a form that does not say who sent it.
 */

/**
 * An anonymous contact turns out to be this one. Its details only fill what is empty here. Gives what
 * changed and what did not stay, for the timeline.
 */
export async function joinAnonymous(
  db: Kysely<Database>,
  ids: { oldId: string; contactId: string },
  movers: Movers,
): Promise<ContactChanges> {
  const { oldId, contactId } = ids;
  const custom = await readFields(db);
  const both = await db
    .selectFrom('contacts')
    .select([...mainFields, 'id', 'ownerId', 'fields', 'activeAt'])
    .select(['blockedAt', 'blockedReason'])
    .select(['unsubscribedAt', 'unsubscribedReason', 'unsubscribedCause'])
    .where('id', 'in', [oldId, contactId])
    .orderBy('id')
    .forUpdate()
    .execute();
  const goes = sure(both.find(({ id }) => id === oldId));
  const stays = sure(both.find(({ id }) => id === contactId));
  const hadEntry = await db
    .selectFrom('formEntries')
    .select('id')
    .where('contactId', '=', oldId)
    .limit(1)
    .executeTakeFirst();

  const main: NonNullable<ContactChanges['main']> = {};
  const fields: NonNullable<ContactChanges['fields']> = {};
  const lostMain: Record<string, string> = {};
  const lostFields: Record<string, unknown> = {};
  for (const name of mainFields) {
    const value = goes[name];
    if (value !== null && stays[name] === null) {
      main[name] = [null, value];
    } else if (value !== null && stays[name] !== value) {
      lostMain[name] = value;
    }
  }
  for (const { name, sensitive } of custom) {
    const [before, value] = [stays.fields[name], goes.fields[name]];
    if (value === undefined || JSON.stringify(before) === JSON.stringify(value)) {
      continue;
    }
    if (before === undefined) {
      fields[name] = sensitive ? null : [null, value];
    } else {
      lostFields[name] = sensitive ? null : value;
    }
  }
  const newOwner = stays.ownerId ? undefined : goes.ownerId;

  // The contact was there before, or came from something else.
  await db
    .deleteFrom('contactEvents')
    .where('contactId', '=', oldId)
    .where('kind', '=', 'contact.added')
    .execute();
  const addedTags = await moveOwn(db, ids);
  for (const move of movers.values()) {
    await move(db, ids);
  }
  await db.deleteFrom('contacts').where('id', '=', oldId).execute();

  const isChanged = Object.keys({ ...main, ...fields }).length > 0 || Boolean(newOwner);
  const { activeAt, blockedAt, blockedReason } = goes;
  const { unsubscribedAt, unsubscribedReason, unsubscribedCause } = goes;
  const set = {
    ...Object.fromEntries(Object.entries(main).map(([name, [, value]]) => [name, value])),
    ...(isChanged && {
      // Also the values of a deleted field, because that can still come back.
      fields: JSON.stringify({ ...goes.fields, ...stays.fields }),
      changedAt: sql<Date>`now()`,
    }),
    ...(newOwner && { ownerId: newOwner }),
    ...(blockedAt && !stays.blockedAt && { blockedAt, blockedReason }),
    ...(unsubscribedAt &&
      !stays.unsubscribedAt && { unsubscribedAt, unsubscribedReason, unsubscribedCause }),
    // The database keeps the newest of the two.
    ...(activeAt && { activeAt }),
  };
  if (Object.keys(set).length) {
    await db.updateTable('contacts').set(set).where('id', '=', contactId).execute();
  }
  await startAddress(db, contactId);

  const notKept = {
    ...(Object.keys(lostMain).length && { main: lostMain }),
    ...(Object.keys(lostFields).length && { fields: lostFields }),
    ...(goes.ownerId &&
      stays.ownerId &&
      goes.ownerId !== stays.ownerId && { owner: (await nameOf(db, goes.ownerId)) ?? undefined }),
  };
  const hasNotKept = Object.keys(notKept).length > 0;
  return {
    ...(Object.keys(main).length && { main }),
    ...(Object.keys(fields).length && { fields }),
    ...(newOwner && { owner: [null, await nameOf(db, newOwner)] }),
    ...(addedTags.length && { addedTags }),
    ...(hasNotKept && { notKept }),
    // Someone who only visited the website had nothing that is worth a line.
    ...((hadEntry || isChanged || hasNotKept || addedTags.length > 0) && { wasAnonymous: true }),
  };
}

/** Whether a colleague did something with a contact that a clean-up may not undo. */
export const isKept = sql<boolean>`(owner_id is not null or exists (
  select from contact_events where contact_id = contacts.id and kind = 'note'
))`;

/**
 * Deletes the anonymous contacts of entries that are gone, once they have none left. When Vocator still
 * has their visits, the command `visit:clean-up` deletes them together with those. Give it the
 * transaction that deletes the entries.
 */
export async function forgetAnonymous(db: Kysely<Database>, ids: (string | null)[]) {
  const wanted = [...new Set(ids.filter((id) => id !== null))];
  if (!wanted.length) {
    return;
  }
  // Nobody can give them a new entry until this is done.
  await lockDuplicates(db);
  await sql`
    delete from contacts
    where id = any(${wanted}::uuid[]) and not known and not ${isKept}
      and not exists (select from form_entries where contact_id = contacts.id)
      and not exists (select from website_browsers where contact_id = contacts.id)
      and not exists (select from website_visits where contact_id = contacts.id)`.execute(db);
}
