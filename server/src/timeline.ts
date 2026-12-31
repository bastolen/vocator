import { Router } from 'express';
import { sql, type Kysely, type SqlBool } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext, User } from '@vocator/plugin-kit/server';

import { record } from './activity.ts';
import { readRuns } from './campaign-history.ts';
import { addEvent, type ContactChanges } from './contact-events.ts';
import { maySeeSensitive, readFields, type ContactField } from './contact-fields.ts';
import { currentId, mayDo, noContact, titleOf } from './contacts.ts';
import type { DeviceKind } from './devices.ts';
import { Words } from './email-content.ts';
import { fail } from './errors.ts';
import { openFields, showAnswers, type ShownAnswer } from './form-entries.ts';
import { findClosed } from './rule-access.ts';
import type { PluginRules } from './rule-query.ts';
import { readOpened } from './sent-values.ts';
import { sure } from './sure.ts';
import { runsOf } from './timeline-runs.ts';
import { forgetVisits, readVisits } from './website-visits.ts';

/** How long a note can be. The screen has the same number. */
const mostText = 10_000;

export const Note = z.object({ text: Words(mostText).pipe(z.string().trim().min(1)) });
const Filter = z.object({
  only: z
    .enum([
      'people',
      'notes',
      'changes',
      'segments',
      'scores',
      'campaigns',
      'emails',
      'forms',
      'visits',
      'plugins',
    ])
    .optional(),
  /** A longer list is always the whole list, so nothing is in it twice after a change. */
  limit: z.coerce.number().int().min(1).max(10_000).default(25),
});
const Contact = z.object({ id: z.uuid() });
const OneNote = Contact.extend({ note: z.uuid() });

/** What each choice in the filter shows. An import has the name of who started it, but did it by itself. */
const choices = {
  people: sql<SqlBool>`(user_name is not null and not details ? 'import')`,
  notes: sql<SqlBool>`kind = 'note'`,
  changes: sql<SqlBool>`kind like 'contact.%'`,
  segments: sql<SqlBool>`kind like 'segment.%'`,
  scores: sql<SqlBool>`(kind like 'score.%' or details ? 'points')`,
  campaigns: sql<SqlBool>`(kind like 'campaign.%' or details ? 'campaign')`,
  emails: sql<SqlBool>`kind like 'email.%'`,
  forms: sql<SqlBool>`kind = 'form.sent'`,
  visits: sql<SqlBool>`kind like 'visitor.%'`,
  plugins: sql<SqlBool>`kind like '%:%'`,
};

/** How many more to read, so segments that belong together are not cut in two at the end. */
const mostTogether = 100;

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  rules: PluginRules;
}

