import { sql, type Generated, type Kysely } from 'kysely';

import type { ActivityEntry, Database } from '@vocator/plugin-kit/server';

import type { Plugin } from './plugins.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    activity: {
      id: Generated<string>;
      at: Generated<Date>;
      kind: string;
      userId: string | null;
      userName: string | null;
      subjectId: string | null;
      subjectName: string | null;
      details: Record<string, unknown>;
      address: string | null;
    };
  }
}

/**
 * Everything that Vocator itself writes down, in the order of the filter. For a new kind, add a line
 * here and its words to web/src/activity-words.ts. TypeScript says when those are
 * missing. The kinds of plugins look like `hello:greeted`.
 */
export const kinds = [
  'login.in',
  'login.passkey',
  'login.failed',
  'login.out',
  'login.ended',
  'password.changed',
  'password.asked',
  'password.link',
  'password.reset',
  'step.on',
  'step.off',
  'step.reset',
  'step.codes',
  'passkey.added',
  'passkey.renamed',
  'passkey.removed',
  'user.first',
  'user.admin',
  'user.invited',
  'user.joined',
  'user.changed',
  'user.role',
  'user.off',
  'user.on',
  'user.deleted',
  'request.made',
  'request.withdrawn',
  'request.approved',
  'request.declined',
  'role.made',
  'role.changed',
  'role.deleted',
  'access.on',
  'access.off',
  'access.list',
  'access.source',
  'email.made',
  'email.copied',
  'email.published',
  'email.restored',
  'email.tested',
  'email.sent',
  'email.link-fixed',
  'email.deleted',
  'broadcast.sent',
  'broadcast.planned',
  'broadcast.paused',
  'broadcast.continued',
  'broadcast.stopped',
  'picture.added',
  'picture.changed',
  'picture.deleted',
  'file.added',
  'file.changed',
  'file.hidden',
  'file.shown',
  'file.deleted',
  'theme.added',
  'theme.replaced',
  'theme.default',
  'theme.deleted',
  'template.made',
  'template.deleted',
  'mail.changed',
  'mail.pace',
  'mail.limit',
  'test-mode.on',
  'test-mode.off',
  'test-mode.addresses',
  'test-mode.data',
  'mail.following',
  'mail.reports',
  'mail.mailbox.changed',
  'mail.mailbox.deleted',
  'mail.dkim',
  'mail.warning',
  'mail.service.added',
  'mail.service.changed',
  'mail.service.deleted',
  'mail.sender.added',
  'mail.sender.changed',
  'mail.sender.deleted',
  'mail.sender.default',
  'general.time-zone',
  'general.country',
  'general.form-websites',
  'general.allowed-hosts',
  'general.unsubscribe-line',
  'general.dot-on',
  'general.dot-off',
  'tracking.on',
  'tracking.off',
  'tracking.websites',
  'tracking.own-views',
  'tracking.mode',
  'tracking.ignored',
  'tracking.per-address',
  'tracking.per-visitor',
  'tracking.visit-days',
  'tracking.visitor-days',
  'tracking.bottom',
  'tracking.links',
  'tracking.downloads',
  'tracking.searches',
  'tracking.search-words',
  'tracking.key',
  'tracking.key-deleted',
  'pages.address',
  'pages.tag-manager',
  'pages.tag-manager-deleted',
  'pattern.made',
  'pattern.renamed',
  'pattern.published',
  'pattern.link-fixed',
  'pattern.discarded',
  'pattern.deleted',
  'form.made',
  'form.copied',
  'form.renamed',
  'form.described',
  'form.published',
  'form.own-html',
  'form.discarded',
  'form.deleted',
  'entry.not-spam',
  'entry.deleted',
  'entry.exported',
  'entry.kept',
  'campaign.made',
  'campaign.copied',
  'campaign.renamed',
  'campaign.deleted',
  'campaign.live',
  'campaign.stopped',
  'campaign.planned',
  'campaign.unplanned',
  'campaign.live-planned',
  'campaign.ended',
  'campaign.paused',
  'campaign.paused-itself',
  'campaign.continued',
  'campaign.failed-again',
  'campaign.failed-skipped',
  'campaign.failed-ended',
  'page.made',
  'page.copied',
  'page.renamed',
  'page.moved',
  'page.published',
  'page.unpublished',
  'page.home',
  'page.not-home',
  'page.discarded',
  'page.deleted',
  'contact.deleted',
  'contact.visits',
  'contact.blocked',
  'contact.unblocked',
  'contact.merged',
  'contact.imported',
  'contact.exported',
  'field.made',
  'field.changed',
  'field.deleted',
  'field.restored',
  'field.erased',
  'field.moved',
  'field-group.made',
  'field-group.renamed',
  'field-group.deleted',
  'duplicates.made',
  'duplicates.changed',
  'duplicates.deleted',
  'score.made',
  'score.changed',
  'score.deleted',
  'segment.made',
  'segment.changed',
  'segment.copied',
  'segment.deleted',
  'category.made',
  'category.changed',
  'category.deleted',
  'category.added',
  'category.removed',
  'bin.restored',
  'bin.erased',
  'bin.cleaned',
  'app.made',
  'app.changed',
  'app.key',
  'app.deleted',
  'app.connected',
  'app.disconnected',
  'plugin.added',
  'plugin.updated',
  'plugin.removed',
] as const;

