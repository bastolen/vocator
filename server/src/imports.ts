import { setTimeout as wait } from 'node:timers/promises';

import express, { Router, type RequestHandler } from 'express';
import { sql, type ColumnType, type Generated, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, ImportSource, PluginContext, User } from '@vocator/plugin-kit/server';

import { maySeeSensitive, readFields } from './contact-fields.ts';
import { toCsv } from './csv.ts';
import { explain, hiddenReasons } from './duplicates-routes.ts';
import { Words } from './email-content.ts';
import { fail } from './errors.ts';
import { tryRemoveDeletedFiles } from './files.ts';
import { addToFile, firstPlace, importLimits, readNext, tooLarge } from './import-files.ts';
import { dateOrders } from './import-values.ts';
import {
  beginRound,
  checkColumns,
  daysToSee,
  fewRows,
  finish,
  hoursToFinish,
  isMain,
  nothing,
  stopped,
  type ImportWork,
  type SavedImport,
} from './import-work.ts';
import { notAllowed } from './permissions.ts';
import { findClosed } from './rule-access.ts';
import type { PluginRules } from './rule-query.ts';
import { isRunning } from './run-once.ts';
import { segmentToFill } from './segment-import.ts';

/**
 * How far an import is. `uploading` waits for the rest of the file, `ready` for the columns, and
 * `checked` for a yes. `checking` and `running` are done in the background, and `stopped` can go on
 * where it was.
 */
export type ImportStatus =
  'uploading' | 'ready' | 'checking' | 'checked' | 'running' | 'stopped' | 'done';

/** What happened with the rows, or what would happen. */
export interface ImportCounts {
  added: number;
  updated: number;
  /** Everything in the row was there already. */
  same: number;
  skipped: number;
  /**
   * How many pairs of possible duplicates it caused. A check only knows the pairs with contacts that
   * are there already.
   */
  duplicates: number;
  /** How many people joined the segment. Only when someone chose one. */
  joined?: number;
  /** Why rows were skipped, with the numbers of the first ones. */
  reasons: { problem: string; field: string | null; count: number; rows: number[] }[];
}

/** What happened with two possible duplicates since. `changed` when they do not look the same any more. */
export type PairState = 'open' | 'merged' | 'different' | 'changed' | 'deleted';
export interface PairedContact {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  externalId: string | null;
}

const Settings = z.object({
  /** For each column a main field such as `email`, `field:city` or `vocatorId`. `null` leaves it out. */
  columns: z.array(z.string().max(100).nullable()).max(500),
  /** Whether the first row has the titles of the columns. */
  titles: z.boolean(),
  /** Whether to add new people, to update the ones that are there, or both. */
  mode: z.enum(['both', 'add', 'update']),
  dates: z.enum(dateOrders),
  /** Everyone in the import gets these. */
  tags: z.array(Words(60).pipe(z.string().trim().min(1))).max(20),
  /** Everyone who is not skipped joins it. */
  segmentId: z.uuid().nullish(),
});
export type ImportSettings = z.infer<typeof Settings>;
/** Someone can also import without looking first. */
const Begin = Settings.extend({ background: z.boolean().default(false) });
const NewFile = z.object({ name: z.string(), size: z.int().min(1) });

/** PostgreSQL gives these as a text, because they can be too large for a number. */
type Large = ColumnType<string, number | string, number | string>;
type LargeOrZero = ColumnType<string, number | string | undefined, number | string>;

