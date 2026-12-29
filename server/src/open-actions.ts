import { sql } from 'kysely';

/** After so many days, nobody expects an email about an entry any more. */
export const retryDays = 7;

/** What did not happen yet, and what nobody is doing now. */
export const isOpen = sql<boolean>`(status in ('waiting', 'failed')
  or (status = 'running' and ran_at < now() - interval '10 minutes'))`;
