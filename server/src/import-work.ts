import { randomUUID, createHash } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';

import { sql, type Kysely, type Selectable } from 'kysely';

import { emails } from '@vocator/emails';
import type { Database, User } from '@vocator/plugin-kit/server';

import { record } from './activity.ts';
import { maySeeSensitive, type ContactField, type FieldTypes } from './contact-fields.ts';
import { lockFields, mainFields } from './contacts.ts';
import type { CsvRow } from './csv.ts';
import {
  checkChanged,
  lockDuplicates,
  readRules,
  type PluginWays,
  type Rules,
} from './duplicates.ts';
import { fail } from './errors.ts';
import { tryRemoveDeletedFiles } from './files.ts';
import { readNext } from './import-files.ts';
import { readCell, readForField, readSince } from './import-values.ts';
import type { ImportCounts, ImportSettings } from './imports.ts';
import type { Mail } from './mail.ts';
import { createUser, notAllowed } from './permissions.ts';
import type { PluginRules } from './rule-query.ts';
import { decide, readDetails, saveContact, type Decision } from './save-contact.ts';
import { findForAll, saveContacts, type Person } from './save-contacts.ts';
import { addToSegment, segmentToFill } from './segment-import.ts';
import { sure } from './sure.ts';
import { setContactable } from './unsubscribing.ts';

/** How long a file waits for someone, and how long the list of skipped rows stays. */
export const hoursToFinish = 24;
export const daysToSee = 90;
/** More of them would keep others who save a contact waiting for too long. */
const rowsAtOnce = 300;
/** After this many times in a row that a part goes wrong, someone has to look. */
const mostFailures = 5;

export const nothing: ImportCounts = {
  ...{ added: 0, updated: 0, same: 0, skipped: 0, duplicates: 0, reasons: [] },
};

/** The column with the ID that a contact has in Vocator. It only says who is meant. */
export const idColumn = 'vocatorId';
/** Who gets no marketing, or nothing at all. They have `Reason` columns next to them. */
const stopKinds = ['unsubscribed', 'blocked'] as const;
const stopColumns = stopKinds.flatMap((name) => [name, `${name}Reason`]);
export const isMain = (name: string) => [idColumn, ...mainFields, ...stopColumns].includes(name);

/** The name of a field in a problem, as it is in the settings. */
const columnOf = (field: string) => (isMain(field) ? field : `field:${field}`);

export type SavedImport = Selectable<Database['contactImports']>;

interface Tools {
  fieldTypes: FieldTypes;
  ways: PluginWays;
  rules: PluginRules;
  /** When this time of working began. The time before that does not count for the speed. */
  since?: number;
}

/** Refuses columns that this person cannot fill in, or that say nothing about who someone is. */
export function checkColumns(
  { columns, mode }: Pick<ImportSettings, 'columns' | 'mode'>,
  fields: ContactField[],
  user: User,
) {
  const used = columns.filter((name) => name !== null);
  if (new Set(used).size < used.length) {
    throw fail(400, 'Two columns go to the same field.', 'import-same-field');
  }
  for (const name of used) {
    if (isMain(name)) {
      continue;
    }
    const field = fields.find((field) => `field:${field.name}` === name);
    if (!field) {
      throw fail(400, `There is no field "${name}".`, 'import-field-gone');
    }
    if (field.sensitive && !maySeeSensitive(user)) {
      throw notAllowed();
    }
  }
  // People without a Vocator ID can still be found, or skipped with a reason.
  const isKnown = ['email', 'externalId', ...(mode === 'both' ? [idColumn] : [])].some((name) =>
    used.includes(name),
  );
  if (!used.length || (mode !== 'update' && !isKnown)) {
    throw fail(400, 'Choose the column with the email address or external ID.', 'import-no-person');
  }
}

/** What to save when a round begins. A check changes nothing, so it can begin again. */
export async function beginRound(
  db: Kysely<Database>,
  one: SavedImport,
  settings: ImportSettings,
  first: { position: number; row: number },
) {
  let from = first;
  if (one.importedPosition !== null) {
    from = { position: Number(one.importedPosition), row: sure(one.importedRow) };
  } else if (settings.titles) {
    const [titles] = await readNext(one, first, 1);
    from = sure(titles).next;
  }
  return {
    ...{ done: 0, position: from.position, row: from.row, round: randomUUID(), failures: 0 },
    total: Math.max(0, one.lines - (settings.titles ? 1 : 0) - one.importedLines),
  };
}

