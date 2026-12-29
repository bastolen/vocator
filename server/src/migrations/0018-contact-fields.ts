import { sql, type Kysely } from 'kysely';

import { readyFields } from '../ready-fields.ts';

export async function contactFields(db: Kysely<unknown>) {
  await sql`
    create table contact_fields (
      id uuid primary key default uuidv7(),
      -- For emails, imports and other systems. It never changes, because those would stop working.
      name text not null unique check (name ~ '^[a-z][a-z0-9_]{0,59}$'),
      -- What people see. They can always change it.
      title text not null check (title <> ''),
      type text not null,
      description text not null default '',
      -- The heading on the contact page. Empty for the details at the top.
      section text not null default '',
      position integer not null default 0,
      required boolean not null default false,
      -- Helps to find duplicates. It does not refuse a value that is used twice.
      is_unique boolean not null default false,
      searchable boolean not null default false,
      sensitive boolean not null default false,
      least double precision,
      most double precision,
      max_length integer check (max_length > 0),
      -- A list of { label, value } for one choice and several choices.
      options jsonb not null default '[]',
      -- The type of a plugin on top of this one, such as hello:stars.
      plugin_type text,
      -- The id and the title of the plugin that added it. It stays when the plugin is gone.
      plugin text,
      plugin_title text,
      created_at timestamptz not null default now(),
      -- For 30 days someone can bring it back. The name stays taken until the values are erased.
      deleted_at timestamptz
    )`.execute(db);
  await sql`
    create function keep_field_name_and_type() returns trigger language plpgsql as $$
    begin
      raise exception 'The name and the type of a contact field never change.';
    end $$`.execute(db);
  await sql`
    create trigger keep_field_name_and_type before update on contact_fields
    for each row when (
      old.name <> new.name or old.type <> new.type
      or old.plugin_type is distinct from new.plugin_type
    )
    execute function keep_field_name_and_type()`.execute(db);

  // Every field that a plugin ever added, so one that people erased does not come back.
  await sql`create table plugin_contact_fields (name text primary key)`.execute(db);

  // The values by the name of the field. An empty field is not in it.
  await sql`
    alter table contacts
      add column fields jsonb not null default '{}' check (jsonb_typeof(fields) = 'object'),
      add column fields_search text not null default ''`.execute(db);
  await sql`create index on contacts using gin (fields jsonb_path_ops)`.execute(db);
  await sql`create index on contacts using gin (fields_search gin_trgm_ops)`.execute(db);

  // What the search box finds. A sensitive field is never in it, because finding someone by its value
  // gives the value away. Of an option, both the label and the value are in it.
  await sql`
    create function search_of_fields(given jsonb) returns text language sql stable as $$
      select coalesce(string_agg(lower(found.words), ' ' order by field.position, field.name), '')
      from contact_fields field
      cross join lateral (
        select string_agg(concat_ws(' ', one.value, option.value ->> 'label'), ' ') as words
        from jsonb_array_elements_text(
          case jsonb_typeof(given -> field.name)
            when 'array' then given -> field.name
            else jsonb_build_array(given -> field.name)
          end
        ) one(value)
        left join jsonb_array_elements(field.options) option on option.value ->> 'value' = one.value
      ) found
      where given ? field.name
        and field.searchable and not field.sensitive and field.deleted_at is null
    $$`.execute(db);
  await sql`
    create function fill_fields_search() returns trigger language plpgsql as $$
    begin
      new.fields_search := search_of_fields(new.fields);
      return new;
    end $$`.execute(db);
  await sql`
    create trigger contacts_fields_search before insert or update of fields on contacts
    for each row execute function fill_fields_search()`.execute(db);

  for (const [index, { name, title, type, options }] of readyFields.entries()) {
    await sql`
      insert into contact_fields (name, title, type, options, position)
      values (${name}, ${title}, ${type}, ${JSON.stringify(options)}::jsonb, ${index + 1})`.execute(
      db,
    );
  }
}