/** The routes of what happened with a contact, at `/auth/api/contacts/<id>`. */
export function timelineRouter({ db, allow, rules }: Options) {
  const router = Router();

  router.get('/:id/events', allow('contacts.view'), async (request, response) => {
    const { user } = request;
    const id = await currentId(db, Contact.parse(request.params).id);
    const { only, limit } = Filter.parse(request.query);
    const contact = await db
      .selectFrom('contacts')
      .select(mayDo(user, 'contacts.edit').as('mayEdit'))
      .where('id', '=', id)
      .where(user.reach('contacts.view', 'contacts.ownerId'))
      .executeTakeFirst();
    if (!contact) {
      throw noContact();
    }
    const visible = await visibleKinds(db, user, rules);
    const seesScores = user.may('scores.view');
    const chosen = seesScores ? choices : { ...choices, scores: sql<SqlBool>`false` };
    const found = await db
      .selectFrom('contactEvents')
      .leftJoin('users', 'users.id', 'contactEvents.userId')
      .select(['contactEvents.id', 'at', 'kind', 'details', 'note', 'changedAt', 'userId'])
      .select((row) => row.fn.coalesce('users.name', 'userName').as('userName'))
      .where('contactId', '=', id)
      .where(visible)
      .$if(only !== undefined, (query) => query.where(chosen[sure(only)]))
      .orderBy('at', 'desc')
      .orderBy('contactEvents.id', 'desc')
      // One more than fits, to know whether there are older ones.
      .limit(limit + mostTogether + 1)
      .execute();
    // Points can be on a line about anything.
    const rows = seesScores
      ? found
      : found.map(({ details: { points: _, ...details }, ...row }) => ({ ...row, details }));
    const fields = await readFields(db);
    const closed = await findClosed(db, user, rules);
    /** That someone is in a sensitive segment gives away what is in the field. */
    const withoutSegment = ({ joined, ...details }: Links): Links =>
      joined?.id && user.may('segments.view') && !closed.has(joined.id)
        ? { ...details, joined }
        : details;
    const others = await namesOf(
      db,
      user,
      rows.flatMap(({ details }) => (details as ContactChanges).otherId ?? []),
    );
    const imports = await importsToOpen(
      db,
      user,
      rows.flatMap(({ details }) => (details as ContactChanges).import?.id ?? []),
    );
    const entries = await entriesToOpen(
      db,
      user,
      rows.flatMap(({ details }) => (details as ContactChanges).form?.entry ?? []),
    );
    const broadcasts = await broadcastSegments(
      db,
      user,
      rules,
      rows.flatMap(({ details }) => (details as ContactChanges).broadcast?.id ?? []),
    );
    const runs = await readRuns(
      db,
      user,
      rows.flatMap(({ kind, details }) =>
        kind === 'campaign.started' ? ((details as ContactChanges).campaign?.run ?? []) : [],
      ),
      rules,
    );
    const visits = await readVisits(
      db,
      rows.flatMap(({ details }) => (details as ContactChanges).visit ?? []),
    );
    const devices = await readDevices(
      db,
      user,
      rows.flatMap(({ details }) => (details as ContactChanges).device ?? []),
    );
    const arrivals = await readArrivals(
      db,
      rows.flatMap(({ kind, details }) =>
        kind === 'email.sent' ? ((details as ContactChanges).email?.sent ?? []) : [],
      ),
    );
    const openedBy = await readOpened(
      db,
      rows.flatMap(({ details }) => clickIn(details as ContactChanges) ?? []),
      user,
    );
    const events = rows.map(({ details, userId, userName, ...event }) => ({
      ...event,
      // It was the import that did it. Who started that is on its own page.
      userName: (details as ContactChanges).import ? null : userName,
      details:
        /^(contact|campaign|score)\./.test(event.kind) || event.kind === 'form.sent'
          ? withCampaign(
              withEmail(
                withForm(
                  withImport(withoutSegment(withoutHidden(details, fields)), imports),
                  entries,
                ),
                user,
              ),
              user,
            )
          : event.kind.startsWith('segment.')
            ? withCampaign(withForm(withImport(details, imports), entries), user)
            : event.kind === 'note'
              ? withCampaign(details, user)
              : event.kind.startsWith('email.')
                ? withBroadcast(withCampaign(withEmail(details, user), user), broadcasts)
                : event.kind === 'visitor.recognized'
                  ? withEmail(withForm(withoutHidden(details, fields), entries), user)
                  : details,
      /** What the run of a campaign did, for who may see campaigns. */
      run: runs.get((details as ContactChanges).campaign?.run ?? ''),
      visit: visits.get((details as ContactChanges).visit ?? ''),
      device: devices.get((details as ContactChanges).device ?? ''),
      /** When the mail service said that it arrived. */
      arrivedAt:
        event.kind === 'email.sent'
          ? arrivals.get((details as ContactChanges).email?.sent ?? '')
          : undefined,
      /** The address that a click opened, when a merge tag in the link says to which website. */
      opened: openedBy(clickIn(details as ContactChanges) ?? { sent: '', link: '' }),
      /** What someone filled in, for who may see entries. */
      answers:
        event.kind === 'form.sent'
          ? entries.get(sure((details as ContactChanges).form).entry)
          : undefined,
      /** The name of the other contact, for who may see it. */
      other: others.get((details as ContactChanges).otherId ?? '') ?? null,
      mayEdit: event.kind === 'note' && contact.mayEdit && userId === user.id,
      mayDelete: event.kind === 'note' && contact.mayEdit && (userId === user.id || user.admin),
    }));
    let shown = 0;
    for (const run of runsOf(events)) {
      if (shown < limit) {
        shown += run.length;
      }
    }
    const counts = await db
      .selectFrom('contactEvents')
      .select((row) => row.fn.countAll<number>().as('all'))
      .select((row) =>
        (Object.keys(choices) as (keyof typeof choices)[]).map((choice) =>
          row.fn.countAll<number>().filterWhere(chosen[choice]).as(choice),
        ),
      )
      .where('contactId', '=', id)
      .where(visible)
      .executeTakeFirstOrThrow();
    response.json({
      events: events.slice(0, shown),
      more: events.length > shown,
      /** How many there are for each choice in the filter. */
      counts: Object.fromEntries(
        Object.entries(counts).map(([name, count]) => [name, Number(count)]),
      ),
    });
  });

  /** The contact stays, and so do the lines that say whether they agreed. */
  router.delete('/:id/visits', allow('contacts.delete'), async (request, response) => {
    const { user, params, ip } = request;
    const contactId = await currentId(db, Contact.parse(params).id);
    await db.transaction().execute(async (transaction) => {
      const contact = await transaction
        .selectFrom('contacts')
        .select('id')
        .where('id', '=', contactId)
        .where(user.reach('contacts.delete', 'contacts.ownerId'))
        .forUpdate()
        .executeTakeFirst();
      if (!contact) {
        throw noContact();
      }
      if (await forgetVisits(transaction, contactId)) {
        await addEvent(transaction, { contactId, kind: 'visitor.forgotten', userId: user.id });
        await record(transaction, { kind: 'contact.visits', userId: user.id, address: ip });
      }
    });
    response.json({ id: contactId });
  });

  router.post('/:id/notes', allow('contacts.edit'), async ({ user, params, body }, response) => {
    const contactId = await currentId(db, Contact.parse(params).id);
    const { text: note } = Note.parse(body);
    const id = await db.transaction().execute(async (transaction) => {
      const contact = await editable(transaction, user, contactId).forShare().executeTakeFirst();
      if (!contact) {
        throw noContact();
      }
      return addEvent(transaction, { contactId, kind: 'note', userId: user.id, note });
    });
    response.status(201).json({ id });
  });

  /** Only by who wrote it, so nobody puts words in the mouth of a colleague. */
  router.patch(
    '/:id/notes/:note',
    allow('contacts.edit'),
    async ({ user, params, body }, response) => {
      const { id: oldId, note: id } = OneNote.parse(params);
      const contactId = await currentId(db, oldId);
      const { text: note } = Note.parse(body);
      const changed = await db
        .updateTable('contactEvents')
        .set({ note, changedAt: sql`now()` })
        .where('id', '=', id)
        .where('contactId', 'in', editable(db, user, contactId))
        .where('kind', '=', 'note')
        .where('userId', '=', user.id)
        .returning('id')
        .executeTakeFirst();
      if (!changed) {
        throw noNote();
      }
      response.json({ id });
    },
  );

  router.delete('/:id/notes/:note', allow('contacts.edit'), async ({ user, params }, response) => {
    const { id: oldId, note: id } = OneNote.parse(params);
    const contactId = await currentId(db, oldId);
    const deleted = await db
      .deleteFrom('contactEvents')
      .where('id', '=', id)
      .where('contactId', 'in', editable(db, user, contactId))
      .where('kind', '=', 'note')
      .$if(!user.admin, (query) => query.where('userId', '=', user.id))
      .returning('id')
      .executeTakeFirst();
    if (!deleted) {
      throw noNote();
    }
    response.json({ id });
  });

  return router;
}