/** At most this many rows are done during the request, so nobody waits for the command `import:run`. */
export const fewRows = 500;

/** The work on imports, in the server for a few rows and in the command `import:run` for the rest. */
export function createImportWork(
  db: Kysely<Database>,
  { mail, publicUrl, ...tools }: Tools & { mail: Mail; publicUrl: string },
) {
  const tell = () => tellAboutImports(db, { mail, publicUrl });
  return {
    /** Does all of this import, when that is little. Otherwise it waits. */
    async doFew(id: string) {
      const { rows } = await sql<{ few: boolean }>`
        select total <= ${fewRows} and
          (select count(*) from (select from contacts_to_check limit ${fewRows + 1}) one) <= ${fewRows}
          as few
        from contact_imports where id = ${id}`.execute(db);
      if (!rows[0]?.few) {
        // Nobody waits for it any more, so they hear when it is done.
        await db
          .updateTable('contactImports')
          .set({ background: true })
          .where('id', '=', id)
          .where('status', 'in', ['checking', 'running'])
          .execute();
        return;
      }
      const since = Date.now();
      while (await importSome(db, { ...tools, since }, id)) {
        // The condition does the work.
      }
    },
    /** Does everything that waits, until `signal`. Gives whether nothing went wrong. */
    async run(signal: AbortSignal, log: Pick<Console, 'log' | 'error'>) {
      const since = Date.now();
      let good = true;
      let some = false;
      // Someone did not hear about it yet when an earlier time was interrupted.
      await tell();
      while (!signal.aborted) {
        await checkAllChanged(db, tools.ways);
        const part = await importSome(db, { ...tools, since });
        if (!part) {
          break;
        }
        some = true;
        // With some rest, because the same can go wrong again. Otherwise others can save a contact.
        await wait(part.failed ? 1000 : 10);
        const one = await db
          .selectFrom('contactImports')
          .select(['name', 'status', 'problem', 'checked', 'result'])
          .where('id', '=', part.id)
          .executeTakeFirst();
        if (!one || one.status === 'checking' || one.status === 'running') {
          continue;
        }
        const { added, updated, skipped } = sure(one.result ?? one.checked);
        const counts = `${added} new, ${updated} updated, ${skipped} skipped`;
        if (one.problem) {
          good = false;
          log.error(`${one.name}: stopped (${one.problem}). Until then: ${counts}`);
        } else if (one.status === 'done') {
          log.log(`${one.name}: ${counts}`);
        } else {
          log.log(`${one.name}: checked, and nothing changed yet`);
        }
        await tell();
      }
      if (signal.aborted) {
        log.log('Stopped. The next time goes on from here.');
      } else if (!some) {
        log.log('No import was waiting.');
      }
      return good;
    },
  };
}

export type ImportWork = ReturnType<typeof createImportWork>;

/** In parts, because a plugin or a rule can have changed very many. */
async function checkAllChanged(db: Kysely<Database>, ways: PluginWays) {
  const check = () =>
    db.transaction().execute(async (transaction) => {
      await lockDuplicates(transaction);
      return checkChanged(transaction, ways);
    });
  while (await check()) {
    // The condition does the work.
  }
}

/**
 * Does a part of an import that waits: looks at some rows, or saves them. Gives which import that was,
 * or nothing when no import waits. Every part is saved as a whole, together with where the next one
 * begins. So after an interruption it goes on where it was, and never does a row twice.
 */
