import { Router } from 'express';
import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { ContactsMerged, Database, PluginContext } from '@vocator/plugin-kit/server';

import { record } from './activity.ts';
import { startAddress } from './bounces.ts';
import { addEvent, type ContactChanges } from './contact-events.ts';
import { maySeeSensitive } from './contact-fields.ts';
import {
  explain,
  lockFields,
  mainFields,
  nameOf,
  noContact,
  notKnown,
  titleOf,
} from './contacts.ts';
import { findDuplicates, lockDuplicates, type PluginWays } from './duplicates.ts';
import { fail } from './errors.ts';
import { notAllowed } from './permissions.ts';
import type { PluginRules } from './rule-query.ts';
import { mergeScores, pointsOf, tellLevels } from './score-points.ts';
import { lockSegmentsOf, mergeSegments } from './segment-merge.ts';
import { sure } from './sure.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    /** Where the id of a contact that was merged into another one leads to. */
    mergedContacts: { oldId: string; contactId: string; mergedAt: Date };
    /** What another system may still send for a contact. */
    oldExternalIds: { externalId: string; contactId: string };
  }
}

const Seen = z.object({
  id: z.uuid(),
  /** As it was when someone chose, so nothing gets lost that they did not see. */
  changedAt: z.coerce.date(),
});
const Merge = z.object({
  contacts: z
    .tuple([Seen, Seen])
    .refine(([one, other]) => one.id !== other.id, 'Choose two different contacts.'),
  /** The id of the contact whose value stays. Only needed when both have another value. */
  main: z.partialRecord(z.enum([...mainFields, 'ownerId']), z.uuid()).default({}),
  /** The same for custom fields, by name. */
  fields: z.record(z.string().max(100), z.uuid()).default({}),
});

/** What plugins do when two contacts become one, by the id of the plugin. */
export type Movers = Map<string, ContactsMerged>;

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  ways: PluginWays;
  movers: Movers;
  rules: PluginRules;
}