declare module '@vocator/plugin-kit/server' {
  interface Database {
    contactImports: {
      id: Generated<string>;
      name: string;
      source: string | null;
      userId: string | null;
      userName: string;
      status: Generated<ImportStatus>;
      problem: string | null;
      columns: Generated<number>;
      settings: ColumnType<ImportSettings | null, string | null | undefined, string>;
      total: Generated<number>;
      done: Generated<number>;
      checked: ColumnType<ImportCounts | null, never, string | null>;
      result: ColumnType<ImportCounts | null, never, string | null>;
      createdAt: Generated<Date>;
      workedAt: Generated<Date>;
      finishedAt: Date | null;
      size: Large | null;
      received: LargeOrZero;
      stored: LargeOrZero;
      utf16: 'utf-16le' | 'utf-16be' | null;
      encoding: Generated<'utf-8' | 'windows-1252'>;
      separator: Generated<string>;
      firstPosition: LargeOrZero;
      firstRow: Generated<number>;
      countedPosition: LargeOrZero;
      countedRow: Generated<number>;
      lines: Generated<number>;
      goodLetters: LargeOrZero;
      badLetters: LargeOrZero;
      position: LargeOrZero;
      row: Generated<number>;
      importedPosition: Large | null;
      importedRow: number | null;
      importedLines: Generated<number>;
      round: string | null;
      background: Generated<boolean>;
      language: string | null;
      startedAt: Date | null;
      workedMs: LargeOrZero;
      failures: Generated<number>;
      told: Generated<boolean>;
      seen: Generated<boolean>;
    };
    contactImportSkipped: {
      importId: string;
      number: number;
      who: string;
      problem: string;
      field: string | null;
      value: string | null;
      contactId: string | null;
    };
    contactImportSeen: { round: string; person: string };
    contactImportDuplicates: {
      importId: string;
      contactId: string;
      otherId: string;
      number: number;
      reasons: string[];
    };
  }
}

const samples = 6;
const pageSize = 50;
const importsOnPage = 20;
/** How long someone waits for the rows of a plugin before they come in by themselves. */
const sourceWait = 5000;
const sourcePiece = 1024 * 1024;

const Id = z.object({ id: z.uuid() });
const Source = z.object({ source: z.string().max(200) });
const After = z.object({ after: z.coerce.number().int().min(0).default(0) });
const Page = z.object({ page: z.coerce.number().int().min(1).max(1_000_000).default(1) });
const At = z.object({ at: z.coerce.number().int().min(0) });
const Skip = z.object({ skip: z.coerce.number().int().min(0).default(0) });

/** The sources of the plugins that run now, by the plugin and its key: `hello:people`. */
export type ImportSources = Map<string, ImportSource & { title: string; permission?: string }>;

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  sources: ImportSources;
  work: ImportWork;
  rules: PluginRules;
}

const raw = express.raw({ type: 'application/octet-stream', limit: importLimits.piece });

/** Only after the permission, so nobody else can send something this large. */
const readPiece: RequestHandler = (request, response, next) =>
  raw(request, response, (error?: unknown) => {
    const tooMuch = (error as { status?: number } | undefined)?.status === 413;
    next(tooMuch ? tooLarge() : error);
  });

/**
 * The routes of imports, at `/auth/api/imports`. Everyone who may import sees what happened in all of
 * them. Only who started one, or an administrator, can go on with it or stop it.
 */