export async function importSome(db: Kysely<Database>, tools: Tools, only?: string) {
  let id: string | undefined;
  try {
    const part = await db.transaction().execute(async (transaction) => {
      const one = await transaction
        .selectFrom('contactImports')
        .selectAll()
        .where('status', 'in', ['checking', 'running'])
        .$if(only !== undefined, (query) => query.where('id', '=', sure(only)))
        // The one that waited longest, so a small import does not wait for a large one.
        .orderBy('workedAt')
        .limit(1)
        .forUpdate()
        .skipLocked()
        .executeTakeFirst();
      if (!one) {
        return;
      }
      id = one.id;
      await doPart(transaction, one, tools);
      return { id, failed: false };
    });
    await tryRemoveDeletedFiles(db);
    return part;
  } catch (error) {
    if (!id) {
      throw error;
    }
    console.error('A part of an import failed.', error);
    await countFailure(db, id);
    return { id, failed: true };
  }
}

async function countFailure(db: Kysely<Database>, id: string) {
  await db.transaction().execute(async (transaction) => {
    const one = await transaction
      .selectFrom('contactImports')
      .selectAll()
      .where('id', '=', id)
      .where('status', 'in', ['checking', 'running'])
      .forUpdate()
      .executeTakeFirst();
    if (!one) {
      return;
    }
    const failures = one.failures + 1;
    const isEnd = failures >= mostFailures;
    await transaction
      .updateTable('contactImports')
      .set({
        ...{ failures, workedAt: new Date() },
        ...(isEnd && stopped(one, 'import-failed')),
      })
      .where('id', '=', id)
      .execute();
  });
}

/** What to save when an import stops. Without a problem, someone did it. */
export const stopped = (one: SavedImport, problem: string | null, by?: string) => ({
  // Nothing was imported yet, so there is only something to choose again.
  status: one.result ? ('stopped' as const) : ('ready' as const),
  ...{ problem, ...(one.result && ending(one, by)) },
});

/** Who started it hears about it, unless they did it themselves. */
const ending = (one: SavedImport, by?: string) => ({
  finishedAt: new Date(),
  seen: by === one.userId,
  // They saw what a few rows did right away.
  told: by === one.userId || !one.background,
});

