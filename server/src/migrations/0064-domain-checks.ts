import { sql, type Kysely } from 'kysely';

export async function domainChecks(db: Kysely<unknown>) {
  await sql`
    -- What the last check of the domain of a sender found, for each mail service that sends from it.
    create table domain_checks (
      domain text not null,
      service text not null,
      result jsonb not null,
      checked_at timestamptz not null default now(),
      -- By part, such as dmarc: what the result was when someone dismissed the warning.
      dismissed jsonb not null default '{}',
      primary key (domain, service)
    )`.execute(db);
}
