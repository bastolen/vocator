import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { ApiApp, ApiRequest, ApiSchema, Database } from '@vocator/plugin-kit/server';

import { refuse, type ApiErrorCode } from './api-errors.ts';
import { apiRequest, pageOf, Page, readCursor, type ApiTools } from './api-request.ts';
import { Email } from './auth.ts';
import { byApp } from './by.ts';
import { changeScores, shownScores, unknownScore } from './change-scores.ts';
import { addEvent, type ContactChanges } from './contact-events.ts';
import { maySeeSensitive, readFields, visibleValues, type ContactField } from './contact-fields.ts';
import {
  Change,
  changeContact,
  contactColumns,
  currentId,
  deleteContact,
  lockFields,
  noContact,
  tagsOf,
} from './contacts.ts';
import { hiddenReasons } from './duplicates-routes.ts';
import { checkChanged, findDuplicates, lockDuplicates, readRules } from './duplicates.ts';
import { exactly } from './exactly.ts';
import type { FieldValue } from './field-types.ts';
import type { ScoreRules } from './point-rules.ts';
import { findIn, saveContact } from './save-contact.ts';
import { mostAtOnce as mostPointsAtOnce } from './score-changes.ts';
import { pointsOfContact } from './score-rules.ts';
import { mostPoints, readScores } from './scores.ts';
import type { SegmentMove } from './segment-uses.ts';
import { sure } from './sure.ts';
import { Note, visibleKinds, withoutHidden } from './timeline.ts';
import { setContactable } from './unsubscribing.ts';

/** How many contacts an app can send at once. */
const mostAtOnce = 100;

const Id = z.object({ id: z.uuid().describe('The ID of the contact in Vocator.') });
const OneNote = Id.extend({ note: z.uuid().describe('The ID of the note.') });
const Time = z.iso.datetime();

const Value = z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]);
/** In the description of an installation, this becomes the list of its own fields. */
const contactFields = { 'x-contact-fields': true };

export const Contact = z.object({
  id: z.uuid().describe('The ID in Vocator.'),
  anonymous: z
    .boolean()
    .describe(
      'Whether it has no email address and no external ID. It comes from a form or a visit, and gets no emails.',
    ),
  email: z.string().nullable(),
  externalId: z.string().nullable().describe('The number or code in another system.'),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  phone: z.string().nullable(),
  tags: z.array(z.string()),
  owner: z
    .object({ id: z.uuid(), name: z.string() })
    .nullable()
    .describe('The user who looks after this contact.'),
  fields: z
    .record(z.string(), Value)
    .meta(contactFields)
    .describe('The contact fields by name. An empty one is not in it.'),
  hiddenFields: z
    .array(z.string())
    .describe('The names of sensitive fields that the app may not see, also when they are empty.'),
  scores: z
    .record(z.string(), z.int())
    .optional()
    .describe(
      'The points by the name of the score. Only for an app that may see scores. It is empty for an anonymous contact, and for someone who is left out of scores.',
    ),
  scoreLevels: z
    .record(z.string(), z.string())
    .optional()
    .describe('The name of the level that the points give, by the name of the score.'),
  createdAt: Time,
  changedAt: Time.describe(
    'When the details, tags or owner last changed. Another score does not count.',
  ),
  activeAt: Time.nullable().describe(
    'When the contact last did something, such as opening an email.',
  ),
  unsubscribedAt: Time.nullable().describe('Since when this person gets no marketing emails.'),
  unsubscribedReason: z.string().nullable().describe('Why, if someone said so.'),
  blockedAt: Time.nullable().describe(
    'Since when this person is on do not contact, and gets no emails at all.',
  ),
  bouncedAt: Time.nullable().describe('Since when emails do not arrive at the address.'),
});

const optional = (most: number) => z.string().max(most).nullable().optional();
const tagNames = z.array(z.string().max(60)).max(100).optional();

/** What is left out stays, and an empty value clears it. The rules for each value come after this. */
const Details = z.strictObject({
  email: optional(254),
  externalId: optional(200).describe('The number or code in your system.'),
  firstName: optional(200),
  lastName: optional(200),
  phone: optional(50),
  addTags: tagNames.describe('A tag that does not exist yet is made.'),
  removeTags: tagNames,
  fields: z
    .record(z.string(), Value.nullable())
    .optional()
    .meta(contactFields)
    .describe('The contact fields by name.'),
  scores: z
    .record(z.string(), z.int().min(-mostPoints).max(mostPoints))
    .optional()
    .describe(
      'What each score becomes, by the name of the score. The app also needs to see scores. To add points, use the request for that.',
    ),
});
const reason = z
  .string()
  .max(500)
  .optional()
  .describe('Why, for in the timeline. Needed for `false`.');
export const SentContact = Details.extend({
  unsubscribed: z
    .literal(true)
    .optional()
    .describe(
      'Someone who unsubscribed gets no marketing emails. This cannot be `false` here, so a list from another system never subscribes someone again.',
    ),
  unsubscribedReason: z.string().max(500).optional().describe('Why, for in the timeline.'),
  id: z
    .uuid()
    .optional()
    .describe('The ID in Vocator, when you know it. Without it, Vocator looks who it is.'),
});

