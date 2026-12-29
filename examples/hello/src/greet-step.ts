import type { Kysely } from 'kysely';
import { z } from 'zod';

import type { CampaignStep, Database } from '@vocator/plugin-kit/server';

/** A step for campaigns that greets the contact. It is not finished while someone still writes. */
const Settings = z.object({ words: z.string().max(100).default('') });

type Greet = (
  db: Kysely<Database>,
  contactIds: string[],
  event: { detail: string; why: string },
) => Promise<void>;

export const greetStep = (greet: Greet): CampaignStep<z.infer<typeof Settings>> => ({
  settings: Settings,

  // Vocator shows this at the step when someone checks the campaign.
  findProblems: ({ words }) =>
    words.trim()
      ? []
      : [{ text: 'Write what to say.', texts: { nl: 'Schrijf wat je wilt zeggen.' } }],

  // Vocator calls this when it is the turn of someone. After an error it tries again later.
  async run({ words }, { db, contactId, campaign }) {
    const why = `Campaign ${campaign.name}`;
    await db
      .transaction()
      .execute((transaction) => greet(transaction, [contactId], { detail: words, why }));
  },

  // Vocator shows this when someone tests the campaign. Nobody is greeted then.
  test: async ({ words }) => ({
    text: `Greets with "${words}"`,
    texts: { nl: `Groet met "${words}"` },
  }),
});
