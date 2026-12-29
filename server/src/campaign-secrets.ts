import type { Router } from 'express';
import { sql, type Generated, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext } from '@vocator/plugin-kit/server';

import { SystemSettings } from './campaign-content.ts';
import type { Vault } from './secrets.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    campaignSecrets: { id: string; value: string; address: string; createdAt: Generated<Date> };
  }
}

/**
 * The keys that a campaign sends to other systems, such as in the header `Authorization`. They go in, and
 * never come out again: a campaign only has the id. Each belongs to the address that was there when
 * someone filled it in. Otherwise whoever may edit campaigns could send a key to an address of their own.
 */

const NewSecret = z.object({
  value: z
    .string()
    .trim()
    .min(1)
    .max(5000)
    // Only what can be in a header.
    .regex(/^[\t\x20-\x7e\xa0-\xff]+$/),
  address: SystemSettings.shape.address,
});

/** The address as someone typed it, with the merge tags in it. */
export const keyOfAddress = (address: SystemSettings['address']) =>
  address
    .map((part) => (part.type === 'text' ? part.text : `{{${part.field}|${part.fallback}}}`))
    .join('')
    .trim();

export function addSecretRoutes(
  router: Router,
  { db, allow, vault }: { db: Kysely<Database>; allow: PluginContext['allow']; vault: Vault },
) {
  router.post('/secrets', allow('campaigns.edit'), async ({ body }, response) => {
    const { value, address } = NewSecret.parse(body);
    const id = crypto.randomUUID();
    await forgetUnused(db);
    await db
      .insertInto('campaignSecrets')
      .values({ id, value: await vault.encrypt(value), address: keyOfAddress(address) })
      .execute();
    response.status(201).json({ id });
  });
}

/** The key with this id, when it belongs to this address. */
export async function findSecret(
  db: Kysely<Database>,
  id: string,
  address: SystemSettings['address'],
) {
  const secret = await db
    .selectFrom('campaignSecrets')
    .select(['value', 'address'])
    .where('id', '=', id)
    .executeTakeFirst();
  return secret?.address === keyOfAddress(address) ? secret.value : undefined;
}

/** Deletes the keys that no campaign has any more. A new one can still be on its way into a draft. */
export const forgetUnused = (db: Kysely<Database>) =>
  db
    .deleteFrom('campaignSecrets')
    .where('createdAt', '<', sql<Date>`now() - interval '1 day'`)
    .where(
      sql<boolean>`not exists (select from campaigns where position(campaign_secrets.id::text in draft::text) > 0)`,
    )
    .where(
      sql<boolean>`not exists (select from campaign_versions where position(campaign_secrets.id::text in content::text) > 0)`,
    )
    .execute();