/**
 * One mistake does not stop the others, so each contact is checked on its own later. The description
 * still says what has to be in one.
 */
const SentContacts: ApiSchema<{ contacts: Record<string, unknown>[] }> = {
  '~standard': {
    validate: z.strictObject({
      contacts: z.array(z.record(z.string(), z.unknown())).min(1).max(mostAtOnce),
    })['~standard'].validate,
    jsonSchema: z.strictObject({ contacts: z.array(SentContact).min(1).max(mostAtOnce) })[
      '~standard'
    ].jsonSchema,
  },
};

const possibleDuplicates = z
  .array(z.uuid())
  .optional()
  .describe(
    'The IDs of contacts that may be the same person. Only for an app that may see contacts.',
  );
const Result = z.object({
  status: z.enum(['added', 'updated', 'refused']),
  id: z.uuid().optional().describe('The ID in Vocator. Not there when nobody was found or added.'),
  possibleDuplicates,
  problem: z
    .string()
    .optional()
    .describe('Why it was refused. The page about errors has them all.'),
  field: z
    .string()
    .optional()
    .describe('What the problem is about, such as `email` or `fields.age`.'),
  detail: z.string().optional().describe('The problem in English.'),
});
type Result = z.infer<typeof Result>;

const Wanted = z
  .strictObject({
    id: z.uuid().optional(),
    externalId: z.string().min(1).max(200).optional(),
    email: z.string().max(254).pipe(Email).optional(),
  })
  .refine((given) => Object.values(given).filter(Boolean).length === 1, {
    message: 'Give one of these: id, externalId or email.',
  });

const By = z
  .object({
    type: z.enum(['user', 'app', 'import', 'plugin']),
    name: z.string().describe('The name at that time.'),
    user: z.string().optional().describe('The user that the app did it for, with OAuth.'),
  })
  .nullable()
  .describe('Who did it. Empty when it happened by itself, or when the contact did it.');

const AnyValue = Value.nullable();
const Event = z.object({
  id: z.uuid(),
  at: Time,
  kind: z
    .string()
    .describe(
      'What happened: `contact.added`, `contact.changed`, `contact.merged`, `contact.different`, `contact.exported`, `contact.unsubscribed`, `email.sent`, `form.sent`, `segment.joined`, `segment.left`, `score.changed`, `score.level`, `note`, or one of a plugin, such as `hello:greeted`.',
    ),
  by: By,
  changes: z.array(
    z.object({
      field: z.string().describe('Such as `email`, `owner` or `fields.age`.'),
      from: AnyValue,
      to: AnyValue,
      hidden: z
        .boolean()
        .describe('The field is sensitive or deleted, so the values are not there.'),
    }),
  ),
  addedTags: z.array(z.string()),
  removedTags: z.array(z.string()),
  segment: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  note: z.string().nullable(),
  what: z.string().nullable().describe('What an event of a plugin is about.'),
  detail: z.string().nullable().describe('More about an event of a plugin.'),
  why: z
    .string()
    .nullable()
    .describe('What caused an event of a plugin or a change of a score, in a few words.'),
  points: z
    .array(z.object({ score: z.string(), add: z.int().optional(), set: z.int().optional() }))
    .describe(
      'What it did with scores, by their titles: how many points were added, or what the score became. Empty for an app that may not see scores.',
    ),
  level: z
    .object({ score: z.string(), from: z.string(), to: z.string() })
    .nullable()
    .describe('The names of the level before and after, in `score.level`.'),
});

const SavedNote = z.object({
  id: z.uuid(),
  text: z.string(),
  by: By,
  createdAt: Time,
  changedAt: Time.nullable(),
});
const NoteText = z.strictObject({ text: z.string().min(1).max(10_000) });

const example = {
  contact: {
    ...{ id: '0199f1c2-7a30-7c1e-9d5b-3f2a6c8e4b10', anonymous: false },
    ...{ email: 'eva@example.com', externalId: '10442', firstName: 'Eva', lastName: 'Jansen' },
    ...{ phone: '+31 6 12345678', tags: ['Newsletter'], owner: null },
    ...{ fields: { favorite_course: 'Ceramics' }, hiddenFields: [] },
    ...{ scores: { donor: 52 }, scoreLevels: { donor: 'High' } },
    createdAt: '2027-01-14T09:30:00.000Z',
    changedAt: '2027-02-02T11:05:21.310Z',
    activeAt: null,
  },
  note: {
    id: '0199f1c4-11d2-7b7a-8c0e-6a1f0c2d9e55',
    text: 'Called about order 7001.',
    by: { type: 'app', name: 'Webshop' },
    createdAt: '2027-02-02T11:05:21.310Z',
    changedAt: null,
  },
};

export const contactExample = example.contact;

