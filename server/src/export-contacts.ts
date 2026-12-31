import { pipeline } from 'node:stream/promises';

import { Router, type RequestHandler, type Response } from 'express';
import type { Kysely } from 'kysely';
import { z } from 'zod';

import type {
  Database,
  ExportColumn,
  ExportFormat,
  ExportValue,
  PluginContext,
  User,
} from '@vocator/plugin-kit/server';

import { record } from './activity.ts';
import { chosen, Target } from './bulk-changes.ts';
import { addEvents } from './contact-events.ts';
import { maySeeSensitive, readFields } from './contact-fields.ts';
import { contactColumns, inOrder, noContact, Order, tagsOf } from './contacts.ts';
import { Words } from './email-content.ts';
import { fail } from './errors.ts';
import { csv } from './export-csv.ts';
import type { FieldType, FieldValue } from './field-types.ts';
import { notAllowed } from './permissions.ts';
import { makeRoom, type PluginRules } from './rule-query.ts';
import { joinPoints, pointsOfContact, scoreToSort } from './score-rules.ts';
import { levelAt, noScore, readScores } from './scores.ts';
import { sure } from './sure.ts';

/** The kinds of files that plugins make, by `hello:json`. */
export type ExportFormats = Map<string, { permission?: string; format: ExportFormat }>;

const Text = Words(200).pipe(z.string().trim().min(1));
const Export = z.object({
  target: Target,
  order: Order.prefault({}),
  columns: z
    .array(
      z.object({
        /**
         * One of `mainColumns`, the name of a custom field after `field:`, or the API name of a score
         * after `score:` for its points and after `level:` for its level.
         */
        id: z.string().max(200),
        /** As the person who exports it reads it. */
        title: Text,
        /** Of an option, the value for other systems instead of the label. */
        value: z.boolean().default(false),
      }),
    )
    .min(1)
    .max(1000),
  /** A CSV file without it. */
  format: z.string().max(200).optional(),
  yes: Text.default('Yes'),
  no: Text.default('No'),
});

/** How many contacts are read at once. */
const batch = 500;

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  confirmChanges: RequestHandler;
  rules: PluginRules;
  timeZone: () => Promise<string>;
  /** The default country. */
  country: () => Promise<string | undefined>;
  formats: ExportFormats;
}

/** Downloads contacts as a file, at `/auth/api/contacts/export`. No copy of it stays here. */
export function exportRouter(options: Options) {
  const { db, allow, confirmChanges, rules, timeZone, country, formats } = options;
  const router = Router();

  router.post(
    '/',
    allow('contacts.export'),
    confirmChanges,
    async ({ user, body, ip }, response) => {
      const { target, order, columns: asked, format: id, yes, no } = Export.parse(body);
      const plugin = id === undefined ? undefined : formats.get(id);
      if (id !== undefined && !plugin) {
        throw fail(404, 'This format does not exist.', 'no-format');
      }
      if (plugin?.permission && !user.may(plugin.permission)) {
        throw notAllowed();
      }
      const columns = await readColumns(db, user, asked, plugin !== undefined);
      const found = await db.transaction().execute(async (transaction) => {
        const tools = { rules, timeZone, country };
        const query = await chosen(transaction, user, target, 'contacts.export', tools);
        const scoreId = await scoreToSort(transaction, user, order.sort);
        if (scoreId) {
          await makeRoom(transaction);
        }
        return inOrder(joinPoints(query, scoreId).select('contacts.id'), order).execute();
      });
      const ids = found.map(({ id }) => id);
      if (!ids.length) {
        throw noContact();
      }
      // Before the first contact goes out, so it is also there when someone stops halfway.
      await record(db, {
        ...{ kind: 'contact.exported', userId: user.id, address: ip },
        details: { contacts: ids.length },
      });
      const format = plugin?.format ?? csv({ yes, no }, await timeZone());
      const rows = readRows(db, user, ids, columns);
      const file = format({ columns: columns.map(({ read: _, ...column }) => column), rows });
      await send(response, file, plugin ? 'application/octet-stream' : 'text/csv; charset=utf-8');
    },
  );

  return router;
}

type Contact = Awaited<ReturnType<typeof readContacts>>[number];
type Column = ExportColumn & { read: (contact: Contact) => ExportValue };

const toSecond = (time: Date | null) => time && `${time.toISOString().slice(0, 19)}Z`;

const mainColumns: Record<string, Pick<Column, 'type' | 'read'>> = {
  vocatorId: { type: 'text', read: ({ id }) => id },
  firstName: { type: 'text', read: ({ firstName }) => firstName },
  lastName: { type: 'text', read: ({ lastName }) => lastName },
  email: { type: 'email', read: ({ email }) => email },
  phone: { type: 'phone', read: ({ phone }) => phone },
  externalId: { type: 'text', read: ({ externalId }) => externalId },
  tags: { type: 'choices', read: ({ tags }) => tags },
  owner: { type: 'text', read: ({ owner }) => owner },
  activity: { type: 'date-time', read: ({ activeAt }) => toSecond(activeAt) },
  unsubscribed: { type: 'date-time', read: (contact) => toSecond(contact.unsubscribedAt) },
  unsubscribedReason: { type: 'text', read: whyUnsubscribed },
  blocked: { type: 'date-time', read: ({ blockedAt }) => toSecond(blockedAt) },
  blockedReason: { type: 'text', read: ({ blockedReason }) => blockedReason },
  added: { type: 'date-time', read: ({ createdAt }) => toSecond(createdAt) },
};

