import { Router, type Response } from 'express';
import { sql, type Expression, type Kysely, type SqlBool } from 'kysely';
import { z } from 'zod';

import type {
  Database,
  PluginContext,
  SearchGroup,
  SearchTools,
  User,
} from '@vocator/plugin-kit/server';

import { hasReached } from './guards.ts';
import { createUser } from './permissions.ts';
import { byRank, hasWords, isEnough, isShort, plainText, searchWords } from './search-text.ts';
import { rejectAfter } from './within.ts';

/** A group of Vocator itself can also be for administrators only. */
export interface Group extends SearchGroup {
  /** Such as `contacts`, or `webshop:orders` of a plugin. */
  id: string;
  admin?: boolean;
  /** One of these is enough. */
  anyOf?: string[];
}

/** How many of the best results of a group someone sees. */
export const mostShown = 5;
/** How many results are compared to find the best ones. */
export const mostFound = 200;
/** After this many milliseconds the rest is there without this group. */
const patience = 1000;
/** How many groups search at the same time, so one person never takes all connections. */
const atOnce = 3;

const Search = z.object({ typed: z.string().trim().max(200) });

const text = z.string().trim().min(1);
const short = text.transform((given) => given.slice(0, 300));
const Results = z
  .array(
    z.object({
      title: short,
      titles: z.record(z.string(), short).optional(),
      detail: short.optional(),
      details: z.record(z.string(), short).optional(),
      // A screen of Vocator, and not another website.
      to: z.string().regex(/^\/(?![/\\])/),
      exact: z.array(z.string()).optional(),
    }),
  )
  .transform((results) => results.slice(0, mostFound));

type Shown = Omit<z.infer<typeof Results>[number], 'exact'>;

export interface FoundGroup {
  id: string;
  title: string;
  titles?: Record<string, string>;
  icon: SearchGroup['icon'];
  results: Shown[];
  /** How well the best result fits, as in `rankOf`. */
  rank: number;
  /** When there is more than this. */
  list?: SearchGroup['list'];
  /** It was too slow, or something went wrong. */
  failed?: true;
}

/**
 * What can be before a word. With "anything that is no letter", or with characters further on in Unicode
 * such as curly quotes, PostgreSQL does not use the index and reads the whole table.
 */
const between = ' \\n\\t!-/:-@\\[-`{-~\u00a0¡¿·«»';

/**
 * Whether a word is in a text of the database that went through `search_text`. Next to a longer word, a
 * short one does not use the index: it would read about everyone with "de" in their name.
 */
export function hasWord(column: Expression<unknown>, word: string, words = [word]) {
  if (!isShort(word)) {
    return sql<SqlBool>`${column} like ${`%${word.replace(/[\\%_]/g, '\\$&')}%`}`;
  }
  const text = words.every(isShort) ? column : sql`(${column} || '')`;
  return sql<SqlBool>`${text} ~ ${`(^|[${between}])${word.replace(/[\\^$.|?*+()[\]{}-]/g, '\\$&')}`}`;
}

/** Every word has to be in one of these columns. */
export const matchColumns = (words: string[], columns: Expression<unknown>[]) =>
  sql<SqlBool>`(${sql.join(
    words.map(
      (word) =>
        sql`(${sql.join(
          columns.map((column) => hasWord(sql`search_text(${column}::text)`, word, words)),
          sql` or `,
        )})`,
    ),
    sql` and `,
  )})`;