/** What other systems can do with contacts. */
export const contactRequests = (tools: ApiTools): Record<string, ApiRequest> => ({
  'contacts.list': apiRequest({
    ...{ method: 'GET', path: '/contacts', permission: 'contacts.view' },
    title: 'List contacts',
    description:
      'Gives all contacts, with the one that changed the longest ago first. With `changedSince` you only get who changed after a moment, to keep your own system up to date. Anonymous contacts are only in it with `anonymous=true`.',
    query: Page.extend({
      changedSince: z.iso
        .datetime({ offset: true })
        .optional()
        .describe('Only contacts that were added or changed at this time or later.'),
      anonymous: z
        .enum(['true', 'false'])
        .optional()
        .describe('With `true`, the anonymous contacts are in it too.'),
    }),
    answer: pageOf(Contact),
    example: { answer: { data: [example.contact], next: null } },
    async run({ app, db, query: { changedSince, anonymous, after } }) {
      const from = readCursor(after, z.tuple([z.iso.datetime(), z.uuid()]));
      const rows = await readContacts(db, app)
        .$if(anonymous !== 'true', (query) => query.where('known', '=', true))
        .$if(changedSince !== undefined, (query) =>
          query.where(sql<boolean>`contacts.changed_at >= ${changedSince}::timestamptz`),
        )
        .$if(from !== undefined, (query) =>
          query.where(
            sql<boolean>`(contacts.changed_at, contacts.id) > (${from?.[0]}::timestamptz, ${from?.[1]}::uuid)`,
          ),
        )
        .orderBy('contacts.changedAt')
        .orderBy('contacts.id')
        .limit(tools.pageSize + 1)
        .execute();
      const toContact = await contactMaker(db, app);
      return tools.page(
        rows,
        '/contacts',
        { changedSince, anonymous },
        ({ exactly, id }) => [exactly, id],
        toContact,
      );
    },
  }),

  'contacts.find': apiRequest({
    ...{ method: 'POST', path: '/contacts/find', permission: 'contacts.view', onlyReads: true },
    title: 'Find a contact',
    description:
      'Finds a contact by one of these: the ID in Vocator, the external ID or the email address. It is a `POST`, so an email address is never in an address that servers write down. Several contacts can share an email address or an external ID, so this gives a list, of at most 100.',
    body: Wanted,
    answer: z.object({ data: z.array(Contact) }),
    example: { body: { email: 'eva@example.com' }, answer: { data: [example.contact] } },
    async run({ app, db, body: { id, externalId, email } }) {
      const ids = id
        ? [await currentId(db, id)]
        : externalId && (await findIn(db).byExternalId(externalId)).map(({ id }) => id);
      const rows = await readContacts(db, app)
        .$if(Boolean(ids), (query) => query.where(sql<boolean>`contacts.id = any(${ids}::uuid[])`))
        .$if(email !== undefined, (query) => query.where('contacts.email', '=', sure(email)))
        .orderBy('contacts.id')
        .limit(tools.pageSize)
        .execute();
      return { data: rows.map(await contactMaker(db, app)) };
    },
  }),

  'contacts.read': apiRequest({
    ...{ method: 'GET', path: '/contacts/{id}', permission: 'contacts.view' },
    title: 'Get a contact',
    description:
      'Gives one contact. The ID of a contact that was merged gives the one that stayed, which has another ID.',
    params: Id,
    answer: Contact,
    example: { answer: example.contact },
    async run({ app, db, params }) {
      const id = await currentId(db, params.id);
      const row = await readContacts(db, app).where('contacts.id', '=', id).executeTakeFirst();
      if (!row) {
        throw noContact();
      }
      return (await contactMaker(db, app))(row);
    },
  }),

  'contacts.save': apiRequest({
    // Saving looks at each contact on its own.
    ...{
      method: 'POST',
      path: '/contacts',
      permission: 'contacts.edit',
      status: 200,
      reach: false,
    },
    title: 'Add or update contacts',
    description:
      'Takes 1 to 100 contacts. You do not have to know who is in Vocator already: it looks for the ID, the external ID, unique fields and the email address, and then uses the duplicate rules. A mistake in one contact does not stop the others, so look at the `status` of each. The results are in the same order. What you leave out stays as it is, and `null` or an empty text clears a value.',
    body: SentContacts,
    answer: z.object({ results: z.array(Result) }),
    example: {
      body: {
        contacts: [
          {
            ...{ email: 'eva@example.com', externalId: '10442', firstName: 'Eva' },
            ...{ addTags: ['Newsletter'], fields: { favorite_course: 'Ceramics' } },
          },
          { firstName: 'Sam' },
        ],
      },
      answer: {
        results: [
          { status: 'added', id: example.contact.id, possibleDuplicates: [] },
          {
            ...{ status: 'refused', possibleDuplicates: [], problem: 'contact-not-known' },
            detail: 'A new contact needs an email address or an external ID.',
          },
        ],
      },
    },
    run: async ({ app, db, body }) => ({ results: await saveAll(db, body.contacts, app, tools) }),
  }),

  'contacts.change': apiRequest({
    ...{ method: 'PATCH', path: '/contacts/{id}', permission: 'contacts.edit' },
    title: 'Change a contact',
    description:
      'Changes the contact with this ID, and nobody else. What you leave out stays as it is, and `null` or an empty text clears a value.',
    params: Id,
    body: Details.extend({
      ownerId: z.uuid().nullable().optional().describe('The user who looks after this contact.'),
      unsubscribed: z
        .boolean()
        .optional()
        .describe(
          'With `true`, this person gets no marketing emails any more. Only send `false` when they asked for it.',
        ),
      unsubscribedReason: reason,
    }),
    answer: z.object({ id: z.uuid(), possibleDuplicates }),
    example: {
      body: { phone: null, addTags: ['Customer'] },
      answer: { id: example.contact.id, possibleDuplicates: [] },
    },
    async run({ app, db, params, body: { unsubscribed, unsubscribedReason, scores, ...body } }) {
      const id = await currentId(db, params.id);
      if (unsubscribed === false && !unsubscribedReason?.trim()) {
        const errors = [{ field: 'unsubscribedReason', message: 'Fill in a reason.' }];
        throw refuse('reason-needed', { errors });
      }
      const wrong = checkNames(body.fields, await readFields(db));
      if (wrong) {
        throw refuse('no-field', { errors: [{ field: wrong, message: 'Unknown' }] });
      }
      await checkScores(db, app, 'scores', scores);
      try {
        await changeContact(db, id, Change.parse(body), byApp(app), tools);
      } catch (error) {
        const { code, field, message } = error as {
          code?: string;
          field?: string;
          message: string;
        };
        if (field) {
          Object.assign(error as object, { errors: [{ field: nameOf(code, field), message }] });
        }
        throw error;
      }
      if (unsubscribed !== undefined) {
        await setContactable(
          ...([db, id, unsubscribed ? 'unsubscribed' : 'subscribed'] as const),
          because(app, unsubscribedReason, tools.scores),
        );
      }
      if (scores) {
        await changeScores(db, id, { set: scores }, sourceOf(app, tools));
      }
      return {
        id,
        possibleDuplicates: await visibleDuplicates(db, id, app, await hiddenFor(db, app)),
      };
    },
  }),

  'contacts.points': apiRequest({
    ...{ method: 'POST', path: '/contacts/{id}/points', permission: 'contacts.edit', status: 200 },
    title: 'Add points to the scores of a contact',
    description:
      'Adds points to scores, or takes them away with a number below zero, and gives the new scores. When two systems do this at the same moment, both count. Send an `Idempotency-Key`, so the same request sent twice counts once. The app also needs to see scores. An anonymous contact has no scores, so that is refused. For someone who is left out of scores nothing happens, and `scores` is empty.',
    params: Id,
    body: z.strictObject({
      points: z
        .record(z.string(), z.int().min(-mostPointsAtOnce).max(mostPointsAtOnce))
        .refine((points) => Object.keys(points).length > 0, 'Give at least one score.')
        .describe('How many points to add, by the name of the score.'),
      reason: z.string().max(500).optional().describe('Why, for in the timeline.'),
    }),
    answer: z.object({
      id: z.uuid().describe('The ID of the contact now, which is another one after merging.'),
      scores: z.record(z.string(), z.int()).describe('All scores after it.'),
      scoreLevels: z.record(z.string(), z.string()),
    }),
    example: {
      body: { points: { donor: 25, engagement: -5 }, reason: 'Donation 7001' },
      answer: {
        ...{ id: example.contact.id, scores: { donor: 77, engagement: 10 } },
        scoreLevels: { donor: 'High', engagement: 'Low' },
      },
    },
    async run({ app, db, params, body: { points, reason } }) {
      await checkScores(db, app, 'points', points);
      return changeScores(db, params.id, { add: points, reason }, sourceOf(app, tools));
    },
  }),

  'contacts.delete': apiRequest({
    ...{ method: 'DELETE', path: '/contacts/{id}', permission: 'contacts.delete' },
    title: 'Delete a contact',
    description:
      'Deletes one contact for good, with the timeline and the notes. This cannot be undone. The ID of a contact that was merged into another one does not work here, so you never delete someone else by accident.',
    params: Id,
    run: ({ app, db, params, address }) => deleteContact(db, params.id, byApp(app, address)),
  }),

  'contacts.duplicates': apiRequest({
    ...{ method: 'GET', path: '/contacts/{id}/possible-duplicates', permission: 'contacts.view' },
    title: 'List possible duplicates',
    description:
      'Gives the contacts that may be the same person as this one. People decide about them in Vocator.',
    params: Id,
    query: Page,
    answer: pageOf(Contact),
    example: { answer: { data: [example.contact], next: null } },
    async run({ app, db, params, query: { after } }) {
      const id = await existing(db, params.id, app);
      const [from] = readCursor(after, z.tuple([z.uuid()])) ?? [];
      const ids = (await visibleDuplicates(db, id, app, await hiddenFor(db, app))) ?? [];
      const rows = ids.length
        ? await readContacts(db, app)
            .where('contacts.id', 'in', ids)
            .$if(from !== undefined, (query) => query.where('contacts.id', '>', sure(from)))
            .orderBy('contacts.id')
            .limit(tools.pageSize + 1)
            .execute()
        : [];
      const toContact = await contactMaker(db, app);
      const path = `/contacts/${id}/possible-duplicates`;
      return tools.page(rows, path, {}, ({ id }) => [id], toContact);
    },
  }),

  'contacts.timeline': apiRequest({
    ...{ method: 'GET', path: '/contacts/{id}/timeline', permission: 'contacts.view' },
    title: 'Get the timeline of a contact',
    description:
      'Gives what happened with a contact, with the newest first. Segments are only in it for an app that may see segments, and scores for one that may see scores. The values of sensitive fields are never in it, and neither are website visits.',
    params: Id,
    query: Page,
    answer: pageOf(Event),
    example: {
      answer: {
        data: [
          {
            ...{ id: '0199f1c5-2c11-7d10-b1f4-9d0a5c7e3f21', at: '2027-02-02T11:05:21.310Z' },
            ...{ kind: 'contact.changed', by: { type: 'app', name: 'Webshop' } },
            changes: [
              { field: 'email', from: 'eva@old.example', to: 'eva@example.com', hidden: false },
            ],
            ...{ addedTags: ['Newsletter'], removedTags: [], segment: null, note: null },
            ...{ what: null, detail: null, why: null, points: [], level: null },
          },
        ],
        next: null,
      },
    },
    async run({ app, db, params, query: { after } }) {
      const id = await existing(db, params.id, app);
      const rows = await readEvents(db, id, after, tools.pageSize)
        .where(await visibleKinds(db, app, tools.rules))
        .execute();
      const fields = await readFields(db);
      const path = `/contacts/${id}/timeline`;
      return tools.page(
        rows,
        path,
        {},
        ({ exactly, id }) => [exactly, id],
        (row) => toEvent(row, fields, app),
      );
    },
  }),

  'notes.list': apiRequest({
    ...{ method: 'GET', path: '/contacts/{id}/notes', permission: 'contacts.view' },
    title: 'List the notes of a contact',
    description: 'Gives the notes of users and apps about this contact, with the newest first.',
    params: Id,
    query: Page,
    answer: pageOf(SavedNote),
    example: { answer: { data: [example.note], next: null } },
    async run({ app, db, params, query: { after } }) {
      const id = await existing(db, params.id, app);
      const rows = await readEvents(db, id, after, tools.pageSize)
        .where('kind', '=', 'note')
        .execute();
      const path = `/contacts/${id}/notes`;
      return tools.page(rows, path, {}, ({ exactly, id }) => [exactly, id], toNote);
    },
  }),

  'notes.add': apiRequest({
    ...{ method: 'POST', path: '/contacts/{id}/notes', permission: 'contacts.edit' },
    title: 'Write a note',
    description:
      'Adds a note to the timeline of a contact, with the name of the app. Everyone who can see the contact can read it.',
    params: Id,
    body: NoteText,
    answer: SavedNote,
    example: { body: { text: example.note.text }, answer: example.note },
    async run({ app, db, params, body }) {
      const { text: note } = Note.parse(body);
      const contactId = await existing(db, params.id, app, 'contacts.edit');
      const details = { app: { id: app.id, name: app.name } };
      const id = await addEvent(db, {
        contactId,
        kind: 'note',
        note,
        details,
        userId: app.user?.id,
      });
      return toNote(await oneNote(db, id));
    },
  }),

  'notes.change': apiRequest({
    ...{ method: 'PATCH', path: '/contacts/{id}/notes/{note}', permission: 'contacts.edit' },
    title: 'Change a note',
    description: 'Changes a note that this app wrote. The notes of others stay as they are.',
    params: OneNote,
    body: NoteText,
    answer: SavedNote,
    example: { body: { text: example.note.text }, answer: example.note },
    async run({ app, db, params, body }) {
      const { text: note } = Note.parse(body);
      await existing(db, params.id, app, 'contacts.edit');
      const { id } = await ownNote(db, params, app);
      await db
        .updateTable('contactEvents')
        .set({ note, changedAt: sql`now()` })
        .where('id', '=', id)
        .execute();
      return toNote(await oneNote(db, id));
    },
  }),

  'notes.delete': apiRequest({
    ...{ method: 'DELETE', path: '/contacts/{id}/notes/{note}', permission: 'contacts.edit' },
    title: 'Delete a note',
    description: 'Deletes a note that this app wrote. This cannot be undone.',
    params: OneNote,
    async run({ app, db, params }) {
      await existing(db, params.id, app, 'contacts.edit');
      const { id } = await ownNote(db, params, app);
      await db.deleteFrom('contactEvents').where('id', '=', id).execute();
    },
  }),

  'tags.list': apiRequest({
    ...{ method: 'GET', path: '/tags', permission: 'contacts.view', reach: false },
    title: 'List tags',
    description:
      'Gives the tags that contacts have, in the order of the alphabet. To give a contact a tag or take it away, change the contact.',
    query: Page,
    answer: pageOf(
      z.object({ id: z.uuid().describe('For the rules of a segment.'), name: z.string() }),
    ),
    example: {
      answer: {
        data: [{ id: '0199f1c6-0d2b-7e4f-a7c1-8b6d5e4f3a21', name: 'Newsletter' }],
        next: null,
      },
    },
    async run({ db, query: { after } }) {
      const [from] = readCursor(after, z.tuple([z.string()])) ?? [];
      const rows = await db
        .selectFrom('tags')
        .select(['id', 'name'])
        .where((row) =>
          row.exists(
            row.selectFrom('contactTags').whereRef('tagId', '=', 'tags.id').select('tagId'),
          ),
        )
        .$if(from !== undefined, (query) => query.where(sql<boolean>`lower(name) > lower(${from})`))
        .orderBy((row) => row.fn('lower', ['name']))
        .limit(tools.pageSize + 1)
        .execute();
      return tools.page(
        rows,
        '/tags',
        {},
        ({ name }) => [name],
        (tag) => tag,
      );
    },
  }),
});