/** Checks or saves the next rows of an import, and keeps how far it is. */
async function doPart(db: Kysely<Database>, one: SavedImport, tools: Tools) {
  const { id, name, settings } = one;
  const isReal = one.status === 'running';
  // Not the time that it waited.
  const begun = Math.max(one.workedAt.getTime(), tools.since ?? Date.now());
  const set = (changes: object) =>
    db
      .updateTable('contactImports')
      .set({ ...changes, workedAt: new Date() })
      .where('id', '=', id)
      .execute();

  // Their role can be another one since they started it.
  const user = await readUser(db, one.userId);
  if (isReal) {
    await lockDuplicates(db);
    await lockFields(db);
    while (await checkChanged(db, tools.ways)) {
      // The condition does the work.
    }
    // What others changed just before is not because of this import.
    await sql`
      update possible_duplicates set found_at = found_at - interval '1 microsecond'
      where found_at = now() and not different`.execute(db);
  }
  const known = await readRules(db, tools.ways);
  const { fields } = known;
  let segment;
  try {
    if (!user?.may('contacts.edit')) {
      throw notAllowed();
    }
    checkColumns(sure(settings), fields, user);
    const { segmentId } = sure(settings);
    if (segmentId) {
      segment = await segmentToFill(db, user, tools.rules, segmentId, isReal);
    }
  } catch (error) {
    const { code = 'import-failed' } = error as { code?: string };
    await set(stopped(one, code === 'not-allowed' ? 'import-no-access' : code));
    return;
  }

  const choices = sure(settings);
  const from = { position: Number(one.position), row: one.row };
  const rows = await readNext(one, from, rowsAtOnce);
  const given = {
    ...{ ...tools, known, from: { user: sure(user), id, name } },
    only: choices.mode === 'both' ? undefined : choices.mode,
  };
  const repeats =
    !isReal || choices.columns.includes(idColumn)
      ? await findRepeats(db, sure(one.round), rows, choices)
      : new Set<number>();
  const outcomes = new Map<number, Outcome>();
  const people: Row[] = [];
  const stopping = new Map<number, Stop[]>();
  for (const { number, cells } of rows) {
    const { vocatorId: contactId, ...details } = detailsOf(cells, choices, fields);
    const wanted = stopsOf(cells, choices);
    if ('unclear' in wanted) {
      outcomes.set(number, { status: 'refused', problem: 'import-since', field: wanted.unclear });
      continue;
    }
    if (contactId && repeats.has(number)) {
      outcomes.set(number, { status: 'refused', problem: 'import-id-twice', field: idColumn });
      continue;
    }
    if (wanted.stops.length) {
      stopping.set(number, wanted.stops);
    }
    people.push({ number, contactId, details, ready: readDetails(details, given, known) });
  }
  const found = isReal
    ? await saveRows(db, people, given)
    : await lookAt(db, people, given, repeats);
  for (const [index, { number }] of people.entries()) {
    outcomes.set(number, sure(found[index]));
  }
  await stopThem(db, outcomes, stopping, isReal && { userId: sure(user).id, import: { id, name } });

  const counts = structuredClone((isReal ? one.result : one.checked) ?? nothing);
  const skipped: Skipped[] = [];
  /** The last row about each contact. */
  const rowOf = new Map<string, number>();
  const imported = new Set<string>();
  for (const { number, cells } of rows) {
    const {
      status,
      id: about,
      problem,
      field,
      isSame,
      contactId,
      duplicates,
    } = sure(outcomes.get(number));
    if (about) {
      rowOf.set(about, number);
    }
    if (duplicates && !isSame) {
      counts.duplicates += duplicates;
    }
    if (status !== 'refused') {
      counts[isSame ? 'same' : status]++;
      if (about) {
        imported.add(about);
      }
      continue;
    }
    counts.skipped++;
    let reason = counts.reasons.find(
      (one) => one.problem === problem && one.field === (field ?? null),
    );
    if (!reason) {
      reason = { problem: sure(problem), field: field ?? null, count: 0, rows: [] };
      counts.reasons.push(reason);
    }
    if (++reason.count <= 5) {
      reason.rows.push(number);
    }
    const cellOf = (name: string) =>
      readCell(cells[choices.columns.indexOf(name)]).slice(0, 200).toWellFormed();
    const name = [cellOf('firstName'), cellOf('lastName')].filter(Boolean).join(' ');
    skipped.push({
      ...{ number, problem: sure(problem), field: field ?? null },
      // Enough to know who it is about.
      who: name || cellOf('email') || cellOf('externalId') || cellOf(idColumn),
      value: field ? cellOf(columnOf(field)) : null,
      contactId: contactId ?? null,
    });
  }

  if (isReal) {
    while (await checkChanged(db, tools.ways, rowsAtOnce)) {
      // The condition does the work.
    }
    counts.duplicates += await keepDuplicates(db, id, rowOf);
    await keepSkipped(db, id, skipped);
    if (segment) {
      const joined = await addToSegment(db, [...imported], {
        ...{ segment, plugins: tools.rules, userId: sure(user).id, import: { id, name } },
        since: sure(one.startedAt),
      });
      counts.joined = (counts.joined ?? 0) + joined;
    }
  }
  const next = rows.at(-1)?.next ?? from;
  const done = one.done + rows.length;
  const isLast = !rows.length || next.position >= Number(one.stored);
  const workedMs = Number(one.workedMs) + (isReal ? Date.now() - begun : 0);
  const result = JSON.stringify(counts);
  await set({
    ...{ done, position: next.position, row: next.row, failures: 0, workedMs },
    ...(isReal
      ? {
          ...{ result, importedPosition: next.position, importedRow: next.row },
          importedLines: one.importedLines + rows.length,
        }
      : { checked: result }),
  });
  if (!isLast) {
    return;
  }
  if (isReal) {
    await finish(db, { ...one, result: counts, workedMs: String(workedMs) });
  } else {
    await set({ status: 'checked' });
  }
}

type Skipped = Omit<Selectable<Database['contactImportSkipped']>, 'importId'>;

const keepSkipped = async (db: Kysely<Database>, importId: string, skipped: Skipped[]) => {
  if (!skipped.length) {
    return;
  }
  await db
    .insertInto('contactImportSkipped')
    .values(skipped.map((row) => ({ ...row, importId })))
    .execute();
};

