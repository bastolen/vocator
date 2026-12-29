import { sql } from 'kysely';

import { addEvent } from '../../contact-events.ts';
import { addExampleFields, findExampleFields, makeValues } from '../fields.ts';
import type { Tool } from '../tool.ts';

/** Who did it, in the timeline. */
const plugin = 'Example data';

export default {
  title: 'Contact fields',
  description: 'For the example contacts.',
  order: 1.5,
  count: 1000,
  /** Only for contacts that the tool "Contacts" made, and each of them once. */
  async add(db, count) {
    return db.transaction().execute(async (transaction) => {
      await addExampleFields(transaction);
      const fields = await findExampleFields(transaction);
      const names = fields.map(({ name }) => name);
      const contacts = await transaction
        .selectFrom('contacts')
        .select(['id', 'createdAt', 'phone', 'fields'])
        .where(
          sql<boolean>`(email ~ '^(contact|family)\\.[0-9a-f]{12}@example\\.com$'
            or external_id ~ '^EX-[0-9a-f]{12}$')
            and not fields ?| ${names}::text[]
            and not exists (
              select from contact_events
              where contact_id = contacts.id and details ->> 'plugin' = ${plugin}
            )`,
        )
        .orderBy('createdAt', 'desc')
        .limit(count)
        .forUpdate()
        .execute();
      for (const { id: contactId, fields: own, ...person } of contacts) {
        const values = makeValues(fields, { ...person, ...own });
        await transaction
          .updateTable('contacts')
          .set({
            fields: sql`${JSON.stringify(values)}::jsonb || fields`,
            changedAt: sql`now()`,
          })
          .where('id', '=', contactId)
          .execute();
        const changes = fields.flatMap(({ name, sensitive }) =>
          name in values ? [[name, sensitive ? null : [null, values[name]]] as const] : [],
        );
        const details = { plugin, fields: Object.fromEntries(changes) };
        await addEvent(transaction, { contactId, kind: 'contact.changed', details });
      }
      return contacts.length;
    });
  },
} satisfies Tool;