/** Those that the app may see. */
export const readContacts = (db: Kysely<Database>, app: ApiApp) =>
  db
    .selectFrom('contacts')
    .leftJoin('users', 'users.id', 'contacts.ownerId')
    .select(contactColumns)
    .select(['known', 'unsubscribedAt', 'unsubscribedReason', 'blockedAt', 'bouncedAt'])
    .select(['contacts.changedAt', tagsOf, exactly('contacts.changedAt')])
    .select((app.may('scores.view') ? pointsOfContact : sql<null>`null`).as('scores'))
    .where(app.reach('contacts.view', 'contacts.ownerId'));

type Row = Awaited<ReturnType<ReturnType<typeof readContacts>['execute']>>[number];

/** Makes the answer about a contact, with only what the app may see. */
export async function contactMaker(db: Kysely<Database>, app: ApiApp) {
  const fields = await readFields(db);
  const scores = app.may('scores.view') ? await readScores(db) : undefined;
  return (row: Row): z.infer<typeof Contact> => {
    const { id, email, externalId, firstName, lastName, phone, tags, ownerId, owner } = row;
    return {
      ...{ id, anonymous: !row.known, email, externalId, firstName, lastName, phone, tags },
      owner: ownerId && owner !== null ? { id: ownerId, name: owner } : null,
      fields: visibleValues(fields, row.fields as Record<string, FieldValue>, app),
      hiddenFields: maySeeSensitive(app)
        ? []
        : fields.filter(({ sensitive }) => sensitive).map(({ name }) => name),
      ...(scores && shownScores(scores, row.scores)),
      createdAt: row.createdAt.toISOString(),
      changedAt: row.changedAt.toISOString(),
      activeAt: row.activeAt?.toISOString() ?? null,
      unsubscribedAt: row.unsubscribedAt?.toISOString() ?? null,
      unsubscribedReason: row.unsubscribedReason,
      blockedAt: row.blockedAt?.toISOString() ?? null,
      bouncedAt: row.bouncedAt?.toISOString() ?? null,
    };
  };
}

