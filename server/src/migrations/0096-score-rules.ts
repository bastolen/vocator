import { sql, type Kysely } from 'kysely';

export async function scoreRules(db: Kysely<unknown>) {
  await sql`
    create table score_rules (
      id uuid primary key default uuidv7(),
      score_id uuid not null references scores on delete cascade,
      -- Such as email:clicked, or shop:ordered for one of a plugin.
      kind text not null,
      -- Which ones count, in the same form as in a rule of a segment.
      details jsonb not null default '{}',
      points integer not null check (points <> 0),
      often text not null check (often in ('every', 'day', 'once')),
      created_at timestamptz not null default now()
    )`.execute(db);
  await sql`create index on score_rules (kind)`.execute(db);
  await sql`create index on score_rules (score_id)`.execute(db);

  // Whether a rule counted already for someone. Only for rules that do not count every time.
  await sql`
    create table score_rule_contacts (
      rule_id uuid not null references score_rules on delete cascade,
      contact_id uuid not null references contacts on delete cascade,
      -- The last day that it counted.
      day date not null,
      primary key (rule_id, contact_id)
    )`.execute(db);
  await sql`create index on score_rule_contacts (contact_id)`.execute(db);
}
