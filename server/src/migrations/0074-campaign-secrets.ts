import { sql, type Kysely } from 'kysely';

export async function campaignSecrets(db: Kysely<unknown>) {
  // The keys that a campaign sends to other systems. The campaign itself only has the id, so nobody who
  // can see a campaign can read a key.
  await sql`
    create table campaign_secrets (
      id uuid primary key,
      -- Encrypted with SECRET.
      value text not null,
      -- The address that it is for, as someone typed it. It never goes to another one.
      address text not null,
      created_at timestamptz not null default now()
    )`.execute(db);
}