/** The ID of the contact now. Refuses when there is none. For a change, it stays until that is done. */
export async function existing(
  db: Kysely<Database>,
  given: string,
  app: ApiApp,
  permission = 'contacts.view',
) {
  const contact = await db
    .selectFrom('contacts')
    .select('id')
    .where('id', '=', await currentId(db, given))
    .where(app.reach(permission, 'contacts.ownerId'))
    .$if(permission !== 'contacts.view', (query) => query.forShare())
    .executeTakeFirst();
  if (!contact) {
    throw noContact();
  }
  return contact.id;
}

const events = (db: Kysely<Database>) =>
  db
    .selectFrom('contactEvents')
    .leftJoin('users', 'users.id', 'contactEvents.userId')
    .select(['contactEvents.id', 'at', 'kind', 'details', 'note', 'changedAt'])
    .select((row) => row.fn.coalesce('users.name', 'userName').as('userName'))
    .select(exactly('at'))
    // Which pages someone visited is not for every app that may see contacts. `/visits` gives them.
    .where('kind', '<>', 'visitor.visited');

/** One more than fits, to know whether there are older ones. */
function readEvents(
  db: Kysely<Database>,
  contactId: string,
  after: string | undefined,
  size: number,
) {
  const from = readCursor(after, z.tuple([z.iso.datetime(), z.uuid()]));
  return events(db)
    .where('contactId', '=', contactId)
    .$if(from !== undefined, (query) =>
      query.where(
        sql<boolean>`(at, contact_events.id) < (${from?.[0]}::timestamptz, ${from?.[1]}::uuid)`,
      ),
    )
    .orderBy('at', 'desc')
    .orderBy('contactEvents.id', 'desc')
    .limit(size + 1);
}
type EventRow = Awaited<ReturnType<ReturnType<typeof events>['execute']>>[number];