/** Merges two contacts, at `/auth/api/contacts/merge`. Only a person does this. */
export function mergeRouter({ db, allow, ways, movers, rules }: Options) {
  const router = Router();

  router.post('/merge', allow('contacts.edit'), async ({ user, body, ip }, response) => {
    const { contacts: seen, main, fields: chosenFields } = Merge.parse(body);
    const id = await explain(() =>
      db.transaction().execute(async (transaction) => {
        await lockDuplicates(transaction);
        const custom = await lockFields(transaction);
        await lockSegmentsOf(transaction, [seen[0].id, seen[1].id]);
        // A visit locks its browser first too, so the two never wait for each other.
        await transaction
          .selectFrom('websiteBrowsers')
          .select('id')
          .where('contactId', 'in', [seen[0].id, seen[1].id])
          .orderBy('id')
          .forUpdate()
          .execute();
        const [older, newer] = await transaction
          .selectFrom('contacts')
          .select([...mainFields, 'id', 'ownerId', 'fields', 'activeAt'])
          .select(['createdAt', 'createdBy', 'changedAt', 'known'])
          .select(['blockedAt', 'blockedReason', ...unsubscribed, ...bounced])
          .where('id', 'in', [seen[0].id, seen[1].id])
          // One of the two goes away for good.
          .where(user.reach('contacts.edit', 'contacts.ownerId'))
          .where(user.reach('contacts.delete', 'contacts.ownerId'))
          .orderBy('id')
          .forUpdate()
          .execute();
        if (!older || !newer) {
          throw noContact();
        }
        const both = [older, newer] as const;
        for (const { id, changedAt } of both) {
          const before = sure(seen.find((contact) => contact.id === id));
          if (before.changedAt.getTime() !== changedAt.getTime()) {
            throw changed();
          }
        }

        /** The value that stays, and the one that does not, if there is one. */
        function choose<Value>([one, other]: readonly [Value, Value], chosen?: string) {
          const isEmpty = (value: Value) => value === null || value === undefined;
          if (JSON.stringify(one) === JSON.stringify(other)) {
            return { stays: one };
          }
          if (chosen !== undefined && chosen !== sure(older).id && chosen !== sure(newer).id) {
            throw noContact();
          }
          if (!chosen && !isEmpty(one) && !isEmpty(other)) {
            throw noChoice();
          }
          const isOne = chosen ? chosen === sure(older).id : !isEmpty(one);
          const [stays, goes] = isOne ? [one, other] : [other, one];
          return isEmpty(goes) ? { stays } : { stays, goes };
        }

        const details = {} as Record<(typeof mainFields)[number], string | null>;
        for (const name of mainFields) {
          details[name] = choose([older[name], newer[name]], main[name]).stays;
        }
        if (!details.email && !details.externalId) {
          throw notKnown();
        }
        const owner = choose([older.ownerId, newer.ownerId], main.ownerId);

        // Also the values of a deleted field, because that can still come back.
        const values = { ...newer.fields, ...older.fields };
        for (const { name, sensitive } of custom) {
          const chosen = Object.hasOwn(chosenFields, name) ? chosenFields[name] : undefined;
          if (sensitive && !maySeeSensitive(user)) {
            if (chosen) {
              throw notAllowed();
            }
            const [one, other] = both.map(({ fields }) => fields[name]);
            const isSame = JSON.stringify(one) === JSON.stringify(other);
            // They cannot choose, and one of the values would be lost without anyone knowing.
            if (one !== undefined && other !== undefined && !isSame) {
              throw hiddenChoice();
            }
          }
          const { stays } = choose([older.fields[name], newer.fields[name]], chosen);
          if (stays === undefined) {
            delete values[name];
          } else {
            values[name] = stays;
          }
        }

        // An anonymous contact never stays. Then the email address decides, so who may share it does not
        // change. Otherwise it is the one that was there first.
        const isNewer =
          older.known === newer.known
            ? older.email !== details.email && newer.email === details.email
            : newer.known;
        const [stays, goes] = isNewer ? [newer, older] : [older, newer];
        const ids = { oldId: goes.id, contactId: stays.id };

        // What happened, as the contact that stays saw it.
        const happened = {
          ...{ main: {}, fields: {}, merged: titleOf(goes) },
          ...(!goes.known && { wasAnonymous: true }),
          notKept: { main: {}, fields: {} },
        } as ContactChanges & Required<Pick<ContactChanges, 'main' | 'fields' | 'notKept'>>;
        const { notKept } = happened;
        for (const name of mainFields) {
          const [before, after, other] = [stays[name], details[name], goes[name]];
          if (before !== after) {
            happened.main[name] = [before, after];
          }
          if (other !== null && other !== after) {
            sure(notKept.main)[name] = other;
          }
        }
        if (stays.ownerId !== owner.stays) {
          happened.owner = [
            await nameOf(transaction, stays.ownerId),
            await nameOf(transaction, owner.stays),
          ];
        }
        if (goes.ownerId && goes.ownerId !== owner.stays) {
          notKept.owner = (await nameOf(transaction, goes.ownerId)) ?? undefined;
        }
        for (const { name, sensitive } of custom) {
          const [before = null, after = null, other = null] = [
            stays.fields,
            values,
            goes.fields,
          ].map((fields) => (fields as Record<string, unknown>)[name]);
          const isSame = (value: unknown) => JSON.stringify(value) === JSON.stringify(after);
          if (!isSame(before)) {
            happened.fields[name] = sensitive ? null : [before, after];
          }
          if (other !== null && !isSame(other)) {
            sure(notKept.fields)[name] = sensitive ? null : other;
          }
        }

        happened.addedTags = await moveOwn(transaction, ids);
        const scores = await mergeScores(transaction, ids);
        Object.assign(happened, pointsOf(scores));
        await mergeSegments(transaction, { ...ids, userId: user.id }, rules);
        for (const move of movers.values()) {
          await move(transaction, ids);
        }
        await transaction.deleteFrom('contacts').where('id', '=', goes.id).execute();

        const oldIds = both.flatMap(({ externalId }) =>
          externalId && externalId !== details.externalId ? [externalId] : [],
        );
        if (oldIds.length) {
          await transaction
            .insertInto('oldExternalIds')
            .values(oldIds.map((externalId) => ({ externalId, contactId: stays.id })))
            .onConflict((conflict) => conflict.column('externalId').doNothing())
            .execute();
        }
        // A third contact can have the same external ID, because of an import.
        const { rows: sharing } = await sql`
          select from contacts where external_id = ${details.externalId} and id <> ${stays.id}
          union all
          select from old_external_ids
          where external_id = ${details.externalId} and contact_id <> ${stays.id}`.execute(
          transaction,
        );
        const first = newer.createdAt < older.createdAt ? newer : older;
        const { activeAt, bouncedAddress } = goes;
        const keepsBounce =
          bouncedAddress !== null && bouncedAddress.toLowerCase() === details.email?.toLowerCase();
        await transaction
          .updateTable('contacts')
          .set({
            ...{ ...details, ownerId: owner.stays, fields: JSON.stringify(values) },
            ...{ createdAt: first.createdAt, createdBy: first.createdBy, changedAt: sql`now()` },
            sharedExternalId: sharing.length ? details.externalId : null,
            // Someone who wants no email from one of the two gets none for both.
            // An address that did not work says nothing about what someone wants.
            ...((stays.unsubscribedAt
              ? stays.unsubscribedCause === 'bounce' && wantsNothing(goes)
              : keepsBounce || wantsNothing(goes)) && pick(goes, unsubscribed)),
            ...(!stays.bouncedAt && keepsBounce && pick(goes, bounced)),
            ...(!stays.blockedAt && pick(goes, ['blockedAt', 'blockedReason'])),
            // The database keeps the newest of the two.
            ...(activeAt && { activeAt }),
          })
          .where('id', '=', stays.id)
          .execute();
        await addEvent(transaction, {
          ...{ contactId: stays.id, kind: 'contact.merged', userId: user.id, details: happened },
        });
        await tellLevels(transaction, stays.id, scores, { userId: user.id, because: 'merged' });
        await startAddress(transaction, stays.id);
        await findDuplicates(transaction, [stays.id], ways);
        // Without who it was, because this log stays when someone deletes the contact.
        await record(transaction, { kind: 'contact.merged', userId: user.id, address: ip });
        return stays.id;
      }),
    );
    response.json({ id });
  });

  return router;
}

