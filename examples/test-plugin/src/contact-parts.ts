import { sql } from 'kysely';

import type { NewContactField, PluginContext } from '@vocator/plugin-kit/server';

import { log } from './store.ts';

const options = [
  { label: 'Red', value: 'red' },
  { label: 'Blue', value: 'blue' },
];

/** One field of every type, and one with the type of this plugin. */
const fields: Pick<
  NewContactField,
  'name' | 'type' | 'title' | 'options' | 'fieldType' | 'isUnique'
>[] = [
  { name: 'text', type: 'text', title: 'Test text' },
  { name: 'long_text', type: 'long-text', title: 'Test long text' },
  { name: 'number', type: 'number', title: 'Test number', isUnique: true },
  { name: 'date', type: 'date', title: 'Test date' },
  { name: 'date_time', type: 'date-time', title: 'Test date and time' },
  // `holdBackEmails` in server.ts looks at this one.
  { name: 'hold', type: 'yes-no', title: 'Test: hold back emails' },
  { name: 'choice', type: 'choice', title: 'Test choice', options },
  { name: 'choices', type: 'choices', title: 'Test choices', options },
  { name: 'email', type: 'email', title: 'Test email address' },
  { name: 'phone', type: 'phone', title: 'Test phone number' },
  { name: 'url', type: 'url', title: 'Test website' },
  { name: 'percent', type: 'number', title: 'Test percentage', fieldType: 'percent' },
];

export async function addContactFields({ addContactField, checkFieldType }: PluginContext) {
  checkFieldType('percent', (percent: number) => {
    if (percent < 0 || percent > 100) {
      throw new Error('A percentage is from 0 to 100.');
    }
    return Math.round(percent);
  });
  for (const { name, ...field } of fields) {
    await addContactField({
      ...{ ...field, name: `test_plugin_${name}`, group: 'Test plugin' },
      description: 'Of the test plugin.',
      searchable: field.type === 'text',
    });
  }
}

/** One rule for every kind of value, and one that counts. */
export function addRules({ addContactRule, addContactEventRule }: PluginContext) {
  addContactRule(
    'points',
    (contact) => sql`
      coalesce((select points from test_plugin_points where contact_id = ${contact}), 0)`,
  );
  addContactRule(
    'reason',
    (contact) => sql`(select reason from test_plugin_points where contact_id = ${contact})`,
  );
  addContactRule(
    'day',
    (contact) => sql`(select at::date from test_plugin_points where contact_id = ${contact})`,
  );
  addContactRule(
    'at',
    (contact) => sql`(select at from test_plugin_points where contact_id = ${contact})`,
  );
  addContactRule(
    'any',
    (contact) => sql`
      exists (select from test_plugin_points where contact_id = ${contact} and points > 0)`,
  );
  addContactRule(
    'level',
    (contact) => sql`
      (select case when points >= 5 then 'high' else 'low' end
      from test_plugin_points where contact_id = ${contact})`,
  );
  addContactEventRule('got', {
    find: ({ reason }) => sql`
      select contact_id, at from test_plugin_log where hook = 'points' and contact_id is not null
        and ${reason ? sql`detail = any(${reason})` : sql`true`}`,
    options: async (db) => {
      const { rows } = await sql<{ value: string; label: string }>`
        select distinct detail as value, detail as label from test_plugin_log
        where hook = 'points' and detail <> '' order by detail limit 100`.execute(db);
      return { reason: rows };
    },
  });
}

/** Duplicates, imports, exports and what happens when two contacts become one. */
export function addForContacts({
  addComparison,
  addImportSource,
  addExportFormat,
  whenContactsMerge,
}: PluginContext) {
  // "Anna" and "Onno" are the same here, so it is easy to see that it works.
  const consonants = (value: string) => value.toLowerCase().replaceAll(/[aeiou\s]/g, '');
  addComparison('consonants', {
    keys: (value) => [consonants(value)],
    same: (one, other) => consonants(one) === consonants(other),
  });

  addImportSource('people', {
    read: async ({ user }) => ({
      name: `Test people for ${user.name}`,
      columns: ['Email', 'First name', 'Test number', 'Test choices'],
      // Part by part, as from a system with many people.
      rows: (async function* () {
        yield ['test-one@example.com', 'One', 1, ['red']];
        yield ['test-two@example.com', 'Two', 2, null];
      })(),
    }),
  });

  addExportFormat('lines', async function* ({ columns, rows }) {
    yield `${columns.map(({ title }) => title).join(' | ')}\n`;
    for await (const row of rows) {
      yield `${row.map((value) => String(value ?? '')).join(' | ')}\n`;
    }
  });

  whenContactsMerge(async (db, { oldId, contactId }) => {
    await sql`
      insert into test_plugin_points (contact_id, points, reason, at)
      select ${contactId}, points, reason, at from test_plugin_points where contact_id = ${oldId}
      on conflict (contact_id) do update
        set points = test_plugin_points.points + excluded.points`.execute(db);
    await db
      .updateTable('testPluginLog')
      .set({ contactId })
      .where('contactId', '=', oldId)
      .execute();
    await log(db, 'whenContactsMerge', { contactId });
  });
}