function byOf({ userName, details }: EventRow): z.infer<typeof By> {
  const { import: imported, app, plugin } = details as ContactChanges;
  if (imported) {
    return { type: 'import', name: imported.name };
  }
  if (app) {
    return { type: 'app', name: app.name, ...(userName && { user: userName }) };
  }
  if (userName) {
    return { type: 'user', name: userName };
  }
  return plugin ? { type: 'plugin', name: plugin } : null;
}

/**
 * One event of the timeline as the API gives it, without the values of fields that the app may not
 * see.
 */
function toEvent(row: EventRow, known: ContactField[], app: ApiApp): z.infer<typeof Event> {
  const { id, at, kind, note } = row;
  const isOwn = !kind.includes(':');
  const details = (
    kind.startsWith('contact.') || kind === 'form.sent'
      ? withoutHidden(row.details, known)
      : row.details
  ) as ContactChanges & Partial<SegmentMove> & { what?: string; detail?: string; why?: string };
  const { main = {}, fields = {}, owner, addedTags = [], removedTags = [] } = isOwn ? details : {};
  // An app that may not see scores does not get these events at all.
  const isScore = kind.startsWith('score.');
  const seesScores = app.may('scores.view');
  const { points = [], level } = details;
  const change = (field: string, values: readonly [unknown, unknown] | null) => ({
    ...{ field, from: (values?.[0] ?? null) as FieldValue | null },
    ...{ to: (values?.[1] ?? null) as FieldValue | null, hidden: !values },
  });
  return {
    ...{ id, at: at.toISOString(), kind, by: byOf(row) },
    changes: [
      ...Object.entries(main).map(([name, values]) => change(name, values)),
      ...Object.entries(fields).map(([name, values]) => change(`fields.${name}`, values)),
      ...(owner ? [change('owner', owner)] : []),
    ],
    ...{ addedTags, removedTags, note },
    segment:
      isOwn && details.segmentId ? { id: details.segmentId, name: details.segment ?? '' } : null,
    what: (!isOwn && details.what) || null,
    detail: (!isOwn && details.detail) || null,
    why: ((!isOwn || isScore) && details.why) || null,
    points: seesScores ? points.map(({ title, ...change }) => ({ score: title, ...change })) : [],
    level:
      isScore && details.score && level
        ? { score: details.score.title, from: level[0], to: level[1] }
        : null,
  };
}

