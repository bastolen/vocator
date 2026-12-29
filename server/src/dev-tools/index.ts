/**
 * The server part of the developer tools: the button that `pnpm dev` shows on every page. It signs
 * someone in without a password, so only `dev.ts` may load this. It is not in the Docker image, and
 * `dev-tools.test.ts` checks that a real Vocator never loads it.
 */
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { promisify } from 'node:util';

import { makeSignature } from 'better-auth/crypto';
import express, { Router, type Request } from 'express';
import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database } from '@vocator/plugin-kit/server';

import { createAuth } from '../auth.ts';
import { fail } from '../errors.ts';
import { readSecrets } from '../secrets.ts';
import { sure } from '../sure.ts';
import { connectionOf, normalAddress } from '../visitor.ts';
import { mostAtOnce, type Tool } from './tool.ts';

const run = promisify(execFile);
const folder = resolve(import.meta.dirname, '../../..');
const week = 7 * 24 * 60 * 60;

interface Options {
  db: Kysely<Database>;
  /** The name of the database, to show and to confirm. */
  database: string;
  publicUrl: string;
  /** Where the server listens. */
  host: string;
  secret: string;
  cookiePrefix: string;
  /** Where the emails arrive. */
  inbox: string;
}

const SignIn = z.object({ user: z.uuid() });
const Add = z.object({
  count: z.int().min(1).max(mostAtOnce),
  /** The name of the database, for when someone has their own data in it. */
  confirmed: z.string().optional(),
});

const isThisComputer = (host: string) =>
  ['localhost', '127.0.0.1', '[::1]', '::1'].includes(host.toLowerCase());

/** The order in the panel. */
const byPlace = ([, a]: [string, Tool], [, b]: [string, Tool]) =>
  (a.order ?? 1000) - (b.order ?? 1000) || a.title.localeCompare(b.title);

/** Goes before everything else in the server. */
export async function createDevTools(options: Options) {
  const { db, database, publicUrl, host, secret, cookiePrefix, inbox } = options;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('The developer tools are only for working on Vocator, not for a real one.');
  }
  const { hostname, origin } = new URL(publicUrl);
  if (!isThisComputer(hostname) || !isThisComputer(host)) {
    throw new Error('The developer tools only work on localhost. Take HOST out of .env.');
  }

  const auth = createAuth({ db, publicUrl, secret, cookiePrefix });
  const tools = await findTools();

  const listUsers = () =>
    db
      .selectFrom('users')
      .innerJoin('roles', 'roles.id', 'users.roleId')
      .select(['users.id', 'users.name', 'users.email', 'roles.name as role', 'roles.admin'])
      .where('users.active', '=', true)
      .orderBy('roles.admin', 'desc')
      .orderBy('users.name')
      .execute();

  /** Whether someone made users here, so this is more than a database with only examples. */
  const hasOwnData = async () =>
    Boolean(
      await db
        .selectFrom('users')
        .select('id')
        .where('email', 'not like', '%@ateliernoord.example')
        .limit(1)
        .executeTakeFirst(),
    );

  const router = Router();
  router.use((request, response, next) => {
    // The same answer as a Vocator without these tools.
    if (!isFromHere(request)) {
      throw fail(404, 'Not found');
    }
    if (request.method !== 'GET' && request.headers.origin !== origin) {
      throw fail(403, `Open Vocator at ${publicUrl}.`);
    }
    response.set('Cache-Control', 'no-store');
    next();
  });
  router.use(express.json());

  router.get('/', async (request, response) => {
    const { user } = await auth.findUser(request, response);
    response.json({
      ...{ database, address: origin, inbox, branch: await findBranch() },
      ...{ user: user?.id ?? null, users: await listUsers(), hasOwnData: await hasOwnData() },
      tools: [...tools].sort(byPlace).map(([key, { title, description, count }]) => ({
        ...{ key, title, description, count },
      })),
    });
  });

  router.post('/sign-in', async (request, response) => {
    const { user } = SignIn.parse(request.body);
    if (!(await listUsers()).some(({ id }) => id === user)) {
      throw fail(404, 'This user does not exist any more.');
    }
    const token = randomBytes(24).toString('base64url');
    const expiresAt = new Date(Date.now() + week * 1000);
    // As if an administrator gave a code too, and gave the password a moment ago.
    await sql`
      insert into user_sessions
        (user_id, token, expires_at, ip_address, user_agent, second_step, confirmed_at)
      values (${user}, ${token}, ${expiresAt}, ${connectionOf(request)},
        ${request.headers['user-agent'] ?? null}, 'app', ${expiresAt})`.execute(db);
    const signature = await makeSignature(token, sure(readSecrets(secret)[0]).value);
    const value = encodeURIComponent(`${token}.${signature}`);
    response
      .append(
        'Set-Cookie',
        `${cookiePrefix}.session_token=${value}; Max-Age=${week}; Path=/; HttpOnly; SameSite=Lax`,
      )
      .json({ user });
  });

  /** Only for a database without users. `examples.ts` checks that too. */
  router.post('/examples', async (_request, response) => {
    if ((await listUsers()).length) {
      throw fail(409, 'There are users already.');
    }
    await run(process.execPath, [join(import.meta.dirname, '../examples.ts')]);
    response.json({});
  });

  router.post('/tools/:key', async (request, response) => {
    const tool = tools.get(request.params.key);
    if (!tool) {
      throw fail(404, 'Not found');
    }
    const { count, confirmed } = Add.parse(request.body);
    if (confirmed !== database && (await hasOwnData())) {
      throw fail(409, `You have your own data in the database ${database}.`, 'confirm-database');
    }
    response.json({ added: (await tool.add(db, count)) ?? count });
  });
  return Router().use('/dev-tools', router);
}

/** Every file in `tools` is one, so a feature can add its own without changing anything else. */
async function findTools() {
  const dir = join(import.meta.dirname, 'tools');
  const tools = new Map<string, Tool>();
  for (const file of readdirSync(dir).sort()) {
    if (!file.endsWith('.ts') || file.endsWith('.test.ts')) {
      continue;
    }
    const { default: tool } = (await import(join(dir, file))) as { default: Tool };
    tools.set(basename(file, '.ts'), tool);
  }
  return tools;
}

const findBranch = () =>
  run('git', ['branch', '--show-current'], { cwd: folder }).then(
    ({ stdout }) => stdout.trim() || null,
    // Without Git, or in a copy that someone downloaded.
    () => null,
  );

/** Whether a browser on this computer asks, and not one that comes in through a proxy or a tunnel. */
function isFromHere(request: Request) {
  const { headers } = request;
  const list = (name: string) =>
    String(headers[name] ?? '')
      .split(',')
      .map((one) => one.trim())
      .filter(Boolean);
  const addresses = [connectionOf(request) ?? '', ...list('x-forwarded-for')];
  const hosts = [headers.host ?? '', ...list('x-forwarded-host')].map((host) => `http://${host}`);
  return (
    !headers.forwarded &&
    addresses.every((address) => /^(127\.|::1$)/.test(normalAddress(address) ?? '')) &&
    hosts.every((host) => URL.canParse(host) && isThisComputer(new URL(host).hostname))
  );
}