/** Remembers which possible duplicates this part of an import caused, and says how many. */
async function keepDuplicates(db: Kysely<Database>, importId: string, rowOf: Map<string, number>) {
  if (!rowOf.size) {
    return 0;
  }
  const { numAffectedRows = 0n } = await sql`
    with about as (
      select * from unnest(${[...rowOf.keys()]}::uuid[], ${[...rowOf.values()]}::int[]) given(id, number)
    )
    insert into contact_import_duplicates (import_id, contact_id, other_id, number, reasons)
    select ${importId}::uuid, contact_id, other_id, greatest(one.number, other.number), reasons
    from possible_duplicates
    left join about one on one.id = contact_id
    left join about other on other.id = other_id
    where found_at = now() and not different and (one.id is not null or other.id is not null)
    on conflict do nothing`.execute(db);
  return Number(numAffectedRows);
}

/** Ends an import. PostgreSQL then writes down that its file can go, see files.ts. One that did nothing does not stay in the list. */
export async function finish(db: Kysely<Database>, one: SavedImport, by?: string) {
  const { id, userId, result } = one;
  if (!result) {
    await db.deleteFrom('contactImports').where('id', '=', id).execute();
    return;
  }
  await db
    .updateTable('contactImports')
    .set({
      ...{ status: 'done', problem: null, checked: null, round: null },
      // One that was stopped ended then.
      ...(one.status === 'running' && ending(one, by)),
    })
    .where('id', '=', id)
    .execute();
  // Without the name of the file, because this log has nothing about people.
  const contacts = result.added + result.updated;
  if (!contacts) {
    return;
  }
  await record(db, {
    kind: 'contact.imported',
    userId: userId ?? undefined,
    details: { contacts },
  });
}

interface Outcome {
  status: 'added' | 'updated' | 'refused';
  /** The contact, when it is saved. */
  id?: string;
  problem?: string;
  field?: string;
  isSame?: boolean;
  duplicates?: number;
  /** The one that is there already, or that is in the way. */
  contactId?: string;
}

type Given = Parameters<typeof saveContact>[2] &
  Parameters<typeof saveContacts>[2] & { known: Rules };
interface Row extends Person {
  number: number;
  details: Omit<ReturnType<typeof detailsOf>, 'vocatorId'>;
}

function outcomeOf(decision: Decision): Outcome {
  if (decision.status === 'added') {
    return { status: 'added', id: decision.details.id };
  }
  if (decision.status === 'updated') {
    const { isSame, contact } = decision;
    return { status: 'updated', id: contact.id, isSame };
  }
  const { problem, field, id, others = [], candidates = [] } = decision;
  const contactId = others[0] ?? (candidates.length === 1 ? candidates[0] : undefined) ?? id;
  return { status: 'refused', problem, field, contactId, ...(others.length && { id }) };
}

/** Saves all rows together. When that fails, one of them is wrong, and the others still count. */
async function saveRows(db: Kysely<Database>, people: Row[], given: Given): Promise<Outcome[]> {
  await sql`savepoint all_rows`.execute(db);
  try {
    const decisions = await saveContacts(db, people, given);
    await sql`release savepoint all_rows`.execute(db);
    return decisions.map(outcomeOf);
  } catch (error) {
    await sql`rollback to savepoint all_rows`.execute(db);
    console.error('Could not import some rows together, so they go one by one.', error);
  }
  const outcomes: Outcome[] = [];
  for (const { details, contactId } of people) {
    await sql`savepoint one_row`.execute(db);
    try {
      outcomes.push(await saveContact(db, details, { ...given, contactId }));
      await sql`release savepoint one_row`.execute(db);
    } catch (error) {
      await sql`rollback to savepoint one_row`.execute(db);
      console.error('Could not import a row.', error);
      outcomes.push({ status: 'refused', problem: 'import-failed' });
    }
  }
  return outcomes;
}

