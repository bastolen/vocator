import { sql, type ColumnType, type Generated, type Kysely } from 'kysely';

import type { Database, Migrations } from '@vocator/plugin-kit/server';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    /** What the plugin did or heard, to see on a screen that each part works. */
    testPluginLog: {
      id: Generated<string>;
      at: Generated<Date>;
      /** The function of `PluginContext` that it is about, such as `whenEmailSent`. */
      hook: string;
      contactId: string | null;
      userId: string | null;
      detail: string | null;
    };
    testPluginPoints: {
      contactId: string;
      points: number;
      reason: string;
      at: Generated<Date>;
    };
    /** What the mail provider kept instead of sending it. */
    testPluginEmails: {
      id: Generated<string>;
      at: Generated<Date>;
      recipient: string;
      subject: string;
      /** It is in the bin. */
      deletedAt: ColumnType<Date | null, never, Date | null>;
      /** Whether the provider may follow opens. */
      countsOpens: Generated<boolean>;
      /** What an open has to give back, when Vocator only counts totals. */
      openCode: string | null;
    };
    testPluginReports: { id: Generated<boolean>; address: string };
    testPluginSettings: { id: Generated<boolean>; spamWord: string };
    /** Items that people can put in categories. */
    testPluginThings: { id: Generated<string>; name: string };
  }
}

export const migrations: Migrations = {
  '0001-log': async (db) => {
    await sql`
      create table test_plugin_log (
        id uuid primary key default uuidv7(),
        at timestamptz not null default now(),
        hook text not null,
        contact_id uuid references contacts on delete cascade,
        user_id uuid references users on delete set null,
        detail text
      )`.execute(db);
    await sql`create index on test_plugin_log (contact_id, hook)`.execute(db);
    await sql`
      create table test_plugin_points (
        contact_id uuid primary key references contacts on delete cascade,
        points int not null,
        reason text not null,
        at timestamptz not null default now()
      )`.execute(db);
  },
  '0002-emails': async (db) => {
    await sql`
      create table test_plugin_emails (
        id uuid primary key default uuidv7(),
        at timestamptz not null default now(),
        recipient text not null,
        subject text not null
      )`.execute(db);
    await sql`
      create table test_plugin_reports (
        id boolean primary key default true check (id),
        address text not null
      )`.execute(db);
  },
  '0003-settings': async (db) => {
    await sql`
      create table test_plugin_settings (
        id boolean primary key default true check (id),
        spam_word text not null
      )`.execute(db);
    await sql`insert into test_plugin_settings (spam_word) values ('test-plugin-spam')`.execute(db);
  },
  '0004-things': async (db) => {
    await sql`
      create table test_plugin_things (
        id uuid primary key default uuidv7(),
        name text not null
      )`.execute(db);
    await sql`insert into test_plugin_things (name) values ('First test item')`.execute(db);
  },
  '0005-bin': async (db) => {
    await sql`alter table test_plugin_emails add deleted_at timestamptz`.execute(db);
  },
  '0006-opens': async (db) => {
    await sql`
      alter table test_plugin_emails
        add column counts_opens boolean not null default false,
        add column open_code text`.execute(db);
  },
};

/** Writes in the log of the plugin. Without the contact, when that is gone by then. */
export async function log(
  db: Kysely<Database>,
  hook: string,
  about: { contactId?: string | null; userId?: string; detail?: string } = {},
) {
  const { contactId = null, userId = null, detail = null } = about;
  await sql`
    insert into test_plugin_log (hook, contact_id, user_id, detail) values (
      ${hook}, (select id from contacts where id = ${contactId}::uuid), ${userId}, ${detail}
    )`.execute(db);
}

export const readSettings = (db: Kysely<Database>) =>
  db.selectFrom('testPluginSettings').select('spamWord').executeTakeFirstOrThrow();

export const levelOf = (points: number) => (points >= 5 ? 'high' : 'low');

export async function pointsOf(db: Kysely<Database>, contactId: string) {
  const row = await db
    .selectFrom('testPluginPoints')
    .select('points')
    .where('contactId', '=', contactId)
    .executeTakeFirst();
  return row?.points ?? 0;
}

/** Adds points, and gives how many there are now. */
export async function addPoints(
  db: Kysely<Database>,
  contactId: string,
  points: number,
  reason: string,
) {
  const row = await db
    .insertInto('testPluginPoints')
    .values({ contactId, points, reason })
    .onConflict((conflict) =>
      conflict.column('contactId').doUpdateSet({
        points: sql<number>`test_plugin_points.points + excluded.points`,
        reason,
        at: new Date(),
      }),
    )
    .returning('points')
    .executeTakeFirstOrThrow();
  return row.points;
}
