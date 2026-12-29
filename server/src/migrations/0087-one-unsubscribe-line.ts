import { sql, type Kysely } from 'kysely';

export async function oneUnsubscribeLine(db: Kysely<unknown>) {
  // The link was between [ and ], and is a merge tag now. A { or } would end that too early.
  await sql`
    create function pg_temp.with_tag(line text) returns text language sql immutable as $$
      select regexp_replace(
        translate(line, '{}', ''), '\\[([^]]*)\\]', '{{email:unsubscribe_link|\\1}}')
    $$`.execute(db);
  await sql`
    update sent_emails set line = jsonb_set(line, '{text}', to_jsonb(pg_temp.with_tag(line ->> 'text')))
    where line is not null`.execute(db);
  // There was a line for each language. The one that fits the default country stays, or the only one.
  await sql`
    insert into settings (name, value)
    select 'unsubscribe-line', jsonb_build_object('text', pg_temp.with_tag(value ->> 'text'))
    from settings
    where name in ('unsubscribe-line-en', 'unsubscribe-line-nl') and value ->> 'text' <> ''
    order by (name = 'unsubscribe-line-nl') = exists (
      select from settings where name = 'default-country' and value ->> 'country' in ('NL', 'BE')
    ) desc
    limit 1`.execute(db);
  await sql`
    delete from settings where name in ('unsubscribe-line-en', 'unsubscribe-line-nl')`.execute(db);
  await sql`drop function pg_temp.with_tag(text)`.execute(db);
}