export function importsRouter({ db, allow, sources, work, rules }: Options) {
  const router = Router();
  // It has no contacts in it, only what this person sent.
  const importer = allow('contacts.edit', { reach: false });

  /** All imports, also the ones of colleagues. */
  router.get('/', importer, async ({ query }, response) => {
    const { page } = Page.parse(query);
    const imports = await listImports(db, importsOnPage, (page - 1) * importsOnPage);
    const { total } = await db
      .selectFrom('contactImports')
      .select((row) => row.fn.countAll<string>().as('total'))
      .executeTakeFirstOrThrow();
    response.json({ imports, total: Number(total), pageSize: importsOnPage });
  });

  /** The imports of this person that ended since they looked, each only once. */
  router.post('/news', importer, async ({ user }, response) => {
    const imports = await db
      .updateTable('contactImports')
      .set({ seen: true })
      .where('userId', '=', user.id)
      .where('seen', '=', false)
      .where('status', 'in', ['done', 'stopped'])
      .returning(['id', 'name', 'status', 'problem', 'result'])
      .execute();
    const working = await db
      .selectFrom('contactImports')
      .select('id')
      .where('userId', '=', user.id)
      .where('status', '=', 'running')
      .limit(1)
      .executeTakeFirst();
    // Then it is worth asking again soon.
    response.json({ imports, working: Boolean(working) });
  });

  /** Begins a file. It then comes in pieces, because it can be larger than the memory. */
  router.post('/', importer, async ({ user, body, headers }, response) => {
    const { name, size } = NewFile.parse(body);
    if (size > importLimits.bytes) {
      throw tooLarge();
    }
    const id = await begin(user, { name, size, language: headers['accept-language'] });
    response.status(201).json({ id, piece: importLimits.piece });
  });

  /** The next piece. The answer says from where the one after it has to be. */
  router.put('/:id/file', importer, readPiece, async ({ user, params, query, body }, response) => {
    const { id } = Id.parse(params);
    const { at } = At.parse(query);
    const received = await orForget(id, () =>
      db.transaction().execute(async (transaction) => {
        const one = await find(transaction, user, id);
        if (!one) {
          throw noImport();
        }
        const before = Number(one.received);
        if (one.status !== 'uploading' || one.source || at !== before) {
          throw notNow();
        }
        if (!Buffer.isBuffer(body)) {
          throw fail(400, 'There is nothing in it.', 'import-empty');
        }
        const end = before + body.length;
        if (end > Number(one.size)) {
          throw notNow();
        }
        return before + (await addToFile(transaction, one, body, end === Number(one.size)));
      }),
    );
    response.json({ received });
  });

  /** A file that Vocator cannot read does not stay. */
  async function orForget<Result>(id: string, work: () => Promise<Result>) {
    try {
      return await work();
    } catch (error) {
      const { status = 500 } = error as { status?: number };
      if (status === 400 || status === 413) {
        await db.deleteFrom('contactImports').where('id', '=', id).execute();
        await tryRemoveDeletedFiles(db);
      }
      throw error;
    }
  }

  /** The rows of a plugin go through the same steps as a file. */
  router.post('/source', importer, async ({ user, body, headers }, response) => {
    const { source: key } = Source.parse(body);
    const source = sources.get(key);
    if (!source) {
      throw fail(404, 'This source does not exist.', 'no-import-source');
    }
    if (source.permission && !user.may(source.permission)) {
      throw notAllowed();
    }
    const language = headers['accept-language'];
    const id = await begin(user, { name: nameOf(source.title), source: key, language });
    let isWaiting = true;
    const reading = orForget(id, () => readSource(id, source, user)).then(
      () => undefined,
      async (error: Error & { status?: number; code?: string }) => {
        const isOurs = error.status !== undefined;
        if (!isOurs) {
          console.error(`The import source ${key} failed.`, error);
        }
        const problem = isOurs
          ? error
          : fail(502, `${source.title} did not answer.`, 'import-source-failed');
        if (isWaiting) {
          await db.deleteFrom('contactImports').where('id', '=', id).execute();
          await tryRemoveDeletedFiles(db);
          return problem;
        }
        await db
          .updateTable('contactImports')
          .set({ problem: (problem as { code: string }).code })
          .where('id', '=', id)
          .execute();
      },
    );
    // Very many rows take longer, and then the page of the import shows how far it is.
    const problem = await Promise.race([reading, wait(sourceWait, undefined, { ref: false })]);
    isWaiting = false;
    if (problem) {
      throw problem;
    }
    response.status(201).json({ id });
  });

  async function readSource(id: string, source: ImportSource, user: User) {
    const { name, columns, rows } = await source.read({ user });
    if (name) {
      const set = { name: nameOf(name) };
      await db.updateTable('contactImports').set(set).where('id', '=', id).execute();
    }
    const textOf = (cell: unknown) =>
      (Array.isArray(cell) ? cell.join('; ') : String(cell ?? ''))
        .replaceAll('\0', '')
        .toWellFormed();
    let waiting = toCsv(columns.map(textOf));
    const save = (isLast: boolean) =>
      db.transaction().execute(async (transaction) => {
        const one = await transaction
          .selectFrom('contactImports')
          .selectAll()
          .where('id', '=', id)
          .forUpdate()
          .executeTakeFirst();
        // Someone does not want it any more.
        if (!one) {
          throw noImport();
        }
        await addToFile(transaction, one, Buffer.from(waiting), isLast);
        waiting = '';
      });
    for await (const cells of rows) {
      waiting += toCsv(cells.map(textOf));
      if (waiting.length > sourcePiece) {
        await save(false);
      }
    }
    await save(true);
  }

  async function begin(
    user: User,
    given: { name: string; size?: number; source?: string; language?: string },
  ) {
    const { name, language, ...rest } = given;
    const { id } = await db
      .insertInto('contactImports')
      .values({
        ...{ ...rest, name: nameOf(name), language: language?.slice(0, 100) },
        ...{ userId: user.id, userName: user.name },
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return id;
  }

  router.get('/:id', importer, async ({ user, params }, response) => {
    const { id } = Id.parse(params);
    const found = await db
      .selectFrom('contactImports')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
    if (!found) {
      throw noImport();
    }
    const mayChange = isOwn(user, found);
    const { status, name, source, userName, problem, columns, settings } = found;
    const { total, done, checked, result, createdAt, startedAt, finishedAt } = found;
    const hasFile = mayChange && !['uploading', 'done'].includes(status);
    const first = hasFile ? await readNext(found, firstPlace(found), samples) : [];
    // They see here that it ended.
    if (found.userId === user.id && !found.seen && ['done', 'stopped'].includes(status)) {
      await db.updateTable('contactImports').set({ seen: true }).where('id', '=', id).execute();
    }
    response.json({
      ...{ id, status, name, source, userName, problem, columns, settings, total, done },
      lines: linesOf(found, settings),
      ...{ checked, result, createdAt, startedAt, finishedAt, mayChange, daysToSee, hoursToFinish },
      ...{
        received: Number(found.received),
        size: found.size === null ? null : Number(found.size),
      },
      /** Without the time that it was stopped. */
      workedMs: Number(found.workedMs),
      segment: await segmentOf(user, settings),
      waiting: isUnfinished(found) && !(await isRunning(db, 'import:run')),
      /** A command does more rows than this. */
      isLarge: found.lines > fewRows,
      /** The first rows, also the one with the titles. */
      sample: first.map(({ cells }) => cells.map((cell) => cell.slice(0, 200))),
    });
  });

  /** The segment that people join, for who may see it. */
  async function segmentOf(user: User, settings: ImportSettings | null) {
    const id = settings?.segmentId;
    if (!id || !user.may('segments.view') || (await findClosed(db, user, rules)).has(id)) {
      return null;
    }
    const segment = await db
      .selectFrom('segments')
      .select(['id', 'name'])
      .where('id', '=', id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    return segment ?? null;
  }

  /** Looks what would happen, and changes nothing. With `background` it imports without looking. */
  router.post('/:id/check', importer, async ({ user, params, body }, response) => {
    const { id } = Id.parse(params);
    const { background, ...settings } = Begin.parse(body);
    checkColumns(settings, await readFields(db), user);
    if (settings.segmentId) {
      await segmentToFill(db, user, rules, settings.segmentId);
    }
    await change(user, id, ['ready', 'checked', 'stopped'], async (transaction, one) => {
      if (settings.columns.length !== one.columns) {
        throw fail(400, 'This is about other columns.', 'import-columns');
      }
      const round = await beginRound(transaction, one, settings, firstPlace(one));
      return {
        ...{ ...round, background: round.total > fewRows },
        ...{ settings: JSON.stringify(settings), problem: null },
        // What an earlier part did stays in the result.
        ...(background ? running(one) : { status: 'checking', checked: JSON.stringify(nothing) }),
      };
    });
    await work.doFew(id);
    response.json({ id });
  });

  router.post('/:id/start', importer, async ({ user, params }, response) => {
    const { id } = Id.parse(params);
    await change(user, id, ['checked', 'stopped'], async (transaction, one) => {
      const { settings, result, status } = one;
      // It stopped while it was still checking.
      if (!settings || (status === 'stopped' && !result)) {
        throw notNow();
      }
      const round = await beginRound(transaction, one, settings, firstPlace(one));
      const background = round.total > fewRows;
      return { ...round, background, problem: null, ...running(one) };
    });
    await work.doFew(id);
    response.json({ id });
  });

  const running = (one: SavedImport) => ({
    ...{ status: 'running', result: JSON.stringify(one.result ?? nothing), finishedAt: null },
    startedAt: one.startedAt ?? new Date(),
  });

  router.post('/:id/stop', importer, async ({ user, params }, response) => {
    const { id } = Id.parse(params);
    await change(user, id, ['checking', 'running'], async (_, one) => stopped(one, null, user.id));
    response.json({ id });
  });

  /** Forgets the file that waits. What was imported stays in the list, until someone deletes that. */
  router.delete('/:id', importer, async ({ user, params }, response) => {
    const { id } = Id.parse(params);
    await db.transaction().execute(async (transaction) => {
      const one = await find(transaction, user, id);
      if (!one) {
        throw noImport();
      }
      if (one.status === 'done') {
        await transaction.deleteFrom('contactImports').where('id', '=', id).execute();
      } else if (one.status === 'checking' || one.status === 'running') {
        throw notNow();
      } else {
        await finish(transaction, one);
      }
    });
    await tryRemoveDeletedFiles(db);
    response.json({ id });
  });

  router.get('/:id/skipped', importer, async ({ user, params, query }, response) => {
    const { id } = Id.parse(params);
    const { after } = After.parse(query);
    const one = await db
      .selectFrom('contactImports')
      .select('userId')
      .where('id', '=', id)
      .executeTakeFirst();
    if (!one) {
      throw noImport();
    }
    // The rows can be about people that someone with a smaller role does not see.
    const maySeePeople = isOwn(user, one) || user.permissions['contacts.view'] === 'all';
    const fields = await readFields(db);
    const maySeeValue = (name: string) =>
      maySeePeople &&
      (isMain(name) ||
        maySeeSensitive(user) ||
        fields.some((field) => field.name === name && !field.sensitive));
    const rows = await db
      .selectFrom('contactImportSkipped as row')
      // It can be merged since.
      .leftJoin('mergedContacts as merged', 'merged.oldId', 'row.contactId')
      .leftJoin('contacts', (join) =>
        join
          .on('contacts.id', '=', sql`coalesce(merged.contact_id, row.contact_id)`)
          .on(user.reach('contacts.view', 'contacts.ownerId')),
      )
      .select(['row.number', 'row.who', 'row.problem', 'row.field', 'row.value'])
      .select('contacts.id as contactId')
      .where('row.importId', '=', id)
      .where('row.number', '>', after)
      .orderBy('row.number')
      .limit(pageSize + 1)
      .execute();
    response.json({
      rows: rows.slice(0, pageSize).map(({ who, value, ...row }) => ({
        ...row,
        who: maySeePeople ? who : null,
        value: row.field && maySeeValue(row.field) ? value : null,
      })),
      more: rows.length > pageSize,
    });
  });

  /** The possible duplicates that it caused, with what happened with them since. */
  router.get('/:id/duplicates', importer, async ({ user, params, query }, response) => {
    const { id } = Id.parse(params);
    const { skip } = Skip.parse(query);
    const one = await db
      .selectFrom('contactImports')
      .select('id')
      .where('id', '=', id)
      .executeTakeFirst();
    if (!one) {
      throw noImport();
    }
    const custom = await readFields(db);
    const rules = await db.selectFrom('duplicateRules').select(['id', 'fields']).execute();
    const hidden = hiddenReasons(custom, rules, user);
    const may = (key: string, contact: string) => user.reach(key, `${contact}.ownerId`);
    const about = (contact: string) => sql`
      case when ${sql.ref(`${contact}.id`)} is not null then json_build_object(
        'id', ${sql.ref(`${contact}.id`)},
        'firstName', ${sql.ref(`${contact}.firstName`)},
        'lastName', ${sql.ref(`${contact}.lastName`)},
        'email', ${sql.ref(`${contact}.email`)},
        'externalId', ${sql.ref(`${contact}.externalId`)}
      ) end`;
    const { rows } = await sql<{
      number: number;
      one: PairedContact | null;
      other: PairedContact | null;
      state: PairState;
      mayMerge: boolean;
      reasons: string[];
    }>`
      with pairs as (
        select number, found.contact_id, found.other_id, found.reasons,
          coalesce(old_one.contact_id, found.contact_id) as one_id,
          coalesce(old_other.contact_id, found.other_id) as current_other_id
        from contact_import_duplicates found
        left join merged_contacts old_one on old_one.old_id = found.contact_id
        left join merged_contacts old_other on old_other.old_id = found.other_id
        where import_id = ${id}
      )
      select number, ${about('one')} as one, ${about('other')} as other,
        case
          when one.id is null or other.id is null then 'deleted'
          when one.id = other.id then 'merged'
          when now_found.different then 'different'
          when now_found.contact_id is null then 'changed'
          else 'open'
        end as state,
        coalesce(
          one.id <> other.id
            and ${may('contacts.edit', 'one')} and ${may('contacts.edit', 'other')}
            and ${may('contacts.delete', 'one')} and ${may('contacts.delete', 'other')},
          false
        ) as may_merge,
        coalesce(nullif(now_found.reasons, '{}'), pairs.reasons) as reasons
      from pairs
      left join contacts one on one.id = one_id
      left join contacts other on other.id = current_other_id
      left join possible_duplicates now_found
        on now_found.contact_id = least(one_id, current_other_id)
        and now_found.other_id = greatest(one_id, current_other_id)
      -- As in the list of possible duplicates: only who may see both knows that they look the same.
      where (one.id is null or ${may('contacts.view', 'one')})
        and (other.id is null or ${may('contacts.view', 'other')})
        and not coalesce(nullif(now_found.reasons, '{}'), pairs.reasons) <@ ${hidden}::text[]
      order by number, pairs.contact_id, pairs.other_id
      limit ${pageSize + 1} offset ${skip}`.execute(db);
    response.json({
      pairs: rows.slice(0, pageSize).map(({ one, other, reasons, ...pair }) => ({
        ...pair,
        contacts: [one, other],
        // Nobody can say any more whether this person could see the one that is gone.
        reasons:
          pair.state === 'deleted'
            ? []
            : reasons
                .filter((reason) => !hidden.includes(reason))
                .flatMap((reason) => explain(reason, rules)),
      })),
      more: rows.length > pageSize,
    });
  });

  type One = NonNullable<Awaited<ReturnType<typeof find>>>;
  const find = (transaction: Kysely<Database>, user: User, id: string) =>
    transaction
      .selectFrom('contactImports')
      .selectAll()
      .where('id', '=', id)
      .$if(!user.admin, (query) => query.where('userId', '=', user.id))
      .forUpdate()
      .executeTakeFirst();

  /** Goes on to another status, if it still has one of these. */
  const change = (
    user: User,
    id: string,
    from: ImportStatus[],
    next: (transaction: Kysely<Database>, one: One) => Promise<object>,
  ) =>
    db.transaction().execute(async (transaction) => {
      const one = await find(transaction, user, id);
      if (!one) {
        throw noImport();
      }
      if (!from.includes(one.status)) {
        throw notNow();
      }
      const changes = await next(transaction, one);
      await transaction
        .updateTable('contactImports')
        .set({ ...changes, workedAt: new Date() })
        .where('id', '=', id)
        .execute();
    });

  return router;
}

/** The newest imports, for in a list. */
export async function listImports(db: Kysely<Database>, limit: number, offset = 0) {
  const imports = await db
    .selectFrom('contactImports')
    .select(['id', 'name', 'userName', 'status', 'problem', 'result', 'lines', 'total', 'done'])
    .select(['createdAt', 'finishedAt', 'settings', 'workedAt'])
    .orderBy('id', 'desc')
    .limit(limit)
    .offset(offset)
    .execute();
  const isBusy = await isRunning(db, 'import:run');
  return imports.map(({ settings, workedAt, ...one }) => ({
    ...{ ...one, lines: linesOf(one, settings) },
    waiting: !isBusy && isUnfinished({ ...one, workedAt }),
  }));
}

const isOwn = (user: User, { userId }: { userId: string | null }) =>
  user.admin || userId === user.id;

/** Whether it is something for the command. A few rows are being done right now, unless that went wrong. */
const isUnfinished = (one: Pick<SavedImport, 'status' | 'total' | 'workedAt'>) =>
  (one.status === 'checking' || one.status === 'running') &&
  (one.total > fewRows || Date.now() - one.workedAt.getTime() > 10_000);

/** How many rows a file has, without the one with the titles. */
export const linesOf = ({ lines }: { lines: number }, settings: ImportSettings | null) =>
  lines - (settings?.titles ? 1 : 0);

function nameOf(given: string) {
  return given.replaceAll('\0', '').trim().slice(0, 200).toWellFormed() || 'import.csv';
}

export const noImport = () => fail(404, 'This import does not exist.', 'no-import');
const notNow = () => fail(409, 'This import is not at that step any more.', 'import-changed');
