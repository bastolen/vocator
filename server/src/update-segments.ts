import { parseArgs } from 'node:util';

import type { Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { createApp } from './app.ts';
import { describe } from './commands.ts';
import { config } from './config.ts';
import type { PluginRules } from './rule-query.ts';
import { createVault } from './secrets.ts';
import { updateAll } from './segment-updates.ts';
import { createSettings } from './settings.ts';
import { openDatabase } from './start.ts';
import { openTimeZone } from './time-zone.ts';

const help = `${describe('segment:update')}
Vocator never does this by itself, so run it as often as you like, for example with a cron job.

Usage:
  segment:update                 Update all segments
  segment:update "Name or ID"    Update one segment, and the ones that it has a rule about

Options:
  -h, --help  Show this text

It stops with an error when a segment could not be updated. The others are updated then.`;

/** The command `segment:update`. */
export async function updateSegments(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { help: { type: 'boolean', short: 'h' } },
  });
  if (values.help) {
    console.log(help);
    return true;
  }
  if (positionals.length > 1) {
    throw new Error('Give one segment, with quotes around a name of more words.');
  }
  const db = await openDatabase();
  const good = await runUpdates(db, positionals[0]);
  await db.destroy();
  return good;
}

/** Says for each segment what changed, without anything about a person. */
export async function runUpdates(db: Kysely<Database>, wanted?: string, log = console) {
  const only = wanted === undefined ? undefined : await findSegment(db, wanted);
  const rules: PluginRules = new Map();
  // Rules can be of a plugin, and those only come in when it starts.
  await createApp({ ...config, db, rules });
  const settings = createSettings(db, createVault(config.secret), config.env);
  const timeZone = await openTimeZone(settings).current();
  let good = true;
  let some = false;
  for await (const segment of updateAll(db, rules, timeZone, only)) {
    some = true;
    if (!('problem' in segment)) {
      const { name, people, joined, left } = segment;
      log.log(`${name}: ${people} in it, ${joined} joined, ${left} left`);
    } else if (segment.problem === 'busy') {
      log.log(`${segment.name}: skipped, because another update is busy with it`);
    } else {
      good = false;
      log.error(
        `${segment.name}: not updated, because nothing knows the rule "${segment.rule}". Is its plugin on?`,
      );
    }
  }
  if (!some) {
    log.log('There are no segments yet.');
  }
  return good;
}

async function findSegment(db: Kysely<Database>, wanted: string) {
  const segments = await db
    .selectFrom('segments')
    .select(['id', 'name'])
    .where('deletedAt', 'is', null)
    .execute();
  const same = (text: string) => text.toLowerCase() === wanted.trim().toLowerCase();
  const found = segments.find(({ id }) => same(id)) ?? segments.find(({ name }) => same(name));
  if (!found) {
    throw new Error(`There is no segment "${wanted}".`);
  }
  return found.id;
}
