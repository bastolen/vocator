import { sql, type Kysely } from 'kysely';

export async function campaignSpam(db: Kysely<unknown>) {
  // Suspected spam has no contact, so a run on its route belongs to the entry, and goes away with it.
  for (const table of ['campaign_runs', 'campaign_kept_starts']) {
    await sql`
      alter table ${sql.table(table)}
        alter contact_id drop not null,
        add entry_id uuid references form_entries on delete cascade,
        add check (num_nonnulls(contact_id, entry_id) = 1)`.execute(db);
    await sql`create index on ${sql.table(table)} (entry_id)`.execute(db);
  }
  // Someone said that it is not spam, and that it starts no campaign. Giving it to a contact can be
  // tried again later, so this has to stay.
  await sql`alter table form_entries add no_campaigns boolean not null default false`.execute(db);
  // Only contacts that are gone count, and not spam that was cleaned up.
  await sql`
    create or replace function count_gone_runs() returns trigger language plpgsql as $$
    begin
      if old.contact_id is not null then
        update campaign_versions set gone = gone + 1 where id = old.version_id;
      end if;
      return null;
    end $$`.execute(db);
}
