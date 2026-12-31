import { Router } from 'express';
import type { Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext, User } from '@vocator/plugin-kit/server';

import type { PlannedBroadcast, ReadPlannedBroadcasts } from './broadcast-planned.ts';
import type { PlannedStep, ReadPlannedSteps } from './campaign-planned.ts';
import { currentId, noContact } from './contacts.ts';
import type { PlannedByPlugin, PluginPlanned } from './plugin-planned.ts';

export type Planned = PlannedStep | PlannedBroadcast;

/** Where what is planned comes from. */
export interface PlannedFrom {
  campaigns: { readPlanned: ReadPlannedSteps };
  broadcasts: { readPlanned: ReadPlannedBroadcasts };
}

/** What is going to happen with a contact, the soonest first, as far as this person may see it. */
export async function readPlanned(
  db: Kysely<Database>,
  user: Pick<User, 'may'>,
  contactId: string,
  { campaigns, broadcasts }: PlannedFrom,
): Promise<Planned[]> {
  const all: Planned[] = [
    ...(user.may('campaigns.view') ? await campaigns.readPlanned(db, user, contactId) : []),
    ...(user.may('emails.view') ? await broadcasts.readPlanned(db, user, contactId) : []),
  ];
  return inOrder(all);
}

/** The soonest first. Those without a time come last. */
function inOrder<Item extends { at: Date | null }>(all: Item[]) {
  const timeOf = ({ at }: Item) => at?.getTime() ?? Infinity;
  return all.toSorted((one, other) =>
    timeOf(one) === timeOf(other) ? 0 : timeOf(one) - timeOf(other),
  );
}

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  from: PlannedFrom;
  plugins: Pick<PluginPlanned, 'readPlanned'>;
}

/** What is going to happen with a contact, at `/auth/api/contacts/<id>/planned`. */
export function plannedRouter({ db, allow, from, plugins }: Options) {
  const router = Router();
  router.get('/:id/planned', allow('contacts.view'), async ({ user, params }, response) => {
    const { id } = z.object({ id: z.uuid() }).parse(params);
    const contact = await db
      .selectFrom('contacts')
      .select('id')
      .where('id', '=', await currentId(db, id))
      .where(user.reach('contacts.view', 'contacts.ownerId'))
      .executeTakeFirst();
    if (!contact) {
      throw noContact();
    }
    const all: (Planned | PlannedByPlugin)[] = [
      ...(await readPlanned(db, user, contact.id, from)),
      ...(await plugins.readPlanned(db, user, contact.id)),
    ];
    response.json(inOrder(all));
  });
  return router;
}
