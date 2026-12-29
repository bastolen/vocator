import { sql, type Kysely } from 'kysely';

export async function contactFieldGroups(db: Kysely<unknown>) {
  await sql`
    create table contact_field_groups (
      id uuid primary key default uuidv7(),
      -- Empty for the first group of Vocator, until someone renames it. It shows as "Details" in the
      -- language of whoever looks.
      title text not null default '',
      position integer not null
    )`.execute(db);
  await sql`insert into contact_field_groups (position) values (1)`.execute(db);

  // The headings that people typed, in the order that they had on the contact page. One that only has
  // deleted fields does not become a group.
  await sql`
    insert into contact_field_groups (title, position)
    select section, 1 + row_number() over (order by min(position), section)
    from contact_fields where section <> '' and deleted_at is null
    group by section`.execute(db);

  await sql`
    alter table contact_fields add column group_id uuid references contact_field_groups`.execute(
    db,
  );
  await sql`
    update contact_fields set group_id = coalesce(
      (select id from contact_field_groups own where own.title = section and section <> ''),
      (select id from contact_field_groups order by position limit 1)
    )`.execute(db);
  await sql`alter table contact_fields alter column group_id set not null`.execute(db);
  await sql`alter table contact_fields drop column section`.execute(db);
  await sql`create index on contact_fields (group_id)`.execute(db);

  // Where the fields that every contact has are, between the others.
  await sql`
    create table standard_contact_fields (
      name text primary key,
      group_id uuid not null references contact_field_groups,
      position integer not null
    )`.execute(db);
  await sql`
    insert into standard_contact_fields (name, group_id, position)
    select name, (select id from contact_field_groups order by position limit 1), place
    from unnest(array['first_name', 'last_name', 'email', 'phone', 'external_id'])
      with ordinality one(name, place)`.execute(db);
  await sql`update contact_fields set position = position + 5`.execute(db);
}