async function lookAt(
  db: Kysely<Database>,
  people: Row[],
  given: Given,
  repeats: Set<number>,
): Promise<Outcome[]> {
  const { known, only, from } = given;
  const { finder } = await findForAll(db, people, known, from.user, false);
  const outcomes: Outcome[] = [];
  for (const { number, ready, contactId } of people) {
    const decision = await decide(finder, ready, { from, only, contactId }, known);
    const outcome = outcomeOf(decision);
    outcome.duplicates =
      (decision.status === 'refused' ? decision.others : decision.candidates)?.length ?? 0;
    // Someone who is in the file twice is there already by the second time.
    if (decision.status === 'added' && repeats.has(number)) {
      outcomes.push(
        only === 'add'
          ? { status: 'refused', problem: 'import-there-already' }
          : { status: 'updated' },
      );
    } else {
      outcomes.push(outcome);
    }
  }
  return outcomes;
}

/** What the row says about someone. An empty cell is left out, so it never erases anything. */
export function detailsOf(
  cells: string[],
  { columns, dates, tags }: ImportSettings,
  fields: ContactField[],
) {
  const main: Record<string, string> = {};
  const custom: Record<string, ReturnType<typeof readForField>> = {};
  for (const [index, name] of columns.entries()) {
    const text = readCell(cells[index]);
    if (!name || !text || stopColumns.includes(name)) {
      continue;
    }
    const field = fields.find((field) => `field:${field.name}` === name);
    if (field) {
      custom[field.name] = readForField(field, text, dates);
    } else {
      main[name] = text;
    }
  }
  const { [idColumn]: vocatorId, ...rest } = main;
  return { ...rest, vocatorId, fields: custom, addTags: tags };
}

interface Stop {
  way: (typeof stopKinds)[number];
  since?: Date;
  reason?: string;
}

/** Who unsubscribed or is blocked, says the row. A no changes nothing, so it never undoes one. */
function stopsOf(
  cells: string[],
  { columns, dates }: ImportSettings,
): { stops: Stop[] } | { unclear: string } {
  const stops: Stop[] = [];
  for (const way of stopKinds) {
    const cellOf = (name: string) => readCell(cells[columns.indexOf(name)]);
    const [text, reason] = [cellOf(way), cellOf(`${way}Reason`).slice(0, 500).toWellFormed()];
    // Only someone who did it has a reason.
    const since = text ? readSince(text, dates) : reason !== '';
    if (since === undefined) {
      return { unclear: way };
    }
    if (since) {
      stops.push({ way, reason, ...(since instanceof Date && { since }) });
    }
  }
  return { stops };
}

/** Does it for everyone in this part, or only looks who it is new for. */
async function stopThem(
  db: Kysely<Database>,
  outcomes: Map<number, Outcome>,
  stopping: Map<number, Stop[]>,
  real: false | { userId: string; import: { id: string; name: string } },
) {
  for (const [number, wanted] of stopping) {
    const outcome = sure(outcomes.get(number));
    if (outcome.status === 'refused' || !outcome.id) {
      continue;
    }
    for (const { way, since, reason } of wanted) {
      const isNew = real
        ? await setContactable(db, outcome.id, way, {
            ...{ since, reason, userId: real.userId, details: { import: real.import } },
          })
        : outcome.isSame && !(await hasStopped(db, outcome.id, way));
      if (isNew) {
        outcome.isSame = false;
      }
    }
  }
}

const hasStopped = async (db: Kysely<Database>, id: string, way: Stop['way']) =>
  Boolean(
    await db
      .selectFrom('contacts')
      .select('id')
      .where('id', '=', id)
      .where(`${way}At`, 'is not', null)
      .executeTakeFirst(),
  );