const clickIn = ({ click, email }: ContactChanges) =>
  click && email?.sent ? { sent: email.sent, link: click.link } : undefined;

/** When emails arrived. One that came back later has a line of its own that says so. */
async function readArrivals(db: Kysely<Database>, ids: string[]) {
  if (!ids.length) {
    return new Map<string, Date>();
  }
  const rows = await db
    .selectFrom('sentEmails')
    .select(['id', 'arrivedAt'])
    .where('id', 'in', ids)
    .where('bouncedAt', 'is', null)
    .execute();
  return new Map(rows.flatMap(({ id, arrivedAt }) => (arrivedAt ? [[id, arrivedAt]] : [])));
}

/** Only administrators see IP addresses, and nobody sees the hash. */
async function readDevices(db: Kysely<Database>, user: User, ids: string[]) {
  if (!ids.length) {
    return new Map<string, ShownDevice>();
  }
  const devices = await db
    .selectFrom('contactDevices')
    .select(['id', 'kind', 'browser', 'system', 'languages'])
    .$if(user.admin, (query) => query.select('shortAddress as address'))
    .where('id', 'in', ids)
    .execute();
  return new Map<string, ShownDevice>(devices.map(({ id, ...device }) => [id, device]));
}
export interface ShownDevice {
  kind: DeviceKind;
  browser: string | null;
  system: string | null;
  languages: string;
  /** Without its last part, and only for administrators. */
  address?: string | null;
}

/** The contact, if this person may change it. */
const editable = (db: Kysely<Database>, user: User, id: string) =>
  db
    .selectFrom('contacts')
    .select('contacts.id')
    .where('contacts.id', '=', id)
    .where(user.reach('contacts.edit', 'contacts.ownerId'));

/** The imports that are still there, for who may open them. */
async function importsToOpen(db: Kysely<Database>, user: User, ids: string[]) {
  if (!ids.length || !user.may('contacts.edit')) {
    return new Set<string>();
  }
  const imports = await db
    .selectFrom('contactImports')
    .select('id')
    .where('id', 'in', ids)
    .execute();
  return new Set(imports.map(({ id }) => id));
}

/** What a reason can point to. */
interface Links {
  by?: ContactChanges['by'];
  import?: { id?: string; name: string };
  form?: { id?: string; name: string; entry?: string };
  email?: { id?: string; name: string; version?: number; sent?: string };
  broadcast?: { id: string };
  campaign?: { id?: string; name: string; run?: string };
  joined?: { id?: string; name: string };
}