/** In English, as the rest of the values in a file. What someone typed themselves stays as it is. */
function whyUnsubscribed(contact: {
  unsubscribedReason: string | null;
  unsubscribedCause: 'bounce' | 'spam' | null;
}) {
  const { unsubscribedReason: reason, unsubscribedCause: cause } = contact;
  if (reason || !cause) {
    return reason;
  }
  return cause === 'spam' ? 'Marked as spam' : 'The email address does not work';
}

/** Refuses what someone may not see, and what is not for plugins. */
async function readColumns(
  db: Kysely<Database>,
  user: User,
  asked: z.infer<typeof Export>['columns'],
  forPlugin: boolean,
): Promise<Column[]> {
  const fields = await readFields(db);
  const scores = await readScores(db);
  return asked.map(({ id, title, value: asValue }) => {
    if (Object.hasOwn(mainColumns, id)) {
      return { id, title, ...sure(mainColumns[id]) };
    }
    const [, what, scoreName] = /^(score|level):(.*)$/.exec(id) ?? [];
    if (what) {
      if (!user.may('scores.view')) {
        throw notAllowed();
      }
      const score = scores.find((score) => score.name === scoreName);
      if (!score) {
        throw noScore();
      }
      const pointsOf = ({ scores }: Contact) => scores && (scores[score.name] ?? 0);
      return what === 'score'
        ? { id, title, type: 'number', read: pointsOf }
        : {
            ...{ id, title, type: 'text' },
            read(contact) {
              const points = pointsOf(contact);
              return points === null ? null : levelAt(score.levels, points).title;
            },
          };
    }
    const field = fields.find(({ name }) => id === `field:${name}`);
    if (!field) {
      throw fail(400, `There is no column "${id}".`, 'no-field');
    }
    if (field.sensitive && (forPlugin || !maySeeSensitive(user))) {
      throw notAllowed();
    }
    const { name, options } = field;
    const type: FieldType = field.type;
    const labels = new Map(options.map(({ label, value }) => [value, label]));
    const labelOf = (value: string) => (asValue ? value : (labels.get(value) ?? value));
    return {
      ...{ id, title, type },
      read({ fields }) {
        const value = (fields as Record<string, FieldValue>)[name] ?? null;
        if (Array.isArray(value)) {
          return value.map(labelOf);
        }
        return type === 'choice' && typeof value === 'string' ? labelOf(value) : value;
      },
    };
  });
}

/**
 * Reads the contacts in parts, so a slow download never holds a transaction. Someone who is deleted in
 * the meantime is not in the file. The timeline of a contact says it before the details go out.
 */
async function* readRows(db: Kysely<Database>, user: User, ids: string[], columns: Column[]) {
  for (let at = 0; at < ids.length; at += batch) {
    const part = ids.slice(at, at + batch);
    const contacts = await db.transaction().execute(async (transaction) => {
      const contacts = await readContacts(transaction, user, part);
      const events = contacts.map(({ id }) => ({
        contactId: id,
        details: { exported: ids.length },
      }));
      await addEvents(transaction, events, { kind: 'contact.exported', userId: user.id });
      return new Map(contacts.map((contact) => [contact.id, contact]));
    });
    for (const id of part) {
      const contact = contacts.get(id);
      if (contact) {
        yield columns.map(({ read }) => read(contact));
      }
    }
  }
}

/** Nobody can delete them until their timelines are saved. */
const readContacts = (db: Kysely<Database>, user: User, ids: string[]) =>
  db
    .selectFrom('contacts')
    .leftJoin('users', 'users.id', 'contacts.ownerId')
    .select(contactColumns)
    .select(['unsubscribedAt', 'unsubscribedReason', 'unsubscribedCause', 'bouncedReason'])
    .select(['blockedAt', 'blockedReason'])
    .select(tagsOf)
    .select(pointsOfContact.as('scores'))
    .where('contacts.id', 'in', ids)
    .where(user.reach('contacts.export', 'contacts.ownerId'))
    // In one order, so two exports never wait for each other.
    .orderBy('contacts.id')
    .forKeyShare('contacts')
    .execute();

/** After the first part, an error can only break off the download. The browser then says it failed. */
export async function send(
  response: Response,
  file: AsyncIterable<string | Uint8Array>,
  contentType: string,
) {
  const parts = file[Symbol.asyncIterator]();
  const first = await parts.next();
  response.set({ 'Content-Type': contentType, 'Content-Disposition': 'attachment' });
  if (first.done) {
    return void response.end();
  }
  try {
    await pipeline(async function* () {
      yield first.value;
      yield* { [Symbol.asyncIterator]: () => parts };
    }, response);
  } catch (error) {
    // Someone cancelled it.
    if ((error as NodeJS.ErrnoException).code !== 'ERR_STREAM_PREMATURE_CLOSE') {
      throw error;
    }
  }
}
