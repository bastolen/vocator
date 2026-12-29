import { Router } from 'express';
import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { AttentionRow, Database, PluginContext, User } from '@vocator/plugin-kit/server';

import { forgetLayout, readLayout, saveLayout, seeLayout } from './dashboard-layout.ts';
import { fail } from './errors.ts';
import { hasReached } from './guards.ts';
import { createUser, notAllowed } from './permissions.ts';
import { sure } from './sure.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    dashboardResults: {
      part: string;
      scope: string;
      version: string;
      data: unknown;
      countedAt: Date | null;
      failedAt: Date | null;
    };
  }
}

export interface LoadTools extends Pick<User, 'may' | 'reach'> {
  db: Kysely<Database>;
  timeZone: string;
}

/** Where the numbers of a part come from. */
export interface Source<Data = unknown> {
  /** Such as `segments`, or `attention/imports` for one of the sources of a part. */
  id: string;
  /** Goes up when the data gets another shape. */
  version: string;
  /** Without it, everyone who is signed in sees it. */
  permission?: string;
  /** What else changes the numbers, such as `contacts.sensitive`. */
  dependsOn?: string[];
  /** False when nothing in the data belongs to someone, as in `allow`. */
  reach?: boolean;
  /** False for a part that people have to add themselves. */
  isDefault?: boolean;
  load(tools: LoadTools): Promise<Data>;
}

/** What a browser gets of a part. */
export interface DashboardAnswer<Data = unknown> {
  /** Empty until it is counted for the first time. */
  data: Data | null;
  /** How many seconds ago it was counted. */
  age: number | null;
  /** Whether it is time to count it again. */
  old: boolean;
  /** Whether counting went wrong the last time. */
  failed: boolean;
}

export interface Attention {
  rows: AttentionRow[];
  /** How many did not fit. */
  more: number;
}

/** For this many seconds, opening the dashboard counts nothing again. */
const staysNew = 5 * 60;
/** After this many milliseconds a count stops, so a slow part never keeps the database busy. */
const longest = 10_000;
/** More does not fit on a dashboard. Each part has a page with everything. */
export const mostRows = 5;

/** The most serious one first. */
const levels = ['bad', 'warning', 'info'];

const Part = z.object({ id: z.string().max(200) });
const column = z.array(z.string().max(200)).max(100);
const Layout = z.object({ columns: z.tuple([column, column]) });
const Count = z.object({ force: z.boolean().default(false) });

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  timeZone: () => Promise<string>;
  /** The number above the parts, and each part in the order of the page. */
  parts: Source[];
  attention: Source<AttentionRow[]>[];
  /** For tests. */
  longest?: number;
}

/**
 * The numbers of the dashboard, at `/auth/api/dashboard`. Every part has a request of its own, so a slow
 * one never keeps the others waiting. PostgreSQL keeps what was counted, for everyone who sees the same.
 */
