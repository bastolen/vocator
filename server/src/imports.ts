import type {
  Database,
  ImportSource,
  NewContactDetails,
  PluginContext,
  User,
} from '@vocator/plugin-kit/server'
import express, { Router, type RequestHandler } from 'express'
import { sql, type ColumnType, type Generated, type Kysely } from 'kysely'
import { z } from 'zod'
import { record } from './activity.ts'
import {
  maySeeSensitive,
  readFields,
  type ContactField,
  type FieldTypes,
} from './contact-fields.ts'
import { lockFields, mainFields } from './contacts.ts'
import { notCsv, readCsv, type CsvRow } from './csv.ts'
import { explain, hiddenReasons } from './duplicates-routes.ts'
import {
  checkChanged,
  lockDuplicates,
  readRules,
  type PluginWays,
  type Rules,
} from './duplicates.ts'
import { Words } from './email-content.ts'
import { fail } from './errors.ts'
import { dateOrders, readCell, readForField } from './import-values.ts'
import { createUser, notAllowed } from './permissions.ts'
import { decide, saveContact } from './save-contact.ts'

/**
 * How far an import is. `ready` waits for the columns, and `checked` for a yes. `checking` and
 * `running` are done in the background, and `stopped` can go on where it was.
 */
export type ImportStatus = 'ready' | 'checking' | 'checked' | 'running' | 'stopped' | 'done'

/** What happened with the rows, or what would happen. */
export interface ImportCounts {
  added: number
  updated: number
  /** Everything in the row was there already. */
  same: number
  skipped: number
  /**
   * How many pairs of possible duplicates it caused. A check only knows the pairs with contacts that
   * are there already.
   */
  duplicates: number
  /** Why rows were skipped, with the numbers of the first ones. */
  reasons: { problem: string; field: string | null; count: number; rows: number[] }[]
}

/** What happened with two possible duplicates since. `changed` when they do not look the same any more. */
export type PairState = 'open' | 'merged' | 'different' | 'changed' | 'deleted'
export interface PairedContact {
  id: string
  firstName: string | null
  lastName: string | null
  email: string | null
  externalId: string | null
}

const nothing: ImportCounts = {
  ...{ added: 0, updated: 0, same: 0, skipped: 0, duplicates: 0, reasons: [] },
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
})
export type ImportSettings = z.infer<typeof Settings>

declare module '@vocator/plugin-kit/server' {
  interface Database {
    contactImports: {
      id: Generated<string>
      name: string
      source: string | null
      userId: string | null
      userName: string
      status: Generated<ImportStatus>
      problem: string | null
      columns: number
      settings: ColumnType<ImportSettings | null, never, string>
      total: number
      done: Generated<number>
      position: Generated<number>
      checked: ColumnType<ImportCounts | null, never, string | null>
      result: ColumnType<ImportCounts | null, never, string | null>
      createdAt: Generated<Date>
      workedAt: Generated<Date>
      finishedAt: Date | null
    }
    contactImportRows: {
      importId: string
      number: number
      cells: ColumnType<string[], string, never>
      repeats: Generated<boolean>
      problem: string | null
      field: string | null
    }
    contactImportDuplicates: {
      importId: string
      contactId: string
      otherId: string
      number: number
      reasons: string[]
    }
  }
}

export const importLimits = { bytes: 50 * 1024 * 1024, rows: 1_000_000, columns: 500 }
/** How long rows wait for someone, and how long the ones that were skipped stay. */
const hoursToFinish = 24
export const daysToSee = 7
const samples = 6
const pageSize = 50

const Id = z.object({ id: z.uuid() })
const Source = z.object({ source: z.string().max(200) })
const After = z.object({ after: z.coerce.number().int().min(0).default(0) })
const Skip = z.object({ skip: z.coerce.number().int().min(0).default(0) })

/** The sources of the plugins that run now, by the plugin and its key: `hello:people`. */
export type ImportSources = Map<string, ImportSource & { title: string; permission?: string }>

interface Options {
  db: Kysely<Database>
  allow: PluginContext['allow']
  sources: ImportSources
}

const { bytes: limit } = importLimits
const raw = express.raw({ type: 'text/csv', limit })

