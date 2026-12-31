import { z } from 'zod';

/** What people did with an email, for the requests that give it. */
export const Totals = z.object({
  sent: z.int().describe('How many emails went out.'),
  arrived: z
    .int()
    .nullable()
    .describe(
      'How many arrived and did not come back later. Empty when the mail service told nothing.',
    ),
  opened: z.int().nullable().describe('How many were opened. Empty when opens are not counted.'),
  clicked: z
    .int()
    .nullable()
    .describe('In how many a person clicked a link. Empty when clicks are not counted.'),
  bounced: z.int().describe('How many did not arrive, as far as Vocator knows.'),
  spam: z
    .int()
    .describe('How many were marked as spam. Not every mail service or inbox tells this.'),
  unsubscribed: z.int().describe('How many people unsubscribed with this email.'),
});

export const exampleTotals = {
  ...{ sent: 80, arrived: 78, opened: 41, clicked: 12 },
  ...{ bounced: 1, spam: 0, unsubscribed: 1 },
};