/** The numbers of the rows about someone who is higher in the file too. */
async function findRepeats(
  db: Kysely<Database>,
  round: string,
  rows: CsvRow[],
  { columns }: ImportSettings,
) {
  const cellOf = (cells: string[], name: string) => readCell(cells[columns.indexOf(name)]);
  const ids = rows.map(({ cells }) => cellOf(cells, idColumn).toLowerCase());
  // The ID of a contact that was merged means the one that stayed.
  const { rows: merged } = await sql<{ oldId: string; contactId: string }>`
    select old_id, contact_id from merged_contacts
    where old_id::text = any(${ids.filter(Boolean)}::text[])`.execute(db);
  const now = new Map(merged.map(({ oldId, contactId }) => [oldId, contactId]));
  const first = new Map<string, number>();
  const repeats = new Set<number>();
  for (const [index, { number, cells }] of rows.entries()) {
    const [id, externalId] = [sure(ids[index]), cellOf(cells, 'externalId')];
    const email = cellOf(cells, 'email').toLowerCase();
    const person = id
      ? `id ${now.get(id) ?? id}`
      : externalId
        ? `external ${externalId}`
        : email && `email ${email}`;
    if (!person) {
      continue;
    }
    // Only a hash, so it says nothing about anyone and takes little room.
    const hash = createHash('md5').update(person).digest('hex');
    if (first.has(hash)) {
      repeats.add(number);
    } else {
      first.set(hash, number);
    }
  }
  if (!first.size) {
    return repeats;
  }
  const { rows: added } = await sql<{ person: string }>`
    insert into contact_import_seen (round, person)
    select ${round}::uuid, person from unnest(${[...first.keys()]}::uuid[]) person
    on conflict do nothing returning person`.execute(db);
  const isNew = new Set(added.map(({ person }) => person.replaceAll('-', '')));
  for (const [hash, number] of first) {
    if (!isNew.has(hash)) {
      repeats.add(number);
    }
  }
  return repeats;
}

async function readUser(db: Kysely<Database>, id: string | null) {
  if (!id) {
    return;
  }
  const user = await db
    .selectFrom('users')
    .innerJoin('roles', 'roles.id', 'users.roleId')
    .select(['users.id', 'users.name', 'users.email', 'users.roleId'])
    .select(['roles.name as role', 'roles.admin', 'roles.permissions'])
    .where('users.id', '=', id)
    .where('users.active', '=', true)
    .executeTakeFirst();
  return user && createUser(user);
}

/** Sends an email about the imports that ended while nobody was looking, each once. */
export async function tellAboutImports(
  db: Kysely<Database>,
  { mail, publicUrl }: { mail: Mail; publicUrl: string },
) {
  const ended = await db
    .updateTable('contactImports')
    .set({ told: true })
    .where('told', '=', false)
    .where('status', 'in', ['done', 'stopped'])
    .returning(['id', 'name', 'status', 'result', 'userId', 'language'])
    .execute();
  if (!ended.length || !(await mail.canSend())) {
    return;
  }
  for (const { id, name: file, status, result, userId, language } of ended) {
    try {
      const user = await readUser(db, userId);
      if (!user) {
        continue;
      }
      const link = `${publicUrl}/auth/contacts/import/${id}`;
      const about = {
        name: user.name,
        file,
        isDone: status === 'done',
        counts: sure(result),
        link,
      };
      await mail.send({ to: user.email, ...(await emails(language).importEnd(about)) });
    } catch (error) {
      console.error('Could not send an email about an import.', error);
    }
  }
}

/** The rows of a plugin that still came in when Vocator stopped do not come any more. */
export const forgetReading = (db: Kysely<Database>) =>
  db
    .updateTable('contactImports')
    .set({ problem: 'import-source-failed' })
    .where('status', '=', 'uploading')
    .where('source', 'is not', null)
    .execute();

/** Forgets the files that nobody came back for, and the skipped rows of a while ago. */
export async function forgetOldImports(db: Kysely<Database>) {
  await db.transaction().execute(async (transaction) => {
    const old = await transaction
      .selectFrom('contactImports')
      .selectAll()
      .where('status', 'in', ['uploading', 'ready', 'checked', 'stopped'])
      .where('workedAt', '<', sql<Date>`now() - ${hoursToFinish} * interval '1 hour'`)
      .forUpdate()
      .skipLocked()
      .execute();
    for (const one of old) {
      await finish(transaction, one);
    }
    await sql`
      delete from contact_import_skipped using contact_imports
      where contact_imports.id = import_id and status = 'done'
        and finished_at < now() - ${daysToSee} * interval '1 day'`.execute(transaction);
  });
  await sql`
    delete from contact_import_seen where not exists (
      select from contact_imports where contact_imports.round = contact_import_seen.round
    )`.execute(db);
}
