import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { CampaignRun, CampaignStep, Database } from '@vocator/plugin-kit/server';

import { pointsOf } from './store.ts';

const PointsSettings = z.object({
  points: z.number().int().min(1).max(100).default(1),
  reason: z.string().max(100).default(''),
});

type Give = (
  db: Kysely<Database>,
  contactId: string,
  given: { points: number; reason: string; why: string },
) => Promise<unknown>;

/** A step that does something. `give` starts no campaigns, or one could start itself forever. */
export const pointsStep = (give: Give): CampaignStep<z.infer<typeof PointsSettings>> => ({
  settings: PointsSettings,
  findProblems: ({ reason }) =>
    reason.trim() ? [] : [{ text: 'Write a reason.', texts: { nl: 'Schrijf een reden.' } }],
  async run({ points, reason }, { db, contactId, campaign }) {
    const why = `Campaign ${campaign.name}`;
    await db
      .transaction()
      .execute((transaction) => give(transaction, contactId, { points, reason, why }));
  },
  test: async ({ points }) => ({
    text: `Gives ${points} test points`,
    texts: { nl: `Geeft ${points} testpunten` },
  }),
});

const EnoughSettings = z.object({
  least: z.number().int().min(0).max(1000).default(1),
  /** A field that has to be filled in too, such as `contact:city`. Empty for none. */
  field: z.string().max(200).default(''),
});
type EnoughSettings = z.infer<typeof EnoughSettings>;

/** What the contact, or the start of the campaign, has in this field. */
async function valueOf(field: string, { db, contactId, values }: CampaignRun) {
  if (!field.startsWith('contact:')) {
    return values[field];
  }
  const name = field.slice('contact:'.length);
  const { rows } = await sql<{ value: unknown }>`
    select fields -> ${name} as value
    from contacts where id = ${contactId}`.execute(db);
  return rows[0]?.value;
}

async function choosePath({ least, field }: EnoughSettings, run: CampaignRun) {
  const isFilled = !field || Boolean(await valueOf(field, run));
  return isFilled && (await pointsOf(run.db, run.contactId)) >= least ? 'yes' : 'no';
}

/** A step that splits, and that needs a field. */
export const enoughStep: CampaignStep<EnoughSettings> = {
  settings: EnoughSettings,
  findProblems: async ({ field }, { fields }) =>
    !field || fields.some(({ id }) => id === field)
      ? []
      : [{ text: 'Choose another field.', texts: { nl: 'Kies een ander veld.' } }],
  uses: ({ field }) => (field.startsWith('contact:') ? [{ type: 'field', id: field }] : []),
  paths: () => ['yes', 'no'],
  run: async (settings, run) => ({ path: await choosePath(settings, run) }),
  test: async (settings, run) => ({ path: await choosePath(settings, run) }),
};