/** "Find anything": the search for all of Vocator, at `/auth/api/search`. */
export function createSearch({
  db,
  allow,
  groups,
  wait = patience,
}: {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  groups: Group[];
  wait?: number;
}) {
  const router = Router();
  const all = [...groups];

  async function searchIn(group: Group, user: User, typed: string): Promise<FoundGroup> {
    const { id, title, titles, icon, list, permission, reach = true } = group;
    // One of its own, so the reach of another group does not count for this one.
    const viewer = createUser(user);
    const words = searchWords(typed);
    const tooLong = rejectAfter(wait);
    const work = db
      .transaction()
      .setAccessMode('read only')
      .execute(async (transaction) => {
        await sql`select set_config('statement_timeout', ${String(wait)}, true)`.execute(
          transaction,
        );
        const tools: SearchTools = {
          ...{ db: transaction, typed, words },
          matches: (...columns) =>
            matchColumns(
              words,
              columns.map((column) => sql.ref(column)),
            ),
          hasWords: (...texts) => hasWords(words, ...texts),
          may: (permission) => viewer.may(permission),
          reach: (permission, column) => viewer.reach(permission, column),
        };
        return Promise.race([group.find(tools), tooLong.promise]);
      });
    work.catch(() => {});
    try {
      // PostgreSQL can need longer to stop, and nobody has to wait for that.
      const results = Results.parse(await Promise.race([work, tooLong.promise]));
      const isLimited = permission && !user.admin && user.permissions[permission] !== 'all';
      if (isLimited && reach && !hasReached(viewer, permission)) {
        throw new Error(
          `It has to select its rows with reach('${permission}', …), because a role can be limited.`,
        );
      }
      const best = byRank(typed, results);
      return {
        ...{ id, title, titles, icon },
        rank: best[0]?.rank ?? Number.MAX_SAFE_INTEGER,
        results: best.slice(0, mostShown).map(({ item: { exact: _, ...result } }) => result),
        ...(best.length > mostShown && { list }),
      };
    } finally {
      tooLong.stop();
    }
  }

  router.post('/', allow('signed-in'), async ({ user, body }, response) => {
    const { typed } = Search.parse(body);
    if (!isEnough(typed)) {
      return void response.json({ groups: [] });
    }
    const mine = all.filter(
      ({ admin, permission, anyOf }) =>
        (!admin || user.admin) &&
        (!permission || user.may(permission)) &&
        (!anyOf || anyOf.some(user.may)),
    );
    const found = await inTurns(mine, response, (group) =>
      searchIn(group, user, typed).catch((error: unknown): FoundGroup => {
        console.error(`Could not search in ${group.id}. ${describe(error, typed)}`);
        const { id, title, titles, icon } = group;
        const rank = Number.MAX_SAFE_INTEGER;
        return { ...{ id, title, titles, icon, rank }, results: [], failed: true };
      }),
    );
    response.json({
      groups: found
        .filter(({ results, failed }) => results.length || failed)
        // Those that are as good stay in the order that they have in Vocator.
        .toSorted((one, other) => one.rank - other.rank),
    });
  });

  return { router, add: (group: Group) => void all.push(group) };
}

/** A few at the same time, in the same order. It stops when someone typed on and nobody waits any more. */
async function inTurns<Item, Result>(
  items: Item[],
  response: Response,
  work: (item: Item) => Promise<Result>,
) {
  const results: Result[] = [];
  const left = [...items.entries()];
  const worker = async () => {
    for (let next = left.shift(); next && !response.closed; next = left.shift()) {
      const [index, item] = next;
      results[index] = await work(item);
    }
  };
  await Promise.all(Array.from({ length: atOnce }, worker));
  return results.filter((result) => result !== undefined);
}

/** What went wrong, for the log. What someone searched for never goes in there. */
export function describe(error: unknown, typed: string) {
  if (!(error instanceof Error)) {
    return 'It threw something that is not an error.';
  }
  const plain = plainText(error.message);
  const isPrivate = searchWords(typed).some((word) => plain.includes(word));
  const { code } = error as { code?: unknown };
  const message = isPrivate ? 'The message has what someone searched for in it.' : error.message;
  const places = (error.stack ?? '').split('\n').filter((line) => /^\s+at /.test(line));
  return [
    `${error.name}${typeof code === 'string' ? ` ${code}` : ''}: ${message}`,
    ...places.slice(0, 8),
  ].join('\n');
}