export type Kind = (typeof kinds)[number];

export interface Entry extends ActivityEntry {
  kind: Kind | `${string}:${string}`;
}

/**
 * Writes down what someone did, for administrators to read. Give it the transaction of the change,
 * so there is never one without the other. Never put a password, link or code in it. Returns the id.
 */
export async function record(db: Kysely<Database>, entry: Entry) {
  const { id } = await db
    .insertInto('activity')
    .values(await toRow(db, entry))
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

/** The names are copied, so an entry still says who it was after someone is deleted. */
export async function toRow(
  db: Kysely<Database>,
  { kind, userId, subject, details = {}, address }: Entry,
) {
  const user =
    userId &&
    (await db.selectFrom('users').select('name').where('id', '=', userId).executeTakeFirst());
  return {
    kind,
    userId: userId ?? null,
    userName: user ? user.name : null,
    subjectId: subject?.id ?? null,
    subjectName: subject?.name ?? null,
    details,
    address: address ?? null,
  };
}

/** The fields that are different, as `[old, new]`. */
export function changes<T extends object>(before: T, after: T) {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])] as (keyof T)[];
  return Object.fromEntries(
    keys
      .filter((key) => before[key] !== after[key])
      .map((key) => [key, [before[key] ?? null, after[key] ?? null]]),
  );
}

/**
 * Plugins are added and removed while Vocator is not looking, so this compares them with the last
 * start. Nobody knows who did it. The very first time it only remembers which ones there are.
 */
export async function recordPlugins(db: Kysely<Database>, installed: Plugin[]) {
  type Known = Pick<Plugin, 'packageName' | 'title' | 'version'>;
  const now: Known[] = installed.map(({ packageName, title, version }) => ({
    packageName,
    title,
    version,
  }));
  await db.transaction().execute(async (transaction) => {
    // Two copies of Vocator that start together would otherwise both write it down.
    await sql`lock table known_plugins in share row exclusive mode`.execute(transaction);
    const { rows } = await sql<{ plugins: Known[] }>`select plugins from known_plugins`.execute(
      transaction,
    );
    await sql`
      insert into known_plugins (plugins) values (${JSON.stringify(now)}::jsonb)
      on conflict (only_one) do update set plugins = excluded.plugins`.execute(transaction);
    if (!rows[0]) {
      return;
    }

    const before = new Map(rows[0].plugins.map((plugin) => [plugin.packageName, plugin]));
    const write = (kind: Kind, { title }: Known, version: unknown) =>
      record(transaction, { kind, subject: { name: title }, details: { version } });
    for (const plugin of now) {
      const old = before.get(plugin.packageName);
      before.delete(plugin.packageName);
      if (!old) {
        await write('plugin.added', plugin, plugin.version);
      } else if (old.version !== plugin.version) {
        await write('plugin.updated', plugin, [old.version, plugin.version]);
      }
    }
    for (const plugin of before.values()) {
      await write('plugin.removed', plugin, plugin.version);
    }
  });
}

/** Refuses a number of days that would keep nothing, or that is not a number. */
export function checkActivityDays(days: number) {
  if (!Number.isSafeInteger(days) || days < 1) {
    throw new Error('Set ACTIVITY_DAYS to a whole number of days, 1 or more, or leave it out.');
  }
}

/** Entries hold names and addresses, so they do not stay forever. */
export async function forgetActivity(db: Kysely<Database>, days: number) {
  await sql`delete from activity where at < now() - ${days} * interval '1 day'`.execute(db);
}
