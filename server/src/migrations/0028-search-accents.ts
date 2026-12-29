import { sql, type Kysely } from 'kysely';

export async function searchAccents(db: Kysely<unknown>) {
  // Small letters without accents, so "jose" and "José" find each other. It does the same as
  // `simpleText` in `fuzzy.ts`, but spaces and punctuation stay, because people search with them too.
  await sql`
    create function search_text(given text) returns text
    language sql immutable strict parallel safe as $$
      select normalize(
        replace(replace(replace(replace(
          translate(
            lower(regexp_replace(
              normalize(given, NFKD),
              '[\\u0300-\\u036f\\u0591-\\u05bd\\u05bf-\\u05c7\\u064b-\\u0655\\u0670]', '', 'g'
            )),
            'øłđðħıς', 'olddhiσ'
          ),
          'ß', 'ss'), 'æ', 'ae'), 'œ', 'oe'), 'þ', 'th'),
        NFC
      )
    $$`.execute(db);
  await sql`
    alter table contacts alter column search set expression as (
      search_text(
        coalesce(first_name, '') || ' ' || coalesce(last_name, '') || ' ' ||
        coalesce(email, '') || ' ' || coalesce(external_id, '') || ' ' ||
        coalesce(phone, '') || ' ' || regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g')
      )
    )`.execute(db);

  await sql`
    create or replace function search_of_fields(given jsonb) returns text language sql stable as $$
      select coalesce(string_agg(search_text(found.words), ' ' order by field.position, field.name), '')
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
  await sql`update contacts set fields = fields where fields_search <> ''`.execute(db);
}
