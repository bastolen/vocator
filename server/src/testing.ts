import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';

import { base32 } from '@better-auth/utils/base32';
import { createOTP } from '@better-auth/utils/otp';
import { sql, type Kysely } from 'kysely';

import type { Database, Permissions } from '@vocator/plugin-kit/server';

import { giveKey } from './app-keys.ts';
import { createApp } from './app.ts';
import { createAuth } from './auth.ts';
import { connect, migrate } from './database.ts';
import { server as postgres } from './development.ts';
import type { SendMail } from './mail.ts';
import { migrations } from './migrations/index.ts';
import type { PluginRules } from './rule-query.ts';
import type { Env } from './settings.ts';
import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import { makeAdmin } from './users.ts';

/** Makes an empty database next to the one you work with, which is left alone, and a folder for its files. */
export async function createTestDatabase() {
  const name = `vocator_test_${crypto.randomUUID().replaceAll('-', '')}`;
  const url = new URL(postgres);
  url.pathname = name;
  const main = connect(postgres);
  await sql`create database ${sql.id(name)}`.execute(main);
  const filesDir = await mkdtemp(join(tmpdir(), 'vocator-files-'));
  process.env.FILES_DIR = filesDir;
  const db = connect(url.href);
  await migrate(db, 'migrations', migrations);
  return {
    db,
    url: url.href,
    async drop() {
      await db.destroy();
      await sql`drop database ${sql.id(name)}`.execute(main);
      await main.destroy();
      await rm(filesDir, { recursive: true, force: true });
    },
  };
}

/** Only `second-step.test.ts` is about the second step that administrators need. */
export const skipSecondStep = (db: Kysely<Database>, email: string) =>
  sql`
    update user_sessions set second_step = 'app' from users join roles on roles.id = role_id
    where user_id = users.id and admin and email = ${email}`.execute(db);

interface Options {
  db: Kysely<Database>;
  pluginsDir?: string;
  updateTables?: boolean;
  sendMail?: SendMail;
  webDir?: string;
  /** What is in .env. */
  env?: Env;
  activityDays?: number;
  secret?: string;
  /** To start again at the same address, so browsers keep their cookies. */
  port?: number;
  /** To get the rules that plugins add for segments. */
  rules?: PluginRules;
  clickPatience?: number;
  /** The TXT records that there are, by name. Tests never ask a real DNS server. */
  dns?: Record<string, string[]>;
}

export type Send = (path: string, init?: RequestInit & { json?: unknown }) => Promise<Response>;

export const testSecret = 'only for tests, so it can be public';

export const password = 'correct horse battery';

/** Turns test mode on for these addresses, or off, as an administrator does. */
export async function setTestMode(admin: Send, addresses: string[] | undefined, more = {}) {
  const path = '/auth/api/test-mode';
  const { version } = await (await admin(path)).json();
  const json = {
    ...{ isOn: Boolean(addresses), addresses: (addresses ?? []).join('\n') },
    ...{ sendsData: false, version, ...more },
  };
  const response = await admin(path, { method: 'PUT', json });
  if (!response.ok) {
    throw new Error(await response.text());
  }
}