/** Only after the permission, so nobody else can send something this large. */
const readFile: RequestHandler = (request, response, next) =>
  raw(request, response, (error?: unknown) => {
    const tooMuch = (error as { status?: number } | undefined)?.status === 413
    next(tooMuch ? fail(413, 'This file is too large.', 'import-too-large') : error)
  })

/**
 * The routes of imports, at `/auth/api/imports`. Everyone who may import sees what happened in all of
 * them. Only who started one, or an administrator, can go on with it or stop it.
 */
export function importsRouter({ db, allow, sources }: Options) {
  const router = Router()
  // It has no contacts in it, only what this person sent.
  const importer = allow('contacts.edit', { reach: false })
  /** A file is in the memory until it is saved, so everyone gets one at a time. */
  const busy = new Set<string>()
  const oneAtATime: RequestHandler = ({ user }, response, next) => {
    if (busy.has(user.id)) throw fail(429, 'Another file of yours is not ready yet.', 'import-busy')
    busy.add(user.id)
    response.once('close', () => busy.delete(user.id))
    next()
  }
  router.get('/', importer, async (_, response) => {
    const imports = await db
      .selectFrom('contactImports')
      .select(['id', 'name', 'userName', 'status', 'result', 'createdAt', 'finishedAt'])
      .orderBy('id', 'desc')
      .limit(pageSize)
      .execute()
    response.json({ imports })
  })

  router.post('/', importer, oneAtATime, readFile, async ({ user, body, headers }, response) => {
    if (!Buffer.isBuffer(body)) throw notCsv()
    const name = nameOf(headers['x-file-name'])
    const id = await keep(db, { name, user, rows: readCsv(body) })
    response.status(201).json({ id })
  })

  /** The rows of a plugin go through the same steps as a file. */
  router.post('/source', importer, oneAtATime, async ({ user, body }, response) => {
    const { source: key } = Source.parse(body)
    const source = sources.get(key)
    if (!source) throw fail(404, 'This source does not exist.', 'no-import-source')
    if (source.permission && !user.may(source.permission)) throw notAllowed()
    let given: Awaited<ReturnType<ImportSource['read']>>
    try {
      given = await source.read({ user })
    } catch (error) {
      console.error(`The import source ${key} failed.`, error)
      throw fail(502, `${source.title} did not answer.`, 'import-source-failed')
    }
    const name = nameOf(given.name ?? source.title)
    const id = await keep(db, { name, user, rows: numbered(given), source: key })
    response.status(201).json({ id })
  })

  router.get('/:id', importer, async ({ user, params }, response) => {
    const { id } = Id.parse(params)
    const found = await db
      .selectFrom('contactImports')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst()
    if (!found) throw noImport()
    const mayChange = isOwn(user, found)
    const first = await db
      .selectFrom('contactImportRows')
      .select(['number', 'cells'])
      .where('importId', '=', id)
      .orderBy('number')
      .limit(samples)
      .execute()
    const { position: _, workedAt: __, ...shown } = found
    response.json({
      ...{ ...shown, mayChange, daysToSee, hoursToFinish },
      /** The first rows, also the one with the titles. */
      sample:
        found.status === 'done' || !mayChange
          ? []
          : first.map(({ cells }) => cells.map((cell) => cell.slice(0, 200))),
    })
  })

  /** Looks what would happen, and changes nothing. */
  router.post('/:id/check', importer, async ({ user, params, body }, response) => {
    const { id } = Id.parse(params)
    const settings = Settings.parse(body)
    checkColumns(settings, await readFields(db), user)
    await change(user, id, ['ready', 'checked', 'stopped'], async (transaction, one) => {
      if (settings.columns.length !== one.columns) {
        throw fail(400, 'This is about other columns.', 'import-columns')
      }
      const titles = settings.titles ? await firstRow(transaction, id) : 0
      const total = await countRows(transaction, id, titles)
      return {
        ...{ status: 'checking', settings: JSON.stringify(settings), problem: null },
        // What an earlier part did stays in the result.
        ...{ done: 0, position: titles, total, checked: JSON.stringify(nothing) },
      }
    })
    response.json({ id })
  })

  router.post('/:id/start', importer, async ({ user, params }, response) => {
    const { id } = Id.parse(params)
    await change(user, id, ['checked', 'stopped'], async (transaction, one) => {
      const { settings, result, status } = one
      // It stopped while it was still checking.
      if (!settings || (status === 'stopped' && !result)) throw notNow()
      return {
        ...{ status: 'running', problem: null, result: JSON.stringify(result ?? nothing) },
        ...(status === 'checked' && {
          done: 0,
          position: settings.titles ? await firstRow(transaction, id) : 0,
        }),
      }
    })
    response.json({ id })
  })

  router.post('/:id/stop', importer, async ({ user, params }, response) => {
    const { id } = Id.parse(params)
    await change(user, id, ['checking', 'running'], async (_, { status }) => ({
      status: status === 'checking' ? 'ready' : 'stopped',
    }))
    response.json({ id })
  })

  /** Forgets the rows that wait. When people were imported already, the import stays in the list. */
  router.delete('/:id', importer, async ({ user, params }, response) => {
    const { id } = Id.parse(params)
    const changed = await db.transaction().execute(async (transaction) => {
      const one = await transaction
        .selectFrom('contactImports')
        .selectAll()
        .where('id', '=', id)
        .where('status', 'in', ['ready', 'checked', 'stopped'])
        .$if(!user.admin, (query) => query.where('userId', '=', user.id))
        .forUpdate()
        .executeTakeFirst()
      if (one) await finish(transaction, one)
      return one
    })
    if (!changed) throw noImport()
    response.json({ id })
  })

  router.get('/:id/skipped', importer, async ({ user, params, query }, response) => {
    const { id } = Id.parse(params)
    const { after } = After.parse(query)
    const one = await db
      .selectFrom('contactImports')
      .select(['settings', 'userId'])
      .where('id', '=', id)
      .executeTakeFirst()
    if (!one) throw noImport()
    // The rows can be about people that someone with a smaller role does not see.
    const maySeePeople = isOwn(user, one) || user.permissions['contacts.view'] === 'all'
    const fields = await readFields(db)
    const maySeeValue = (name: string) =>
      maySeePeople &&
      (isMain(name) ||
        maySeeSensitive(user) ||
        fields.some((field) => field.name === name && !field.sensitive))
    const rows = await db
      .selectFrom('contactImportRows')
      .select(['number', 'cells', 'problem', 'field'])
      .where('importId', '=', id)
      .where('problem', 'is not', null)
      .where('number', '>', after)
      .orderBy('number')
      .limit(pageSize + 1)
      .execute()
    const columns = one.settings?.columns ?? []
    const cellOf = (cells: string[], name: string) => readCell(cells[columns.indexOf(name)])
    response.json({
      rows: rows.slice(0, pageSize).map(({ cells, ...row }) => ({
        ...row,
        /** Enough to know who it is about. */
        who: maySeePeople
          ? [cellOf(cells, 'firstName'), cellOf(cells, 'lastName')].filter(Boolean).join(' ') ||
            cellOf(cells, 'email') ||
            cellOf(cells, 'externalId') ||
            cellOf(cells, idColumn)
          : null,
        /** What was in the column that is wrong. */
        value:
          row.field && maySeeValue(row.field)
            ? cellOf(cells, columnOf(row.field)).slice(0, 200)
            : null,
      })),
      more: rows.length > pageSize,
    })
  })

  /** The possible duplicates that it caused, with what happened with them since. */
  router.get('/:id/duplicates', importer, async ({ user, params, query }, response) => {
    const { id } = Id.parse(params)
    const { skip } = Skip.parse(query)
    const one = await db
      .selectFrom('contactImports')
      .select('id')
      .where('id', '=', id)
      .executeTakeFirst()
    if (!one) throw noImport()
    const custom = await readFields(db)
    const rules = await db.selectFrom('duplicateRules').select(['id', 'fields']).execute()
    const hidden = hiddenReasons(custom, rules, user)
    const may = (key: string, contact: string) => user.reach(key, `${contact}.ownerId`)
    const about = (contact: string) => sql`
      case when ${sql.ref(`${contact}.id`)} is not null then json_build_object(
        'id', ${sql.ref(`${contact}.id`)},
        'firstName', ${sql.ref(`${contact}.firstName`)},
        'lastName', ${sql.ref(`${contact}.lastName`)},
        'email', ${sql.ref(`${contact}.email`)},
        'externalId', ${sql.ref(`${contact}.externalId`)}
      ) end`
    const { rows } = await sql<{
      number: number
      one: PairedContact | null
      other: PairedContact | null
      state: PairState
      mayMerge: boolean
      reasons: string[]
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
      limit ${pageSize + 1} offset ${skip}`.execute(db)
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
    })
  })

  type One = NonNullable<Awaited<ReturnType<typeof find>>>
  const find = (transaction: Kysely<Database>, user: User, id: string) =>
    transaction
      .selectFrom('contactImports')
      .selectAll()
      .where('id', '=', id)
      .$if(!user.admin, (query) => query.where('userId', '=', user.id))
      .forUpdate()
      .executeTakeFirst()

  /** Goes on to another status, if it still has one of these. */
  const change = (
    user: User,
    id: string,
    from: ImportStatus[],
    next: (transaction: Kysely<Database>, one: One) => Promise<object>,
  ) =>
    db.transaction().execute(async (transaction) => {
      const one = await find(transaction, user, id)
      if (!one) throw noImport()
      if (!from.includes(one.status)) throw notNow()
      const changes = await next(transaction, one)
      await transaction
        .updateTable('contactImports')
        .set({ ...changes, workedAt: new Date() })
        .where('id', '=', id)
        .execute()
    })

  return router
}

const isOwn = (user: User, { userId }: { userId: string | null }) =>
  user.admin || userId === user.id

/** The column with the ID that a contact has in Vocator. It only says who is meant. */
const idColumn = 'vocatorId'
const isMain = (name: string) => [idColumn, ...mainFields].includes(name)

/** The name of a field in a problem, as it is in the settings. */
const columnOf = (field: string) => (isMain(field) ? field : `field:${field}`)

/** Saves the rows, so the file itself can go. */
async function keep(
  db: Kysely<Database>,
  given: {
    name: string
    source?: string
    user: User
    rows: Iterable<CsvRow> | AsyncIterable<CsvRow>
  },
) {
  const { name, source, user, rows } = given
  return db.transaction().execute(async (transaction) => {
    const { id } = await transaction
      .insertInto('contactImports')
      .values({ name, source, userId: user.id, userName: user.name, columns: 0, total: 0 })
      .returning('id')
      .executeTakeFirstOrThrow()
    let columns = 0
    let total = 0
    let waiting: [number, string[]][] = []
    async function save() {
      await sql`
        insert into contact_import_rows (import_id, number, cells)
        select ${id}, (given ->> 0)::int, given -> 1
        from jsonb_array_elements(${JSON.stringify(waiting)}::jsonb) given`.execute(transaction)
      waiting = []
    }
    for await (const { number, cells } of rows) {
      columns = Math.max(columns, cells.length)
      if (columns > importLimits.columns || ++total > importLimits.rows) {
        throw fail(413, 'This file has too many rows or columns.', 'import-too-large')
      }
      waiting.push([number, cells])
      if (waiting.length === 2000) await save()
    }
    if (waiting.length) await save()
    if (!total) throw fail(400, 'There is nothing in this file.', 'import-empty')
    await transaction
      .updateTable('contactImports')
      .set({ columns, total })
      .where('id', '=', id)
      .execute()
    return id
  })
}

/** The rows of a plugin, with the titles of the columns first. */
async function* numbered({
  columns,
  rows,
}: Awaited<ReturnType<ImportSource['read']>>): AsyncGenerator<CsvRow> {
  const textOf = (cell: unknown) =>
    (Array.isArray(cell) ? cell.join('; ') : String(cell ?? '')).replaceAll('\0', '').toWellFormed()
  let number = 1
  yield { number, cells: columns.map(textOf) }
  for await (const cells of rows) yield { number: ++number, cells: cells.map(textOf) }
}

function nameOf(given: string | string[] | undefined) {
  let name = String(given ?? '')
  try {
    name = decodeURIComponent(name)
  } catch {
    // Then it is the name as it is.
  }
  return name.replaceAll('\0', '').trim().slice(0, 200).toWellFormed() || 'import.csv'
}

/** Refuses columns that this person cannot fill in, or that say nothing about who someone is. */
function checkColumns({ columns, mode }: ImportSettings, fields: ContactField[], user: User) {
  const used = columns.filter((name) => name !== null)
  if (new Set(used).size < used.length) {
    throw fail(400, 'Two columns go to the same field.', 'import-same-field')
  }
  for (const name of used) {
    if (isMain(name)) continue
    const field = fields.find((field) => `field:${field.name}` === name)
    if (!field) throw fail(400, `There is no field "${name}".`, 'import-field-gone')
    if (field.sensitive && !maySeeSensitive(user)) throw notAllowed()
  }
  // People without a Vocator ID can still be found, or skipped with a reason.
  const isKnown = ['email', 'externalId', ...(mode === 'both' ? [idColumn] : [])].some((name) =>
    used.includes(name),
  )
  if (!used.length || (mode !== 'update' && !isKnown)) {
    throw fail(400, 'Choose the column with the email address or external ID.', 'import-no-person')
  }
}

async function firstRow(db: Kysely<Database>, importId: string) {
  // The titles go away with the last row, so an import that goes on still has them.
  const first = await db
    .selectFrom('contactImportRows')
    .select('number')
    .where('importId', '=', importId)
    .orderBy('number')
    .limit(1)
    .executeTakeFirst()
  return first?.number ?? 0
}

async function countRows(db: Kysely<Database>, importId: string, after: number) {
  const { total } = await db
    .selectFrom('contactImportRows')
    .select((row) => row.fn.countAll<string>().as('total'))
    .where('importId', '=', importId)
    .where('number', '>', after)
    .where('problem', 'is', null)
    .executeTakeFirstOrThrow()
  return Number(total)
}

/** For how long one part keeps others who save a contact waiting, in milliseconds. */
const longestPart = 250
const rowsAtOnce = 200

/**
 * Does a part of an import that waits: looks at some rows, or saves them. Says whether there was
 * something to do. Every part is saved as a whole, so after a restart it goes on where it was.
 */
export const importSome = (
  db: Kysely<Database>,
  tools: { fieldTypes: FieldTypes; ways: PluginWays },
) =>
  db.transaction().execute(async (transaction) => {
    const one = await transaction
      .selectFrom('contactImports')
      .selectAll()
      .where('status', 'in', ['checking', 'running'])
      // The one that waited longest, so a small import does not wait for a large one.
      .orderBy('workedAt')
      .limit(1)
      .forUpdate()
      .skipLocked()
      .executeTakeFirst()
    if (!one) return false
    const { id, name, settings } = one
    const isReal = one.status === 'running'
    const set = (changes: object) =>
      transaction
        .updateTable('contactImports')
        .set({ ...changes, workedAt: new Date() })
        .where('id', '=', id)
        .execute()

    // Their role can be another one since they started it.
    const user = await readUser(transaction, one.userId)
    if (isReal) await lockDuplicates(transaction)
    if (isReal) {
      await lockFields(transaction)
      while (await checkChanged(transaction, tools.ways));
      // What others changed just before is not because of this import.
      await sql`
        update possible_duplicates set found_at = found_at - interval '1 microsecond'
        where found_at = now() and not different`.execute(transaction)
    }
    const known = await readRules(transaction, tools.ways)
    const { fields } = known
    try {
      if (!user?.may('contacts.edit')) throw notAllowed()
      checkColumns(settings!, fields, user)
    } catch (error) {
      const { code = 'import-failed' } = error as { code?: string }
      const status = isReal || one.result ? 'stopped' : 'ready'
      await set({ status, problem: code === 'not-allowed' ? 'import-no-access' : code })
      return true
    }
    if (!isReal && !one.done) await findRepeats(transaction, id, settings!)

    const rows = await transaction
      .selectFrom('contactImportRows')
      .select(['number', 'cells', 'repeats'])
      .where('importId', '=', id)
      .where('number', '>', one.position)
      .where('problem', 'is', null)
      .orderBy('number')
      .limit(rowsAtOnce)
      .execute()
    const counts = structuredClone((isReal ? one.result : one.checked) ?? nothing)
    const skipped: { number: number; problem: string; field: string | null }[] = []
    const saved: number[] = []
    /** The last row about each contact. */
    const rowOf = new Map<string, number>()
    const given = {
      ...{ ...tools, known, from: { user: user!, id, name } },
      only: settings!.mode === 'both' ? undefined : settings!.mode,
    }
    const start = performance.now()
    let position = one.position
    for (const { number, cells, repeats } of rows) {
      if (performance.now() - start > longestPart) break
      position = number
      const { vocatorId: contactId, ...details } = detailsOf(cells, settings!, fields)
      if (contactId && repeats) {
        skipped.push({ number, problem: 'import-id-twice', field: idColumn })
        continue
      }
      const row = { ...given, contactId }
      const {
        status,
        id: about,
        problem,
        field,
        isSame,
        duplicates,
      } = isReal
        ? await saveRow(transaction, details, row)
        : await lookAt(transaction, details, row, repeats)
      if (about) rowOf.set(about, number)
      if (duplicates && !isSame) counts.duplicates += duplicates
      if (status === 'refused') {
        skipped.push({ number, problem: problem!, field: field ?? null })
        continue
      }
      saved.push(number)
      counts[isSame ? 'same' : status]++
    }

    if (isReal) {
      while (await checkChanged(transaction, tools.ways));
      counts.duplicates += await keepDuplicates(transaction, id, rowOf)
    }
    counts.skipped += skipped.length
    for (const { number, problem, field } of skipped) {
      let reason = counts.reasons.find((one) => one.problem === problem && one.field === field)
      if (!reason) counts.reasons.push((reason = { problem, field, count: 0, rows: [] }))
      if (++reason.count <= 5) reason.rows.push(number)
    }
    if (isReal && skipped.length) {
      await sql`
        update contact_import_rows set problem = given.problem, field = given.field
        from jsonb_to_recordset(${JSON.stringify(skipped)}::jsonb)
          given(number int, problem text, field text)
        where import_id = ${id} and contact_import_rows.number = given.number`.execute(transaction)
    }
    if (isReal && saved.length) {
      await transaction
        .deleteFrom('contactImportRows')
        .where('importId', '=', id)
        .where('number', 'in', saved)
        .execute()
    }
    const done = one.done + skipped.length + saved.length
    const isLast = rows.length < rowsAtOnce && position === (rows.at(-1)?.number ?? position)
    const result = JSON.stringify(counts)
    await set({ done, position, ...(isReal ? { result } : { checked: result }) })
    if (!isLast) return true
    if (isReal) await finish(transaction, { ...one, result: counts })
    else await set({ status: 'checked' })
    return true
  })

/** Remembers which possible duplicates this part of an import caused, and says how many. */
async function keepDuplicates(db: Kysely<Database>, importId: string, rowOf: Map<string, number>) {
  if (!rowOf.size) return 0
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
    on conflict do nothing`.execute(db)
  return Number(numAffectedRows)
}

/** Forgets what still waits. Only an import that did something stays in the list. */
async function finish(
  db: Kysely<Database>,
  { id, userId, result }: { id: string; userId: string | null; result: ImportCounts | null },
) {
  if (!result) {
    await db.deleteFrom('contactImports').where('id', '=', id).execute()
    return
  }
  await db
    .deleteFrom('contactImportRows')
    .where('importId', '=', id)
    .where('problem', 'is', null)
    .execute()
  await db
    .updateTable('contactImports')
    .set({ status: 'done', problem: null, checked: null, finishedAt: new Date() })
    .where('id', '=', id)
    .execute()
  // Without the name of the file, because this log has nothing about people.
  const contacts = result.added + result.updated
  if (!contacts) return
  await record(db, { kind: 'contact.imported', userId: userId ?? undefined, details: { contacts } })
}

interface Outcome {
  status: 'added' | 'updated' | 'refused'
  /** The contact, when it is saved. */
  id?: string
  problem?: string
  field?: string
  isSame?: boolean
  duplicates?: number
}

type Given = Parameters<typeof saveContact>[2] & { known: Rules }

async function saveRow(
  db: Kysely<Database>,
  details: NewContactDetails,
  given: Given,
): Promise<Outcome> {
  // One row that goes wrong does not undo the ones before it.
  await sql`savepoint one_row`.execute(db)
  try {
    const saved = await saveContact(db, details, given)
    await sql`release savepoint one_row`.execute(db)
    return saved
  } catch (error) {
    await sql`rollback to savepoint one_row`.execute(db)
    console.error('Could not import a row.', error)
    return { status: 'refused', problem: 'import-failed' }
  }
}

async function lookAt(
  db: Kysely<Database>,
  details: NewContactDetails,
  given: Given,
  repeats: boolean,
): Promise<Outcome> {
  const decision = await decide(db, details, given, given.known)
  if (decision.status === 'refused') {
    const { problem, field, others } = decision
    return { status: 'refused', problem, field, duplicates: others?.length }
  }
  if (decision.status === 'updated') {
    return { ...decision, duplicates: decision.candidates.length }
  }
  // Someone who is in the file twice is there already by the second time.
  if (!repeats) return { status: 'added', duplicates: decision.candidates.length }
  return given.only === 'add'
    ? { status: 'refused', problem: 'import-there-already' }
    : { status: 'updated' }
}

/** What the row says about someone. An empty cell is left out, so it never erases anything. */
export function detailsOf(
  cells: string[],
  { columns, dates, tags }: ImportSettings,
  fields: ContactField[],
) {
  const main: Record<string, string> = {}
  const custom: Record<string, ReturnType<typeof readForField>> = {}
  for (const [index, name] of columns.entries()) {
    const text = readCell(cells[index])
    if (!name || !text) continue
    const field = fields.find((field) => `field:${field.name}` === name)
    if (field) custom[field.name] = readForField(field, text, dates)
    else main[name] = text
  }
  const { [idColumn]: vocatorId, ...rest } = main
  return { ...rest, vocatorId, fields: custom, addTags: tags }
}

/** Marks the rows about someone who is higher in the file too, to count them as one new person. */
async function findRepeats(db: Kysely<Database>, id: string, { columns }: ImportSettings) {
  const cell = (name: string) => {
    const index = columns.indexOf(name)
    return index < 0 ? sql`''` : sql`btrim(coalesce(cells ->> ${sql.lit(index)}::int, ''))`
  }
  await sql`
    update contact_import_rows set repeats = found.repeats
    from (
      select number, case
        when id <> '' then row_number() over (partition by id order by number) > 1
        when external_id <> '' then row_number() over (partition by external_id order by number) > 1
        when email <> '' then row_number() over (partition by email order by number) > 1
        else false end as repeats
      from (
        select number, coalesce(merged.contact_id::text, lower(${cell(idColumn)})) as id, ${cell('externalId')} as external_id,
          lower(${cell('email')}) as email
        from contact_import_rows
        left join merged_contacts merged on merged.old_id::text = lower(${cell(idColumn)})
        where import_id = ${id} and problem is null
      ) people
    ) found
    where import_id = ${id} and contact_import_rows.number = found.number
      and contact_import_rows.repeats <> found.repeats`.execute(db)
}

async function readUser(db: Kysely<Database>, id: string | null) {
  if (!id) return
  const user = await db
    .selectFrom('users')
    .innerJoin('roles', 'roles.id', 'users.roleId')
    .select(['users.id', 'users.name', 'users.email', 'users.roleId'])
    .select(['roles.name as role', 'roles.admin', 'roles.permissions'])
    .where('users.id', '=', id)
    .where('users.active', '=', true)
    .executeTakeFirst()
  return user && createUser(user)
}

/** Forgets the rows that nobody came back for, and the skipped ones of a while ago. */
export const forgetOldImports = (db: Kysely<Database>) =>
  db.transaction().execute(async (transaction) => {
    const old = await transaction
      .selectFrom('contactImports')
      .selectAll()
      .where('status', 'in', ['ready', 'checked', 'stopped'])
      .where('workedAt', '<', sql<Date>`now() - ${hoursToFinish} * interval '1 hour'`)
      .forUpdate()
      .skipLocked()
      .execute()
    for (const one of old) await finish(transaction, one)
    await sql`
      delete from contact_import_rows using contact_imports
      where contact_imports.id = import_id and status = 'done'
        and finished_at < now() - ${daysToSee} * interval '1 day'`.execute(transaction)
  })

const noImport = () => fail(404, 'This import does not exist.', 'no-import')
const notNow = () => fail(409, 'This import is not at that step any more.', 'import-changed')