const toNote = (row: EventRow): z.infer<typeof SavedNote> => ({
  ...{ id: row.id, text: row.note ?? '', by: byOf(row) },
  createdAt: row.at.toISOString(),
  changedAt: row.changedAt?.toISOString() ?? null,
});
const oneNote = (db: Kysely<Database>, id: string) =>
  events(db).where('contactEvents.id', '=', id).executeTakeFirstOrThrow();

/** Only by the app that wrote it, so none puts words in the mouth of someone else. */
async function ownNote(db: Kysely<Database>, { id, note }: z.infer<typeof OneNote>, app: ApiApp) {
  const found = await db
    .selectFrom('contactEvents')
    .select('id')
    .where('id', '=', note)
    .where('contactId', '=', await currentId(db, id))
    .where('kind', '=', 'note')
    .where(sql<boolean>`details #>> '{app,id}' = ${app.id}`)
    .where(sql<boolean>`user_id is not distinct from ${app.user?.id ?? null}::uuid`)
    .forUpdate()
    .executeTakeFirst();
  if (!found) {
    throw refuse('no-note');
  }
  return found;
}

/** The reasons for a duplicate that would tell a sensitive value. Nothing when it may see no contacts. */
async function hiddenFor(db: Kysely<Database>, app: ApiApp) {
  if (!app.may('contacts.view')) {
    return undefined;
  }
  const rules = await db.selectFrom('duplicateRules').select(['id', 'fields']).execute();
  return hiddenReasons(await readFields(db), rules, app);
}

/** The IDs of who may be the same person, as far as the app may know. */
async function visibleDuplicates(db: Kysely<Database>, id: string, app: ApiApp, hidden?: string[]) {
  if (!hidden) {
    return undefined;
  }
  const { rows } = await sql<{ id: string }>`
    select case when contact_id = ${id} then other_id else contact_id end as id
    from possible_duplicates
    where ${id}::uuid in (contact_id, other_id) and not different
      and not (reasons <@ ${hidden}::text[])
    order by 1`.execute(db);
  return onlyVisible(
    db,
    app,
    rows.map((row) => row.id),
  );
}

/** Leaves out the contacts that the user of the app may not see. */
async function onlyVisible(db: Kysely<Database>, app: ApiApp, ids: string[]) {
  if (!app.user || !ids.length) {
    return ids;
  }
  const seen = await db
    .selectFrom('contacts')
    .select('id')
    .where('id', 'in', ids)
    .where(app.reach('contacts.view', 'contacts.ownerId'))
    .execute();
  return ids.filter((id) => seen.some((contact) => contact.id === id));
}

/** Refuses scores that are not there, and an app that may not see scores. */
async function checkScores(
  db: Kysely<Database>,
  app: ApiApp,
  field: 'scores' | 'points',
  given: Record<string, number> | undefined,
) {
  if (!given) {
    return;
  }
  if (!app.may('scores.view')) {
    throw refuse('not-allowed', {
      detail: 'The app needs the permission to see scores before it can change them.',
    });
  }
  const unknown = unknownScore(await readScores(db), given);
  if (unknown !== undefined) {
    throw refuse('no-score', { errors: [{ field: `${field}.${unknown}`, message: 'Unknown' }] });
  }
}

