import { sql, type Kysely } from 'kysely';

export async function formEntries(db: Kysely<unknown>) {
  await sql`
    create table form_entries (
      id uuid primary key default uuidv7(),
      form_id uuid not null references forms on delete cascade,
      -- Entries have the same personal data as the contact, so they go away together.
      contact_id uuid references contacts on delete cascade,
      created_at timestamptz not null default now(),
      -- By the name of the question.
      answers jsonb not null,
      -- The labels of chosen options as they were then, by the name of the question.
      labels jsonb not null default '{}',
      -- What people agreed to: the exact text, and whether the box was ticked in advance.
      consents jsonb not null default '{}',
      -- The contact field that each question filled.
      fields jsonb not null default '{}',
      -- The questions with an answer that the contact field could not take.
      not_kept text[] not null default '{}',
      -- Why there is no contact, although the entry says who it is.
      problem text,
      -- Which checks it did not pass. Without any, it is not spam.
      spam text[],
      address text,
      -- The address, or the network that it is in with IPv6, to count how many came from there.
      network text,
      -- The page with the form, without what is behind the question mark.
      page text,
      utm jsonb not null default '{}',
      -- The one time that someone opened the form, so sending it twice makes one entry.
      visit text not null unique,
      check (cardinality(spam) > 0)
    )`.execute(db);
  await sql`create index on form_entries (form_id, created_at desc, id desc)`.execute(db);
  // The newest of all forms, for the dashboard.
  await sql`create index on form_entries (created_at desc, id desc) where spam is null`.execute(db);
  await sql`create index on form_entries (contact_id)`.execute(db);
  await sql`create index on form_entries (network, created_at)`.execute(db);

  // Forms that were made before get the new texts, in the language that they are in.
  for (const column of ['draft', 'published']) {
    await sql`
      update forms set ${sql.ref(column)} = ${sql.ref(column)} || jsonb_build_object(
        'texts', ${sql.ref(column)} -> 'texts' || more.texts,
        'after', more.after
      )
      from (values
        (true, ${JSON.stringify(nl.texts)}::jsonb, ${JSON.stringify(nl.after)}::jsonb),
        (false, ${JSON.stringify(en.texts)}::jsonb, ${JSON.stringify(en.after)}::jsonb)
      ) as more (dutch, texts, after)
      where ${sql.ref(column)} is not null
        and more.dutch = (${sql.ref(column)} -> 'texts' ->> 'required' like 'Vul %')`.execute(db);
  }
}

const en = {
  texts: {
    wrong: 'Some answers are not right yet:',
    failed: 'Sending did not work. Your answers are still here. Try again.',
    choose: 'Choose',
  },
  after: { type: 'message', text: 'Thank you. We received your answers.', link: '' },
};
const nl = {
  texts: {
    wrong: 'Sommige antwoorden kloppen nog niet:',
    failed: 'Versturen is niet gelukt. Je antwoorden staan er nog. Probeer het opnieuw.',
    choose: 'Kies',
  },
  after: { type: 'message', text: 'Bedankt. We hebben je antwoorden ontvangen.', link: '' },
};
