import { sql, type Generated, type Kysely } from 'kysely';
import type { z } from 'zod';

import type { Database } from '@vocator/plugin-kit/server';

import { fail } from './errors.ts';
import type { Vault } from './secrets.ts';
import { sure } from './sure.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    settings: { name: string; value: object; version: Generated<number> };
  }
}

/** Something to set, in .env or in Vocator itself. It is text in both, as in .env. */
export interface Setting<T = unknown> {
  /**
   * Its name in .env. A new one also goes in .env.example, install.sh, the documentation and
   * server-status.ts.
   * Without a name it is only in Vocator.
   */
  env?: string;
  /**
   * Checks the text and makes the value of it, wherever it came from. The message of a mistake goes
   * after the name, as in "SMTP_URL has to start with smtp://", and never repeats the text.
   */
  rule: z.ZodType<T, string>;
  /** What it is when only others of its group are in .env. Without this, that is a mistake. */
  without?: string;
  /** Encrypts it in the database. It never goes to a browser. */
  secret?: true;
}

/**
 * Settings that belong together, such as a key and its secret. They all come from .env or all from
 * Vocator, so a password never ends up with the server of the other one.
 */
export interface SettingsGroup<S extends Record<string, Setting> = Record<string, Setting>> {
  /** Its name in the database. */
  name: string;
  settings: S;
}

type Texts<S> = { [Key in keyof S]: string };
export type Values<S> = { [Key in keyof S]: S[Key] extends Setting<infer T> ? T : never };

interface Saved<S> {
  /** Goes up with every change. 0 when nothing was ever saved. */
  version: number;
  values?: Values<S>;
  /** Something is saved, but not readable: its secret is not in SECRET any more. */
  broken?: true;
}

/** The text of a secret setting in the database. `encryptAgain` finds them by this. */
export interface Encrypted {
  encrypted: string;
}

export type Env = Record<string, string | undefined>;
export type Settings = ReturnType<typeof createSettings>;

/** The settings that can be in .env and in Vocator itself. What is in .env always wins. */
export function createSettings(db: Kysely<Database>, vault: Vault, env: Env) {
  /** What all of them are called in .env. */
  const names = new Set<string>();

  /** Throws when it is not right in .env, so Vocator says so when it starts. */
  function open<S extends Record<string, Setting>>({ name, settings }: SettingsGroup<S>) {
    const fromEnv = readEnv(settings, env);
    namesOf(settings).forEach((one) => names.add(one));

    /** What someone saved in Vocator, also when .env wins. */
    async function saved(from: Kysely<Database> = db): Promise<Saved<S>> {
      const row = await from
        .selectFrom('settings')
        .select(['value', 'version'])
        .where('name', '=', name)
        .executeTakeFirst();
      if (!row) {
        return { version: 0 };
      }
      const { version } = row;
      const stored = row.value as Record<string, string | Encrypted>;
      try {
        const texts: Record<string, string> = {};
        for (const key of Object.keys(settings)) {
          const text = sure(stored[key]);
          texts[key] = typeof text === 'string' ? text : await vault.decrypt(text.encrypted);
        }
        return { version, values: check(settings, texts as Texts<S>) };
      } catch {
        return { version, broken: true };
      }
    }

    return {
      env: fromEnv,
      saved,
      /**
       * The values that count, or nothing when there are none. Give it the transaction when there is one:
       * many of those that each wait for one more connection would wait forever.
       */
      read: async (from?: Kysely<Database>) => fromEnv ?? (await saved(from)).values,
      /** With `version`, it refuses to overwrite a change that someone else made after that one. */
      async save(transaction: Kysely<Database>, texts: Texts<S>, version: number | null = null) {
        check(settings, texts);
        const value: Record<string, string | Encrypted> = {};
        for (const [key, { secret }] of Object.entries(settings)) {
          value[key] = secret
            ? { encrypted: await vault.encrypt(sure(texts[key])) }
            : sure(texts[key]);
        }
        const { rows } = await sql`
          insert into settings as earlier (name, value) values (${name}, ${JSON.stringify(value)}::jsonb)
          on conflict (name) do update set value = excluded.value, version = earlier.version + 1
          where ${version}::int is null or earlier.version = ${version}
          returning version`.execute(transaction);
        if (rows.length) {
          return;
        }
        throw changedMeanwhile();
      },
    };
  }

  return Object.assign(open, { names });
}

export const changedMeanwhile = () =>
  fail(409, 'Someone else changed this in the meantime.', 'changed-meanwhile');

/** For a route that changes something, when .env already says what it is. */
export const inEnv = () =>
  fail(409, 'This is set in the .env file on the server, so change it there.', 'set-in-env');

/** What is in .env of these settings. Throws when something is not right, or only a part is there. */
export function readEnv<S extends Record<string, Setting>>(settings: S, env: Env) {
  // Docker Compose passes on what is not in .env as an empty text.
  const names = namesOf(settings);
  const texts = Object.entries(settings).map(([key, { env: name, without }]) => [
    key,
    (name && env[name]?.trim()) || without,
  ]);
  const missing = names.filter((name) => !env[name]?.trim());
  if (missing.length === names.length) {
    return;
  }
  const needed = Object.values(settings).flatMap(({ env, without }) =>
    env && without === undefined && missing.includes(env) ? env : [],
  );
  if (needed.length) {
    const there = names.filter((name) => !missing.includes(name));
    throw new Error(
      `Set ${needed.join(' and ')} too, because it belongs to ${there.join(' and ')}.`,
    );
  }
  return check(settings, Object.fromEntries(texts) as Texts<S>);
}

/** What the settings are called in .env. */
export const namesOf = (settings: Record<string, Setting>) =>
  Object.values(settings).flatMap(({ env }) => env ?? []);

/** Makes the values of the texts. Throws at the first one that is not right. */
export function check<S extends Record<string, Setting>>(settings: S, texts: Texts<S>) {
  const values = Object.entries(settings).map(([key, { env, rule }]) => {
    const { data, error } = rule.safeParse(texts[key]);
    if (error) {
      throw new Error(`${env ?? key} ${sure(error.issues[0]).message}`);
    }
    return [key, data];
  });
  return Object.fromEntries(values) as Values<S>;
}