const sourceOf = ({ id, name, user, reach }: ApiApp, { timeZone }: ApiTools) => ({
  ...{ app: { id, name }, userId: user?.id, reach, timeZone },
});

/** The first name under `fields` that Vocator does not know. */
function checkNames(given: Record<string, unknown> = {}, fields: ContactField[]) {
  const unknown = Object.keys(given).find((name) => !fields.some((field) => field.name === name));
  return unknown === undefined ? undefined : `fields.${unknown}`;
}

const nameOf = (code: string | undefined, field: string) =>
  code?.startsWith('field-') ? `fields.${field}` : field;

const because = ({ id, name, user }: ApiApp, reason?: string, scores?: ScoreRules) => ({
  ...{ scores, reason, userId: user?.id, details: { app: { id, name } } },
});

const isStillAnonymous = async (db: Kysely<Database>, id: string) =>
  Boolean(
    await db
      .selectFrom('contacts')
      .select('id')
      .where('id', '=', await currentId(db, id))
      .where('known', '=', false)
      .executeTakeFirst(),
  );

/** Saves each contact on its own, in one transaction. */
export async function saveAll(
  db: Kysely<Database>,
  contacts: Record<string, unknown>[],
  app: ApiApp,
  tools: ApiTools,
) {
  const { fieldTypes, ways } = tools;
  await lockDuplicates(db);
  await lockFields(db);
  // Only a few parts, because a plugin can have changed very many. `duplicate:find` looks at the others.
  for (let part = 0; part < 3 && (await checkChanged(db, ways)); part++) {
    // The condition does the work.
  }
  const known = await readRules(db, ways);
  const allScores = await readScores(db);
  const source = sourceOf(app, tools);
  const results: Result[] = [];
  const refused = (problem: ApiErrorCode, field?: string): Result => ({
    ...{ status: 'refused', problem, field, detail: refuse(problem).message },
  });
  /** Before anything of the contact is saved, so a refused one stays exactly as it was. */
  async function problemWithScores(
    scores: Record<string, number>,
    { id, email, externalId }: z.infer<typeof SentContact>,
  ) {
    if (!app.may('scores.view')) {
      return refused('not-allowed', 'scores');
    }
    const unknown = unknownScore(allScores, scores);
    if (unknown !== undefined) {
      return refused('no-score', `scores.${unknown}`);
    }
    // Only with its ID can someone mean an anonymous contact.
    const isAnonymous =
      id !== undefined && !email && !externalId && (await isStillAnonymous(db, id));
    return isAnonymous ? refused('contact-anonymous', 'scores') : undefined;
  }
  for (const contact of contacts) {
    const parsed = SentContact.safeParse(contact);
    if (!parsed.success) {
      const [issue] = parsed.error.issues;
      const keys = issue?.code === 'unrecognized_keys' ? issue.keys.slice(0, 1) : [];
      const field = [...(issue?.path ?? []), ...keys].join('.');
      results.push(refused('check-input', field || undefined));
      continue;
    }
    const { id: contactId, unsubscribed, unsubscribedReason, scores, ...details } = parsed.data;
    const unknown = checkNames(details.fields, known.fields);
    if (unknown) {
      results.push(refused('no-field', unknown));
      continue;
    }
    const wrong = scores && (await problemWithScores(scores, parsed.data));
    if (wrong) {
      results.push(wrong);
      continue;
    }
    const saved = await saveContact(db, details, { fieldTypes, ways, app, contactId, known });
    const { status, id, problem, field, possibleDuplicates } = saved;
    if (status !== 'refused') {
      if (unsubscribed) {
        // Someone who is new was unsubscribed in the other system already.
        const counting = status === 'added' ? undefined : tools.scores;
        const why = because(app, unsubscribedReason, counting);
        await setContactable(db, sure(id), 'unsubscribed', why);
      }
      if (scores) {
        await changeScores(db, sure(id), { set: scores }, source);
      }
      results.push({ status, id });
    } else if (problem === 'import-id-unknown') {
      results.push(refused('no-contact', 'id'));
    } else if (problem === 'import-not-yours') {
      results.push(refused('contact-not-yours'));
    } else {
      const code = problem as ApiErrorCode;
      results.push({ ...refused(code, field && nameOf(code, field)), id, possibleDuplicates });
    }
  }
  const saved = results.flatMap(({ status, id }) => (status !== 'refused' && id ? [id] : []));
  await findDuplicates(db, [...new Set(saved)], ways);
  const hidden = await hiddenFor(db, app);
  for (const result of results) {
    // Without an ID, these are the contacts who can be meant.
    if (result.id) {
      result.possibleDuplicates = await visibleDuplicates(db, result.id, app, hidden);
    } else {
      result.possibleDuplicates =
        hidden && (await onlyVisible(db, app, result.possibleDuplicates ?? []));
    }
  }
  return results;
}