/** Starts Vocator on a free port. */
export async function startVocator({
  db,
  pluginsDir = '/nowhere',
  updateTables = true,
  sendMail,
  webDir = '/nowhere',
  env,
  activityDays = 31,
  secret = testSecret,
  port,
  rules,
  clickPatience,
  dns = {},
}: Options) {
  port ??= await freePort();
  const publicUrl = `http://127.0.0.1:${port}`;
  const app = await createApp({
    db,
    publicUrl,
    env,
    secret,
    sendMail,
    pluginsDir,
    updateTables,
    webDir,
    activityDays,
    rules,
    clickPatience,
    findTxt: async (name) => dns[name] ?? [],
  });
  const server = app.listen(port, '127.0.0.1');
  await once(server, 'listening');
  const auth = createAuth({ db, publicUrl, secret });

  let browsers = 0;
  /** Sends requests like a browser does: with an origin, and with the cookies it got. */
  function browser(): Send {
    const cookies = new Map<string, string>();
    // Every browser gets its own address, because Vocator counts login attempts per address.
    const address = `203.0.113.${++browsers}`;
    return async (path, { json, ...init } = {}) => {
      const response = await fetch(publicUrl + path, {
        method: json === undefined ? 'GET' : 'POST',
        body: json === undefined ? undefined : JSON.stringify(json),
        ...init,
        headers: {
          Origin: publicUrl,
          'Content-Type': 'application/json',
          'X-Forwarded-For': address,
          Cookie: [...cookies].map((cookie) => cookie.join('=')).join('; '),
          ...init.headers,
        },
      });
      for (const cookie of response.headers.getSetCookie()) {
        const [, name, value] = sure(cookie.match(/^([^=]+)=([^;]*)/));
        cookies.set(sure(name), sure(value));
      }
      return response;
    };
  }

  async function logIn(email: string, link: string) {
    const send = browser();
    const token = new URL(link).hash.slice(1);
    const response = await send('/auth/api/link/use', { json: { token, password } });
    if (!response.ok) {
      throw new Error(await response.text());
    }
    await skipSecondStep(db, email);
    return send;
  }

  return {
    app,
    publicUrl,
    browser,
    visitor: browser(),
    logIn,
    /** Only `setup.test.ts` is about the setup, so it is finished here. */
    async logInAsAdmin() {
      await db.updateTable('setup').set({ finishedAt: new Date() }).execute();
      const id = await makeAdmin(db, 'admin@example.com', 'Admin');
      return logIn('admin@example.com', await auth.createPasswordLink(id));
    },
    async logInWithRole(permissions: Permissions) {
      const id = crypto.randomUUID();
      const role = await db
        .insertInto('roles')
        .values({ name: id, permissions })
        .returning('id')
        .executeTakeFirstOrThrow();
      const email = `${id}@example.com`;
      const user = await db
        .insertInto('users')
        .values({ name: 'Someone', email, roleId: role.id })
        .returning('id')
        .executeTakeFirstOrThrow();
      return logIn(email, await auth.createPasswordLink(user.id));
    },
    stop: () => void server.close(),
  };
}

export async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, 'close');
  return port;
}

/** A code of an authenticator app. `later` is for the one of 30 seconds after this one. */
export const codeOf = async (secret: string, later = 0) => {
  // An older code can expire on the way to Vocator, so it is made in the next 30 seconds then. A
  // timer can fire a moment early, so it waits a bit longer.
  const left = 30_000 - (Date.now() % 30_000);
  if (later < 0 && left < 3000) {
    await setTimeout(left + 50);
  }
  return createOTP(base32.decode(secret)).hotp(Math.floor(Date.now() / 30_000) + later);
};

export type TestApp = Awaited<ReturnType<typeof makeTestApp>>;

/** Makes an app with these permissions, and gives what sends its requests to the API. */
export async function makeTestApp(
  { db, publicUrl }: { db: Kysely<Database>; publicUrl: string },
  name: string,
  permissions: string[],
) {
  const all = Object.fromEntries(permissions.map((permission) => [permission, 'all' as const]));
  const { id } = await db
    .insertInto('apps')
    .values({ name, permissions: all, makerName: 'Ada' })
    .returning('id')
    .executeTakeFirstOrThrow();
  const key = await giveKey(db, id);
  /** As a server does it: without cookies, and with a key. */
  return async (method: string, path: string, body?: unknown, headers = {}) => {
    const url = path.startsWith('http') ? path : `${publicUrl}/api/v1${path}`;
    const response = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...headers,
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return {
      status: response.status,
      json: (text ? JSON.parse(text) : undefined) as Record<string, Json>,
    };
  };
}