export function createDashboard({ db, allow, timeZone, parts, attention, ...options }: Options) {
  const router = Router();
  const limit = options.longest ?? longest;
  const sources = new Map(parts.map((source) => [source.id, source]));
  /** Counts that run now, so two people who ask at the same time get the same one. */
  const running = new Map<string, Promise<void>>();

  /** What this person sees in the part. */
  function sourcesOf(id: string, user: User): Source[] {
    const all = id === 'attention' ? attention : [sources.get(id)].filter((one) => !!one);
    if (!all.length) {
      throw fail(404, 'This part does not exist.', 'no-dashboard-part');
    }
    const mine = all.filter(({ permission }) => !permission || user.may(permission));
    if (!mine.length) {
      throw notAllowed();
    }
    return mine;
  }

  async function read(source: Source, user: User): Promise<DashboardAnswer> {
    const row = await find(db, source, viewerOf(source, user).scope, await versionOf(source));
    return {
      ...{ data: row?.data ?? null, age: row?.age ?? null },
      ...{ old: !isNew(row), failed: Boolean(row?.failed) },
    };
  }

  const versionOf = async ({ version }: Source) => `${version} ${await timeZone()}`;

  async function answer(id: string, user: User) {
    const answers = await Promise.all(sourcesOf(id, user).map((source) => read(source, user)));
    return id === 'attention'
      ? combine(answers as DashboardAnswer<AttentionRow[]>[])
      : sure(answers[0]);
  }

  /** Waits for a count of the same numbers that runs already. */
  function count(source: Source, user: User, force: boolean) {
    const { scope } = viewerOf(source, user);
    const key = `${source.id} ${scope}`;
    const busy = running.get(key);
    if (busy) {
      return busy;
    }
    const work = countOnce(source, user, force)
      .catch((error) => console.error(`Could not count ${source.id} for the dashboard.`, error))
      .finally(() => running.delete(key));
    running.set(key, work);
    return work;
  }

  async function countOnce(source: Source, user: User, force: boolean) {
    const { viewer, scope } = viewerOf(source, user);
    const [zone, version] = [await timeZone(), await versionOf(source)];
    const tooLong = rejectAfter(limit);
    const work = db.transaction().execute(async (transaction) => {
      await sql`select set_config('statement_timeout', ${String(limit)}, true)`.execute(
        transaction,
      );
      const { rows } = await sql<{ asked: Date }>`select clock_timestamp() as asked`.execute(
        transaction,
      );
      // Another server with this database can be busy with the same numbers.
      await sql`
        select pg_advisory_xact_lock(hashtext('dashboard'), hashtext(${`${source.id} ${scope}`}))`.execute(
        transaction,
      );
      const before = await find(transaction, source, scope, version);
      if (before?.countedAt && before.countedAt >= sure(rows[0]).asked) {
        return;
      }
      if (!force && isNew(before)) {
        return;
      }
      const { may, reach } = viewer;
      const load = source.load({ db: transaction, may, reach, timeZone: zone });
      const data = JSON.stringify((await Promise.race([load, tooLong.promise])) ?? null);
      checkReach(source, viewer);
      await sql`
        insert into dashboard_results (part, scope, version, data, counted_at)
        values (${source.id}, ${scope}, ${version}, ${data}::jsonb, clock_timestamp())
        on conflict (part, scope) do update set version = excluded.version, data = excluded.data,
          counted_at = excluded.counted_at, failed_at = null`.execute(transaction);
    });
    try {
      // PostgreSQL can need longer to stop, and nobody has to wait for that.
      await Promise.race([work, tooLong.promise]);
    } catch (error) {
      work.catch(() => {});
      // The last numbers stay. Without this, everyone who opens the page would start a new try.
      await sql`
        insert into dashboard_results (part, scope, version, failed_at)
        values (${source.id}, ${scope}, ${version}, clock_timestamp())
        on conflict (part, scope) do update set failed_at = excluded.failed_at,
          version = excluded.version,
          data = case when dashboard_results.version = excluded.version then dashboard_results.data end,
          counted_at = case
            when dashboard_results.version = excluded.version then dashboard_results.counted_at
          end`.execute(db);
      throw error;
    } finally {
      tooLong.stop();
    }
  }

  const isFor =
    (user: User) =>
    ({ permission }: Source) =>
      !permission || user.may(permission);

  /** The parts that this person may see, in the default order. The first two sources are for the bar. */
  const availableTo = (user: User) => [
    ...(attention.some(isFor(user)) ? [{ id: 'attention', isDefault: true }] : []),
    ...parts
      .slice(2)
      .filter(isFor(user))
      .map(({ id, isDefault = true }) => ({ id, isDefault })),
  ];

  const layoutOf = async (user: User) => ({
    bar: isFor(user)(sure(parts[0])),
    ...(await readLayout(db, user, availableTo(user))),
  });

  /** Which parts this person sees, and where. */
  router.get('/', allow('signed-in'), async ({ user }, response) => {
    response.json(await layoutOf(user));
  });

  router.put('/layout', allow('signed-in'), async ({ user, body }, response) => {
    await saveLayout(db, user, availableTo(user), Layout.parse(body).columns);
    response.json(await layoutOf(user));
  });

  /** Back to the default. */
  router.delete('/layout', allow('signed-in'), async ({ user }, response) => {
    await forgetLayout(db, user);
    response.json(await layoutOf(user));
  });

  router.post('/layout/seen', allow('signed-in'), async ({ user }, response) => {
    await seeLayout(db, user, availableTo(user));
    response.status(204).end();
  });

  /** What was counted last, without waiting for anything. */
  router.get('/parts/:id', allow('signed-in'), async ({ user, params }, response) => {
    response.json(await answer(Part.parse(params).id, user));
  });

  /** Counts what is old. With `force` it counts everything again. */
  router.post('/parts/:id/count', allow('signed-in'), async ({ user, params, body }, response) => {
    const { id } = Part.parse(params);
    const { force } = Count.parse(body ?? {});
    await Promise.all(sourcesOf(id, user).map((source) => count(source, user, force)));
    response.json(await answer(id, user));
  });

  return {
    router,
    /** The parts of plugins come after those of Vocator. */
    addPart(source: Source) {
      parts.push(source);
      sources.set(source.id, source);
    },
    addAttention: (source: Source<AttentionRow[]>) => void attention.push(source),
  };
}