const unsubscribed: ('unsubscribedAt' | 'unsubscribedReason' | 'unsubscribedCause')[] = [
  ...(['unsubscribedAt', 'unsubscribedReason', 'unsubscribedCause'] as const),
];
const bounced: ('bouncedAddress' | 'bouncedAt' | 'bouncedReason')[] = [
  ...(['bouncedAddress', 'bouncedAt', 'bouncedReason'] as const),
];

const wantsNothing = ({
  unsubscribedAt,
  unsubscribedCause,
}: {
  unsubscribedAt: Date | null;
  unsubscribedCause: 'bounce' | 'spam' | null;
}) => unsubscribedAt && unsubscribedCause !== 'bounce';

/** Gives everything that Vocator knows about the old contact to the one that stays, and tells the new tags. */
export async function moveOwn(
  db: Kysely<Database>,
  { oldId, contactId }: { oldId: string; contactId: string },
) {
  await db.updateTable('contactEvents').set({ contactId }).where('contactId', '=', oldId).execute();
  await db.updateTable('formEntries').set({ contactId }).where('contactId', '=', oldId).execute();
  await db.updateTable('sentEmails').set({ contactId }).where('contactId', '=', oldId).execute();
  await db.updateTable('campaignRuns').set({ contactId }).where('contactId', '=', oldId).execute();
  await db
    .updateTable('campaignKeptStarts')
    .set({ contactId })
    .where('contactId', '=', oldId)
    .execute();
  await db
    .updateTable('websiteBrowsers')
    .set({ contactId })
    .where('contactId', '=', oldId)
    .execute();
  await db
    .updateTable('contactDevices')
    .set({ contactId })
    .where('contactId', '=', oldId)
    .execute();
  await db.updateTable('websiteVisits').set({ contactId }).where('contactId', '=', oldId).execute();
  await db.updateTable('visitorCodes').set({ contactId }).where('contactId', '=', oldId).execute();
  const { rows: tags } = await sql<{ name: string }>`
    with added as (
      insert into contact_tags (contact_id, tag_id)
      select ${contactId}, tag_id from contact_tags where contact_id = ${oldId}
      on conflict do nothing
      returning tag_id
    )
    select name from tags where id in (select tag_id from added) order by lower(name)`.execute(db);
  await db
    .updateTable('mergedContacts')
    .set({ contactId })
    .where('contactId', '=', oldId)
    .execute();
  await db
    .insertInto('mergedContacts')
    .values({ oldId, contactId, mergedAt: new Date() })
    .execute();
  await db
    .updateTable('oldExternalIds')
    .set({ contactId })
    .where('contactId', '=', oldId)
    .execute();
  // Someone who is not the same person as one of the two is not the other one either.
  await sql`
    insert into possible_duplicates (contact_id, other_id, reasons, different)
    select least(other, ${contactId}), greatest(other, ${contactId}), '{}', true from (
      select case when contact_id = ${oldId} then other_id else contact_id end as other
      from possible_duplicates
      where different and ${oldId} in (contact_id, other_id)
    ) others
    where other <> ${contactId}
    on conflict (contact_id, other_id) do update set different = true`.execute(db);
  return tags.map(({ name }) => name);
}

const pick = <Row extends object, Key extends keyof Row>(row: Row, keys: Key[]) =>
  Object.fromEntries(keys.map((key) => [key, row[key]])) as Pick<Row, Key>;

const changed = () =>
  fail(409, 'Someone changed one of these contacts. Look at them again.', 'merge-changed');
const noChoice = () =>
  fail(400, 'Choose which value stays when both contacts have another one.', 'merge-choice');
const hiddenChoice = () =>
  fail(
    403,
    'Both contacts have another value in a sensitive field, which you cannot see.',
    'merge-sensitive',
  );