/** Leaves out the ID of an import that this person cannot open. */
const withImport = (details: Links, open: Set<string>) =>
  details.import?.id && !open.has(details.import.id)
    ? { ...details, import: { name: details.import.name } }
    : details;

/** Leaves out the IDs for who cannot open the email and what this person got. */
const withEmail = (details: Links, user: User) =>
  details.email && !user.may('emails.view')
    ? { ...details, email: { name: details.email.name } }
    : details;

/** The segments that broadcasts went to, by their ID. Only the names of those that someone may see. */
async function broadcastSegments(
  db: Kysely<Database>,
  user: User,
  rules: PluginRules,
  ids: string[],
) {
  if (!ids.length || !user.may('segments.view')) {
    return new Map<string, string[]>();
  }
  const broadcasts = await db
    .selectFrom('broadcasts')
    .select(['id', 'segments'])
    .where('id', 'in', [...new Set(ids)])
    .execute();
  const closed = await findClosed(db, user, rules);
  return new Map(
    broadcasts.map(({ id, segments }) => [
      id,
      segments.filter((segment) => !closed.has(segment.id)).map(({ name }) => name),
    ]),
  );
}

const withBroadcast = (details: Links, segments: Map<string, string[]>) =>
  details.broadcast
    ? { ...details, broadcast: { segments: segments.get(details.broadcast.id) ?? [] } }
    : details;

/** Leaves out the IDs for who cannot open the campaign. */
const withCampaign = (details: Links, user: User) =>
  details.campaign && !user.may('campaigns.view')
    ? {
        ...{ ...details, campaign: { name: details.campaign.name } },
        ...(details.by && { by: { name: details.by.name } }),
      }
    : details;

/** The answers of the entries that are still there, for who may see those. */
async function entriesToOpen(db: Kysely<Database>, user: User, ids: string[]) {
  if (!ids.length || !user.may('entries.view')) {
    return new Map<string, ShownAnswer[]>();
  }
  const entries = await db
    .selectFrom('formEntries')
    .innerJoin('forms', 'forms.id', 'formId')
    .select(['formEntries.id', 'answers', 'labels', 'consents', 'fields', 'notKept'])
    .select(['whyNotKept', 'published'])
    .where('formEntries.id', 'in', ids)
    .where('forms.deletedAt', 'is', null)
    .execute();
  const open = await openFields(db, user);
  return new Map(entries.map((entry) => [entry.id, showAnswers(entry, open)]));
}

/** Leaves out the IDs of a form and an entry that this person cannot open. */
const withForm = (details: Links, open: Map<string, unknown>) =>
  details.form?.entry && !open.has(details.form.entry)
    ? { ...details, form: { name: details.form.name } }
    : details;

async function namesOf(db: Kysely<Database>, user: User, ids: string[]) {
  if (!ids.length) {
    return new Map<string, string>();
  }
  const contacts = await db
    .selectFrom('contacts')
    .select(['id', 'firstName', 'lastName', 'email', 'externalId'])
    .where('id', 'in', ids)
    .where(user.reach('contacts.view', 'contacts.ownerId'))
    .execute();
  return new Map(contacts.map((contact) => [contact.id, titleOf(contact)]));
}

/** Nobody sees the values of a field that is sensitive or deleted, only that it changed. */
export function withoutHidden(
  { fields = {}, notKept, ...changes }: ContactChanges,
  known: ContactField[],
) {
  const shown = new Set(known.filter(({ sensitive }) => !sensitive).map(({ name }) => name));
  const hide = (fields: Record<string, unknown> = {}) =>
    Object.fromEntries(
      Object.entries(fields).map(([name, value]) => [name, shown.has(name) ? value : null]),
    );
  return {
    ...{ ...changes, fields: hide(fields) },
    ...(notKept && { notKept: { ...notKept, fields: hide(notKept.fields) } }),
  };
}

const noNote = () => fail(404, 'This note does not exist, or someone else wrote it.', 'no-note');

/** Leaves out the scores and segments that someone may not see, as on the page of a contact. */
export async function visibleKinds(
  db: Kysely<Database>,
  user: Pick<User, 'may'>,
  rules: PluginRules,
) {
  const segments = await visibleSegments(db, user, rules);
  return user.may('scores.view')
    ? segments
    : sql<SqlBool>`(${segments} and kind not like 'score.%')`;
}

async function visibleSegments(db: Kysely<Database>, user: Pick<User, 'may'>, rules: PluginRules) {
  if (!user.may('segments.view')) {
    return sql<SqlBool>`kind not like 'segment.%'`;
  }
  if (maySeeSensitive(user)) {
    return sql<SqlBool>`true`;
  }
  const closed = [...(await findClosed(db, user, rules))];
  return sql<SqlBool>`(kind not like 'segment.%' or not (
    details ? 'sensitive' or details ->> 'segmentId' = any(${closed}::text[])
  ))`;
}
