import { sql, type Kysely } from 'kysely';

export async function mailSenders(db: Kysely<unknown>) {
  await sql`
    -- The mail services that someone set up. Their keys are in settings, as mail.<id>.
    create table mail_services (
      id text primary key,
      -- Such as mailjet. One of a plugin can be gone.
      kind text not null,
      -- Empty is the name of the kind.
      name text not null default '',
      created_at timestamptz not null default clock_timestamp()
    )`.execute(db);
  await sql`
    create table mail_senders (
      id uuid primary key default gen_random_uuid(),
      name text not null,
      address text not null,
      -- Empty is the one in .env.
      service text references mail_services on delete restrict,
      version integer not null default 1,
      created_at timestamptz not null default clock_timestamp()
    )`.execute(db);
  await sql`
    -- Only for a service that does not know the name of its DKIM record.
    alter table domain_checks add dkim_name text not null default ''`.execute(db);

  // Until now there was one of each. The services keep their id, so their reports still arrive.
  await sql`
    insert into mail_services (id, kind)
    select substr(name, 6), substr(name, 6) from settings
    where name in ('mail.smtp', 'mail.ses', 'mail.mailjet') or name like 'mail.plugin.%'`.execute(
    db,
  );
  const { rows } = await sql<{ from: string; service: string | null }>`
    select value ->> 'from' as from, (
      select id from mail_services where id = coalesce(
        (select value ->> 'id' from settings where name = 'mail.service'), 'smtp'
      )
    ) as service
    from settings where name = 'mail.sender'`.execute(db);
  for (const { from, service } of rows) {
    // As in .env: an address, or a name with one.
    const [, name = '', address = from] = from.match(/^(.*?)\s*<([^<>]+)>$/s) ?? [];
    const quoted = name.match(/^"(.*)"$/s)?.[1];
    const plain = quoted === undefined ? name : quoted.replace(/\\(.)/g, '$1');
    if (!service) {
      continue;
    }
    await sql`
      insert into mail_senders (name, address, service)
      values (${plain}, ${address}, ${service})`.execute(db);
  }
  await sql`delete from settings where name in ('mail.sender', 'mail.service')`.execute(db);
}