/**
 * Someone without a name, who may only do what the source says it needs. So the numbers cannot depend on
 * anything else, and everyone with the same scope can share them.
 */
function viewerOf(
  {
    id,
    permission,
    dependsOn = [],
    reach = true,
  }: Pick<Source, 'id' | 'permission' | 'dependsOn' | 'reach'>,
  user: User,
) {
  const keys = [...(permission ? [permission] : []), ...dependsOn];
  const permissions = Object.fromEntries(
    keys
      .filter((key) => user.may(key))
      .map((key) => [
        key,
        user.admin || (key === permission && !reach) ? 'all' : sure(user.permissions[key]),
      ]),
  );
  const { id: userId, roleId } = user;
  const who = createUser({
    ...{ id: userId, roleId, permissions, admin: false },
    ...{ name: '', email: '', role: '' },
  });
  const known = (key: string) => {
    if (!keys.includes(key)) {
      throw new Error(`"${id}" does not say that it depends on "${key}".`);
    }
  };
  const viewer: Pick<User, 'may' | 'reach'> & { user: User } = {
    user: who,
    may(key) {
      known(key);
      return who.may(key);
    },
    reach(key, column) {
      known(key);
      return who.reach(key, column);
    },
  };
  const names = { own: `own:${userId}`, role: `role:${roleId}`, all: 'all', none: 'none' };
  const scope = keys.map((key) => names[permissions[key] ?? 'none']).join(' ') || 'all';
  return { viewer, scope };
}

/** As for a route: someone with a limited role never gets numbers about everyone. */
function checkReach({ id }: Source, { user }: { user: User }) {
  for (const [key, reach] of Object.entries(user.permissions)) {
    if (reach === 'all' || hasReached(user, key)) {
      continue;
    }
    throw new Error(
      `"${id}" has to select its rows with reach('${key}', …), because a role can be limited.`,
    );
  }
}

interface Found {
  data: unknown;
  age: number | null;
  countedAt: Date | null;
  /** How many seconds ago it failed. Empty when it went well after that. */
  failed: number | null;
}

/** What was counted last. Data of another version does not count. */
async function find(db: Kysely<Database>, { id }: Source, scope: string, version: string) {
  const { rows } = await sql<Found>`
    select data, counted_at,
      extract(epoch from clock_timestamp() - counted_at)::float as age,
      extract(epoch from clock_timestamp() - failed_at)::float as failed
    from dashboard_results
    where part = ${id} and scope = ${scope} and version = ${version}`.execute(db);
  return rows[0];
}

/** What went wrong a moment ago probably goes wrong again, so that also waits. */
const isNew = (row?: Pick<Found, 'age' | 'failed'>) =>
  row !== undefined && Math.min(row.age ?? Infinity, row.failed ?? Infinity) < staysNew;

/** One list of everything that needs attention. The oldest numbers say how old it is. */
function combine(answers: DashboardAnswer<AttentionRow[]>[]): DashboardAnswer<Attention> {
  const known = answers.filter(({ data }) => data);
  const rows = known
    .flatMap(({ data }) => sure(data))
    .toSorted((one, other) => levels.indexOf(one.level) - levels.indexOf(other.level));
  // Without all of them, "nothing needs attention" would not be true yet.
  const isWhole = answers.every(({ data, failed }) => data || failed) && known.length > 0;
  return {
    data: isWhole
      ? { rows: rows.slice(0, mostRows), more: Math.max(0, rows.length - mostRows) }
      : null,
    age: known.length ? Math.max(...known.map(({ age }) => age ?? 0)) : null,
    old: answers.some(({ old }) => old),
    failed: answers.some(({ failed }) => failed),
  };
}

function rejectAfter(milliseconds: number) {
  const { promise, reject } = Promise.withResolvers<never>();
  promise.catch(() => {});
  const timer = setTimeout(
    () => reject(new Error(`It took longer than ${milliseconds / 1000} seconds.`)),
    milliseconds,
  );
  return { promise, stop: () => clearTimeout(timer) };
}

/** Numbers that nobody looked at for a day, for example of someone who left. */
export const forgetResults = (db: Kysely<Database>) =>
  sql`
    delete from dashboard_results
    where greatest(counted_at, failed_at) < now() - interval '1 day'`.execute(db);
