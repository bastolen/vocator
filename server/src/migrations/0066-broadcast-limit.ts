import { sql, type Kysely } from 'kysely';

export async function broadcastLimit(db: Kysely<unknown>): Promise<void> {
  await sql`
    alter table broadcasts
      -- How many people were left out at the start, because they got enough marketing emails.
      add limited integer not null default 0`.execute(db);
}
